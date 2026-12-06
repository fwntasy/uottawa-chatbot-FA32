import { ChromaClient } from 'chromadb'

// ==========================================
// CONFIGURATION
// ==========================================

const CONFIG = Object.freeze({
  HOST: 'localhost',
  PORT: 8000,
  COLLECTION_NAME: 'uottawa_documents',

  SAMPLE_SIZE: 100,
  SAMPLE_BATCHES: 10,

  MAX_EXAMPLES_PER_CATEGORY: 5,
  MAX_CONTENT_LENGTH: 1500
})

// ==========================================
// CONNEXION CHROMADB
// ==========================================

const client = new ChromaClient({
  host: CONFIG.HOST,
  port: CONFIG.PORT,
  ssl: false
})

// ==========================================
// CATÉGORIES À EXAMINER
// ==========================================

const CATEGORY_PATTERNS = {
  admission: [
    /admission/i,
    /prerequisites/i,
    /prérequis/i
  ],

  tuition: [
    /frais de scolarité/i,
    /tuition/i
  ],

  studyLevel: [
    /premier cycle/i,
    /études supérieures/i,
    /undergraduate/i,
    /graduate studies/i,
    /maîtrise/i,
    /doctorat/i
  ],

  tuitionStatus: [
    /étudiants? internationaux?/i,
    /étudiants? canadiens?/i,
    /international students?/i,
    /domestic students?/i
  ],

  secondaryProvince: [
    /québec/i,
    /quebec/i,
    /ontario/i
  ],

  documentScope: [
    /report d.admission/i,
    /admission deferral/i,
    /changement de programme/i,
    /program change/i,
    /stage/i,
    /internship/i
  ]
}

// ==========================================
// OUTILS
// ==========================================

function incrementCounter(map, key) {
  map.set(
    key,
    (map.get(key) || 0) + 1
  )
}

function sortCounter(map) {
  return [...map.entries()]
    .sort((a, b) =>
      b[1] - a[1]
    )
}

function getValueType(value) {
  if (value === null) {
    return 'null'
  }

  if (Array.isArray(value)) {
    return 'array'
  }

  return typeof value
}

function truncateContent(content) {
  if (typeof content !== 'string') {
    return ''
  }

  return content
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, CONFIG.MAX_CONTENT_LENGTH)
}

// ==========================================
// IDENTIFICATION DES INDICES
// ==========================================

function detectCategories(document) {
  const text = [
    document.metadata?.source || '',
    document.metadata?.title || '',
    document.metadata?.url || '',
    document.content || ''
  ].join(' ')

  return Object.entries(CATEGORY_PATTERNS)
    .filter(([, patterns]) =>
      patterns.some(pattern =>
        pattern.test(text)
      )
    )
    .map(([category]) => category)
}

// ==========================================
// ÉCHANTILLONNAGE DOCUMENTAIRE
// ==========================================

async function sampleDocuments(
  collection,
  totalDocuments
) {
  const documents = new Map()

  const batchSize = Math.min(
    CONFIG.SAMPLE_SIZE,
    totalDocuments
  )

  if (batchSize === 0) {
    return []
  }

  const batchCount = Math.min(
    CONFIG.SAMPLE_BATCHES,
    Math.ceil(totalDocuments / batchSize)
  )

  const maxOffset = Math.max(
    0,
    totalDocuments - batchSize
  )

  for (
    let batch = 0;
    batch < batchCount;
    batch++
  ) {
    const offset = batchCount === 1
      ? 0
      : Math.floor(
          batch * maxOffset /
          (batchCount - 1)
        )

    console.log(
      `Lecture ${batch + 1}/${batchCount} — offset ${offset}`
    )

    const result = await collection.get({
      limit: batchSize,
      offset,

      include: [
        'documents',
        'metadatas'
      ]
    })

    const ids = result.ids || []

    for (
      let index = 0;
      index < ids.length;
      index++
    ) {
      const id = ids[index]

      if (documents.has(id)) {
        continue
      }

      documents.set(id, {
        id,

        content:
          result.documents?.[index] || '',

        metadata:
          result.metadatas?.[index] || {}
      })
    }
  }

  return [...documents.values()]
}

// ==========================================
// ANALYSE DES MÉTADONNÉES
// ==========================================

function analyzeMetadata(documents) {
  const fields = new Map()

  const missingFields = {
    source: 0,
    title: 0,
    url: 0,
    language: 0
  }

  const languages = new Map()

  const examples = Object.fromEntries(
    Object.keys(CATEGORY_PATTERNS)
      .map(category => [category, []])
  )

  const categoryCounts = new Map()

  const examplePages = Object.fromEntries(
    Object.keys(CATEGORY_PATTERNS)
      .map(category => [category, new Set()])
  )

  for (const document of documents) {
    const metadata = document.metadata

    // Examiner tous les champs disponibles.

    for (
      const [key, value] of Object.entries(metadata)
    ) {
      if (!fields.has(key)) {
        fields.set(key, {
          count: 0,
          types: new Map()
        })
      }

      const field = fields.get(key)

      field.count++

      incrementCounter(
        field.types,
        getValueType(value)
      )
    }

    // Examiner les champs manquants.

    for (
      const key of Object.keys(missingFields)
    ) {
      const value = metadata[key]

      if (
        value === undefined ||
        value === null ||
        (
          typeof value === 'string' &&
          !value.trim()
        )
      ) {
        missingFields[key]++
      }
    }

    // Examiner les langues déclarées.

    const language =
      metadata.language ||
      metadata.lang ||
      'non renseignée'

    incrementCounter(
      languages,
      String(language)
    )

    // Identifier les indices documentaires.

    const categories =
      detectCategories(document)

    for (const category of categories) {
      incrementCounter(
        categoryCounts,
        category
      )

      const pageKey =
        metadata.url ||
        document.id

      if (
        examples[category].length >=
        CONFIG.MAX_EXAMPLES_PER_CATEGORY
      ) {
        continue
      }

      if (
        examplePages[category].has(pageKey)
      ) {
        continue
      }

      examplePages[category].add(pageKey)

      examples[category].push({
        id: document.id,

        metadata: document.metadata,

        content: truncateContent(
          document.content
        )
      })
    }
  }

  return {
    fields,
    missingFields,
    languages,
    categoryCounts,
    examples
  }
}

// ==========================================
// AFFICHAGE DU DIAGNOSTIC
// ==========================================

function printReport(
  totalDocuments,
  documents,
  analysis,
  duration
) {
  console.log(
    '\n=========================================='
  )

  console.log(
    'RAPPORT DES MÉTADONNÉES CHROMADB'
  )

  console.log(
    '=========================================='
  )

  console.log(
    'Collection :',
    CONFIG.COLLECTION_NAME
  )

  console.log(
    'Documents dans la collection :',
    totalDocuments
  )

  console.log(
    'Documents examinés :',
    documents.length
  )

  const coverage = totalDocuments > 0
    ? documents.length / totalDocuments * 100
    : 0

  console.log(
    'Couverture :',
    `${coverage.toFixed(4)} %`
  )

  // ========================================
  // CHAMPS DISPONIBLES
  // ========================================

  console.log(
    '\n=== CHAMPS DE MÉTADONNÉES ==='
  )

  const sortedFields = [
    ...analysis.fields.entries()
  ].sort((a, b) =>
    b[1].count - a[1].count
  )

  for (const [key, field] of sortedFields) {
    const percentage =
      documents.length > 0
        ? field.count / documents.length * 100
        : 0

    console.log(JSON.stringify({
      field: key,

      count: field.count,

      coverage:
        `${percentage.toFixed(2)} %`,

      types: Object.fromEntries(
        field.types
      )
    }, null, 2))
  }

  // ========================================
  // CHAMPS MANQUANTS
  // ========================================

  console.log(
    '\n=== CHAMPS MANQUANTS ==='
  )

  console.log(JSON.stringify(
    analysis.missingFields,
    null,
    2
  ))

  // ========================================
  // LANGUES
  // ========================================

  console.log(
    '\n=== LANGUES DÉCLARÉES ==='
  )

  for (
    const [language, count] of
    sortCounter(analysis.languages)
  ) {
    console.log(
      `${language} : ${count}`
    )
  }

  // ========================================
  // INDICES DOCUMENTAIRES
  // ========================================

  console.log(
    '\n=== INDICES DOCUMENTAIRES ==='
  )

  for (
    const category of
    Object.keys(CATEGORY_PATTERNS)
  ) {
    console.log(
      `${category} : ${
        analysis.categoryCounts.get(category) || 0
      }`
    )
  }

  // ========================================
  // EXEMPLES DOCUMENTAIRES
  // ========================================

  console.log(
    '\n=== EXEMPLES DOCUMENTAIRES ==='
  )

  for (
    const [category, examples] of
    Object.entries(analysis.examples)
  ) {
    console.log(
      '\n------------------------------------------'
    )

    console.log(
      `CATÉGORIE : ${category}`
    )

    console.log(
      '------------------------------------------'
    )

    if (examples.length === 0) {
      console.log(
        'Aucun exemple trouvé.'
      )

      continue
    }

    examples.forEach((document, index) => {
      console.log(
        `\nExemple ${index + 1}`
      )

      console.log(JSON.stringify(
        document,
        null,
        2
      ))
    })
  }

  // ========================================
  // EXEMPLES GÉNÉRAUX
  // ========================================

  console.log(
    '\n=== EXEMPLES GÉNÉRAUX ==='
  )

  documents.slice(0, 3)
    .forEach((document, index) => {
      console.log(
        `\nDocument ${index + 1}`
      )

      console.log(JSON.stringify({
        id: document.id,

        metadata: document.metadata,

        content: truncateContent(
          document.content
        )
      }, null, 2))
    })

  console.log(
    '\n=== PERFORMANCES ==='
  )

  console.log(
    'Durée totale :',
    `${duration.toFixed(2)} ms`
  )

  console.log(
    '\n=== FIN DU DIAGNOSTIC ==='
  )
}

// ==========================================
// EXÉCUTION PRINCIPALE
// ==========================================

async function main() {
  const startedAt = performance.now()

  console.log(
    'Connexion à ChromaDB...'
  )

  // Lecture uniquement.
  // Aucune création de collection.

  const collection =
    await client.getCollection({
      name: CONFIG.COLLECTION_NAME,
      embeddingFunction: null
    })

  const totalDocuments =
    await collection.count()

  console.log(
    'Documents disponibles :',
    totalDocuments
  )

  const documents =
    await sampleDocuments(
      collection,
      totalDocuments
    )

  const analysis =
    analyzeMetadata(documents)

  printReport(
    totalDocuments,
    documents,
    analysis,
    performance.now() - startedAt
  )
}

// ==========================================
// GESTION DES ERREURS
// ==========================================

main().catch(error => {
  console.error(
    '\nÉchec du diagnostic :',
    error
  )

  process.exitCode = 1
})