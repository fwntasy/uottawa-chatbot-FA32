import Database from 'better-sqlite3'
import { ChromaClient } from 'chromadb'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  statSync
} from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'


// ==========================================
// CONFIGURATION
// ==========================================

const CONFIG = Object.freeze({
  CHROMA_HOST: 'localhost',
  CHROMA_PORT: 8000,
  COLLECTION_NAME: 'uottawa_documents',
  BATCH_SIZE: 500
})

const currentDirectory = path.dirname(
  fileURLToPath(import.meta.url)
)

const databaseDirectory = path.resolve(
  currentDirectory,
  '../database'
)

const indexPath = path.join(
  databaseDirectory,
  'search-index.db'
)

const temporaryIndexPath = path.join(
  databaseDirectory,
  'search-index.building.db'
)


// ==========================================
// CLIENT CHROMADB
// ==========================================

const client = new ChromaClient({
  host: CONFIG.CHROMA_HOST,
  port: CONFIG.CHROMA_PORT,
  ssl: false
})


// ==========================================
// NORMALISATION DES URL
// ==========================================

function canonicalUrl(value = '') {

  try {

    const url = new URL(value)

    if (
      url.hostname === 'uottawa.ca' ||
      url.hostname === 'www2.uottawa.ca'
    ) {
      url.hostname = 'www.uottawa.ca'
    }

    url.hash = ''

    // Supprimer uniquement les paramètres
    // connus de suivi publicitaire.

    for (const key of [...url.searchParams.keys()]) {

      if (
        key.toLowerCase().startsWith('utm_') ||
        ['_gl', '_ga', 'gclid', 'fbclid']
          .includes(key.toLowerCase())
      ) {
        url.searchParams.delete(key)
      }

    }

    url.searchParams.sort()

    url.pathname = url.pathname
      .replace(/\/+/g, '/')
      .replace(/\/+$/, '') || '/'

    return url.toString()

  } catch {

    return String(value).trim()

  }

}


// ==========================================
// NORMALISATION DU CONTENU
// ==========================================

function normalizeContent(content = '') {

  return String(content)
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()

}


// ==========================================
// EMPREINTE DOCUMENTAIRE
// ==========================================

function createContentHash(url, content) {

  return createHash('sha256')

    .update(
      `${url}\n${normalizeContent(content)}`
    )

    .digest('hex')

}


// ==========================================
// FORMATAGE DES NOMBRES
// ==========================================

function formatNumber(value) {

  return Number(value).toLocaleString('fr-CA')

}


// ==========================================
// FORMATAGE DE LA DURÉE
// ==========================================

function formatDuration(milliseconds) {

  const seconds = Math.floor(milliseconds / 1000)

  const hours = Math.floor(seconds / 3600)

  const minutes = Math.floor(
    (seconds % 3600) / 60
  )

  const remainingSeconds = seconds % 60

  return `${hours}h ${minutes}m ${remainingSeconds}s`

}


// ==========================================
// CRÉATION DU SCHÉMA SQLITE
// ==========================================

function initializeDatabase(db) {

  db.pragma('journal_mode = DELETE')

  db.pragma('synchronous = NORMAL')

  db.pragma('foreign_keys = ON')

  db.pragma('temp_store = MEMORY')

  db.exec(`

    CREATE TABLE documents (

      id INTEGER PRIMARY KEY,

      chroma_id TEXT NOT NULL UNIQUE,

      title TEXT NOT NULL DEFAULT '',

      url TEXT NOT NULL DEFAULT '',

      canonical_url TEXT NOT NULL DEFAULT '',

      content TEXT NOT NULL,

      content_hash TEXT NOT NULL UNIQUE,

      metadata TEXT NOT NULL DEFAULT '{}'

    );


    CREATE TABLE document_aliases (

      chroma_id TEXT PRIMARY KEY,

      document_id INTEGER NOT NULL,

      FOREIGN KEY (document_id)
        REFERENCES documents(id)
        ON DELETE CASCADE

    );


    CREATE INDEX idx_documents_canonical_url
      ON documents(canonical_url);


    CREATE VIRTUAL TABLE documents_fts
      USING fts5(

        title,

        url,

        content,

        content = 'documents',

        content_rowid = 'id',

        tokenize = 'unicode61 remove_diacritics 2'

      );


    CREATE TABLE index_metadata (

      key TEXT PRIMARY KEY,

      value TEXT NOT NULL

    );

  `)

}


// ==========================================
// PRÉPARATION DES REQUÊTES SQLITE
// ==========================================

function prepareStatements(db) {

  return {

    insertDocument: db.prepare(`

      INSERT INTO documents (

        chroma_id,

        title,

        url,

        canonical_url,

        content,

        content_hash,

        metadata

      )

      VALUES (

        @chromaId,

        @title,

        @url,

        @canonicalUrl,

        @content,

        @contentHash,

        @metadata

      )

      ON CONFLICT DO NOTHING

    `),


    findDocument: db.prepare(`

      SELECT id

      FROM documents

      WHERE content_hash = ?

    `),


    findDocumentByChromaId: db.prepare(`

      SELECT id

      FROM documents

      WHERE chroma_id = ?

    `),


    insertAlias: db.prepare(`

      INSERT INTO document_aliases (

        chroma_id,

        document_id

      )

      VALUES (?, ?)

    `),


    insertMetadata: db.prepare(`

      INSERT INTO index_metadata (

        key,

        value

      )

      VALUES (?, ?)

    `)

  }

}


// ==========================================
// CONSTRUCTION DE L'INDEX
// ==========================================

async function buildSearchIndex() {

  const startedAt = Date.now()

  let db = null

  let ownsTemporaryFile = false

  console.log('\n==========================================')

  console.log('CONSTRUCTION DE L’INDEX DOCUMENTAIRE')

  console.log('==========================================\n')


  try {

    // ======================================
    // 1. CONNEXION À CHROMADB
    // ======================================

    console.log('Connexion à ChromaDB...')

    const collection = await client.getCollection({

      name: CONFIG.COLLECTION_NAME,

      embeddingFunction: null

    })

    const totalDocuments = await collection.count()

    console.log(
      'Collection :',
      CONFIG.COLLECTION_NAME
    )

    console.log(
      'Nombre de passages :',
      formatNumber(totalDocuments)
    )

    if (totalDocuments === 0) {

      throw new Error(
        'La collection ChromaDB est vide.'
      )

    }


    // ======================================
    // 2. PRÉPARATION DE LA BASE TEMPORAIRE
    // ======================================

    mkdirSync(databaseDirectory, {
      recursive: true
    })

    if (existsSync(temporaryIndexPath)) {

      throw new Error(

        'Un index temporaire existe déjà : ' +

        temporaryIndexPath +

        '. Vérifiez qu’aucune indexation ' +

        'n’est en cours.'

      )

    }

    db = new Database(temporaryIndexPath)

    ownsTemporaryFile = true

    initializeDatabase(db)

    const statements = prepareStatements(db)


    // ======================================
    // 3. STATISTIQUES
    // ======================================

    const stats = {

      processed: 0,

      inserted: 0,

      duplicates: 0,

      skipped: 0

    }


    // ======================================
    // 4. TRANSACTION PAR LOT
    // ======================================

    const insertBatch = db.transaction(batch => {

      const batchStats = {

        processed: 0,

        inserted: 0,

        duplicates: 0,

        skipped: 0

      }

      const ids = batch.ids || []

      for (let i = 0; i < ids.length; i++) {

        batchStats.processed++

        const chromaId = ids[i]

        const content = batch.documents?.[i]

        const metadata = batch.metadatas?.[i] || {}

        if (

          typeof chromaId !== 'string' ||

          !chromaId.trim() ||

          typeof content !== 'string' ||

          !content.trim()

        ) {

          batchStats.skipped++

          continue

        }

        const title = String(
          metadata.source || metadata.title || ''
        )

        const url = String(metadata.url || '')

        const normalizedUrl = canonicalUrl(url)

        const contentHash = createContentHash(

          normalizedUrl || chromaId,

          content

        )

        const result = statements.insertDocument.run({

          chromaId,

          title,

          url,

          canonicalUrl: normalizedUrl,

          content: content.trim(),

          contentHash,

          metadata: JSON.stringify(metadata)

        })

        if (result.changes === 1) {

          batchStats.inserted++

        } else {

          const existingId =
            statements.findDocumentByChromaId.get(
              chromaId
            )

          if (existingId) {

            throw new Error(

              `Identifiant ChromaDB répété : ${chromaId}`

            )

          }

          batchStats.duplicates++

        }

        const document = statements.findDocument.get(
          contentHash
        )

        if (!document) {

          throw new Error(

            `Passage introuvable après insertion : ${chromaId}`

          )

        }

        // Conserver également les identifiants
        // des passages dédupliqués.

        statements.insertAlias.run(

          chromaId,

          document.id

        )

      }

      return batchStats

    })


    // ======================================
    // 5. EXTRACTION PAR LOTS
    // ======================================

    console.log('\nDébut de l’extraction...\n')

    let offset = 0

    while (offset < totalDocuments) {

      const batch = await collection.get({

        limit: CONFIG.BATCH_SIZE,

        offset,

        include: [

          'documents',

          'metadatas'

        ]

      })

      const received = batch.ids?.length || 0

      if (received === 0) {

        throw new Error(

          `Lot vide inattendu à l’offset ${offset}.`

        )

      }

      const batchStats = insertBatch(batch)

      for (const key of Object.keys(stats)) {

        stats[key] += batchStats[key]

      }

      offset += received

      const percentage = (

        stats.processed / totalDocuments * 100

      ).toFixed(2)

      const elapsed = Date.now() - startedAt

      const estimatedRemaining =

        stats.processed > 0

          ? elapsed / stats.processed *

            Math.max(

              0,

              totalDocuments - stats.processed

            )

          : 0

      console.log(

        `[${percentage}%] ` +

        `${formatNumber(stats.processed)}/` +

        `${formatNumber(totalDocuments)} passages | ` +

        `Indexés : ${formatNumber(stats.inserted)} | ` +

        `Doublons : ${formatNumber(stats.duplicates)} | ` +

        `Restant estimé : ` +

        formatDuration(estimatedRemaining)

      )

    }


    // ======================================
    // 6. VÉRIFICATION DE L'EXTRACTION
    // ======================================

    const finalChromaCount = await collection.count()

    if (

      stats.processed !== totalDocuments ||

      finalChromaCount !== totalDocuments

    ) {

      throw new Error(

        'Le nombre de passages a changé ' +

        'pendant l’indexation.'

      )

    }

    if (stats.inserted === 0) {

      throw new Error(

        'Aucun passage exploitable n’a été indexé.'

      )

    }


    // ======================================
    // 7. CONSTRUCTION DE L'INDEX FTS5
    // ======================================

    console.log('\nConstruction de l’index FTS5...')

    const ftsStartedAt = Date.now()

    db.exec(`

      INSERT INTO documents_fts(documents_fts)

      VALUES ('rebuild');

    `)

    console.log(

      'Index FTS5 construit en :',

      formatDuration(Date.now() - ftsStartedAt)

    )


    // ======================================
    // 8. OPTIMISATION
    // ======================================

    console.log('\nOptimisation de l’index...')

    db.exec(`

      INSERT INTO documents_fts(documents_fts)

      VALUES ('optimize');

    `)

    db.exec('ANALYZE')


    // ======================================
    // 9. MÉTADONNÉES DE L'INDEX
    // ======================================

    const metadata = {

      schema_version: '1',

      collection_name: CONFIG.COLLECTION_NAME,

      built_at: new Date().toISOString(),

      chroma_count: totalDocuments,

      indexed_documents: stats.inserted,

      duplicate_documents: stats.duplicates,

      skipped_documents: stats.skipped

    }

    const saveMetadata = db.transaction(() => {

      for (const [key, value] of Object.entries(metadata)) {

        statements.insertMetadata.run(

          key,

          String(value)

        )

      }

    })

    saveMetadata()


    // ======================================
    // 10. CONTRÔLE D'INTÉGRITÉ
    // ======================================

    console.log('\nVérification de l’intégrité...')

    const integrity = db.pragma(

      'integrity_check',

      { simple: true }

    )

    if (integrity !== 'ok') {

      throw new Error(

        `Intégrité SQLite invalide : ${integrity}`

      )

    }

    // Vérifier également la cohérence entre
    // la table documents et l'index FTS5.

    db.exec(`

      INSERT INTO documents_fts(

        documents_fts,

        rank

      )

      VALUES ('integrity-check', 1);

    `)

    const indexedCount = db.prepare(`

      SELECT COUNT(*) AS count

      FROM documents

    `).get().count

    const aliasCount = db.prepare(`

      SELECT COUNT(*) AS count

      FROM document_aliases

    `).get().count

    const uniqueUrlCount = db.prepare(`

      SELECT COUNT(DISTINCT canonical_url) AS count

      FROM documents

      WHERE canonical_url <> ''

    `).get().count

    if (

      indexedCount !== stats.inserted ||

      aliasCount !== stats.inserted + stats.duplicates ||

      stats.processed !==

        stats.inserted + stats.duplicates + stats.skipped

    ) {

      throw new Error(

        'Incohérence dans les statistiques d’indexation.'

      )

    }


    // ======================================
    // 11. PUBLICATION DE L'INDEX
    // ======================================

    db.close()

    db = null

    // Remplacer l'ancien index uniquement
    // après construction et validation.

    renameSync(

      temporaryIndexPath,

      indexPath

    )

    ownsTemporaryFile = false

    const fileSizeMB =

      statSync(indexPath).size / (1024 * 1024)


    // ======================================
    // 12. BILAN FINAL
    // ======================================

    console.log('\n==========================================')

    console.log('INDEXATION TERMINÉE AVEC SUCCÈS')

    console.log('==========================================')

    console.log(

      'Passages ChromaDB :',

      formatNumber(totalDocuments)

    )

    console.log(

      'Passages traités :',

      formatNumber(stats.processed)

    )

    console.log(

      'Passages indexés :',

      formatNumber(indexedCount)

    )

    console.log(

      'Doublons supprimés :',

      formatNumber(stats.duplicates)

    )

    console.log(

      'Passages ignorés :',

      formatNumber(stats.skipped)

    )

    console.log(

      'Identifiants ChromaDB conservés :',

      formatNumber(aliasCount)

    )

    console.log(

      'URL distinctes :',

      formatNumber(uniqueUrlCount)

    )

    console.log(

      'Intégrité SQLite et FTS5 : OK'

    )

    console.log(

      'Taille de la base :',

      `${fileSizeMB.toFixed(2)} Mo`

    )

    console.log(

      'Durée totale :',

      formatDuration(Date.now() - startedAt)

    )

    console.log(

      'Fichier :',

      indexPath

    )

    console.log('==========================================\n')

  } catch (error) {

    console.error('\n==========================================')

    console.error('ÉCHEC DE L’INDEXATION')

    console.error('==========================================')

    console.error(error)

    if (db?.open) {

      db.close()

    }

    if (

      ownsTemporaryFile &&

      existsSync(temporaryIndexPath)

    ) {

      unlinkSync(temporaryIndexPath)

    }

    console.error(

      'La collection ChromaDB n’a pas été modifiée.'

    )

    process.exitCode = 1

  }

}


// ==========================================
// EXÉCUTION
// ==========================================

await buildSearchIndex()