
import axios from 'axios'
import * as cheerio from 'cheerio'
import robotsParser from 'robots-parser'
import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'

import { extractStructuredText } from './scraper.js'
import { splitIntoChunks } from './chunker.js'
import { indexPage } from './indexPage.js'
import { getCollection } from '../services/vectorStore.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const STATE_FILE = path.join(__dirname, 'reindex-state.json')

// Sans MAX_PAGES : toutes les pages admissibles.
// Pour un test : MAX_PAGES=20 node reindexDocuments.js
const configuredMaxPages = Number(process.env.MAX_PAGES)

const MAX_PAGES = process.env.MAX_PAGES === undefined
  ? Infinity
  : (
      Number.isSafeInteger(configuredMaxPages) &&
      configuredMaxPages > 0
        ? configuredMaxPages
        : (() => {
            throw new Error(
              'MAX_PAGES doit être un entier positif'
            )
          })()
    )

const BATCH_SIZE = 500
const USER_AGENT = 'uOttawaEducationalChatbot/1.0'
const REQUEST_DELAY = 1000
const MAX_RETRIES = 3

const robotsCache = new Map()

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// --------------------------------------------------
// VALIDATION DES URL
// --------------------------------------------------

function isValidUrl(url) {
  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname.toLowerCase()

    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      (
        hostname === 'uottawa.ca' ||
        hostname.endsWith('.uottawa.ca')
      )
    )
  } catch {
    return false
  }
}

// --------------------------------------------------
// ÉTAT DE LA RÉINDEXATION
// --------------------------------------------------

async function loadState() {
  try {
    const content = await fs.readFile(
      STATE_FILE,
      'utf-8'
    )

    const state = JSON.parse(content)

    return {
      completed: Array.isArray(state.completed)
        ? state.completed
        : [],

      failures:
        state.failures &&
        typeof state.failures === 'object' &&
        !Array.isArray(state.failures)
          ? state.failures
          : {}
    }
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {
        completed: [],
        failures: {}
      }
    }

    throw error
  }
}

async function saveState(completed, failures) {
  const temporaryFile = `${STATE_FILE}.tmp`

  const content = JSON.stringify({
    completed: [...completed],
    failures
  }, null, 2)

  await fs.writeFile(
    temporaryFile,
    content,
    'utf-8'
  )

  await fs.rename(
    temporaryFile,
    STATE_FILE
  )
}

// --------------------------------------------------
// ROBOTS.TXT
// --------------------------------------------------

async function getRobots(origin) {
  if (robotsCache.has(origin)) {
    return robotsCache.get(origin)
  }

  const robotsUrl = `${origin}/robots.txt`

  const response = await axios.get(robotsUrl, {
    timeout: 15000,
    headers: {
      'User-Agent': USER_AGENT
    },
    validateStatus: () => true
  })

  if (
    response.status !== 200 &&
    response.status !== 404 &&
    response.status !== 410
  ) {
    throw new Error(
      `robots.txt inaccessible : HTTP ${response.status}`
    )
  }

  const robots = robotsParser(
    robotsUrl,
    response.status === 200
      ? response.data
      : ''
  )

  robotsCache.set(origin, robots)

  return robots
}

// --------------------------------------------------
// REDIRECTIONS SÉCURISÉES
// --------------------------------------------------

function normalizeRedirectUrl(location, currentUrl) {
  const destination = new URL(location, currentUrl)

  const hostname = destination.hostname.toLowerCase()

  const isOfficialDomain =
    hostname === 'uottawa.ca' ||
    hostname.endsWith('.uottawa.ca')

  if (!isOfficialDomain) {
    throw new Error(
      `Redirection vers un domaine non autorisé : ${hostname}`
    )
  }

  if (
    destination.protocol !== 'http:' &&
    destination.protocol !== 'https:'
  ) {
    throw new Error(
      `Protocole non autorisé : ${destination.protocol}`
    )
  }

  if (destination.username || destination.password) {
    throw new Error(
      'URL contenant des identifiants'
    )
  }

  destination.protocol = 'https:'

  return destination.href
}

async function fetchWithSafeRedirects(initialUrl) {
  let url = initialUrl

  for (
    let redirectCount = 0;
    redirectCount <= 5;
    redirectCount++
  ) {
    if (!isValidUrl(url)) {
      throw new Error(
        `URL non autorisée : ${url}`
      )
    }

    const robots = await getRobots(
      new URL(url).origin
    )

    if (robots.isAllowed(url, USER_AGENT) === false) {
      throw new Error(
        `Interdit par robots.txt : ${url}`
      )
    }

    const response = await axios.get(url, {
      timeout: 20000,
      maxRedirects: 0,
      headers: {
        'User-Agent': USER_AGENT
      },
      validateStatus: () => true
    })

    if (
      [301, 302, 303, 307, 308].includes(
        response.status
      )
    ) {
      const location = response.headers.location

      if (!location) {
        throw new Error(
          'Redirection sans destination'
        )
      }

      url = normalizeRedirectUrl(location, url)
      continue
    }

    if (response.status !== 200) {
      throw new Error(
        `HTTP ${response.status}`
      )
    }

    return response
  }

  throw new Error('Trop de redirections')
}

// --------------------------------------------------
// TÉLÉCHARGEMENT ET EXTRACTION
// --------------------------------------------------

async function downloadDocument(url, metadata) {
  if (!isValidUrl(url)) {
    throw new Error(
      'URL non autorisée pour la réindexation'
    )
  }

  const response = await fetchWithSafeRedirects(url)

  const contentType =
    response.headers['content-type'] || ''

  if (!contentType.includes('text/html')) {
    throw new Error(
      'La réponse ne contient pas du HTML'
    )
  }

  const $ = cheerio.load(response.data)

  const content = extractStructuredText($)
  const title = $('title').text().trim()

  const MIN_CONTENT_LENGTH = 100
  const MIN_STANDARD_LENGTH = 300

  const hasMeaningfulTitle = title.length >= 10

  const hasMainContent =
    $('main').length > 0 ||
    $('article').length > 0

  if (
    content.length < MIN_CONTENT_LENGTH ||
    (
      content.length < MIN_STANDARD_LENGTH &&
      (!hasMeaningfulTitle || !hasMainContent)
    )
  ) {
    throw new Error(
      `Contenu trop court (${content.length} caractères)`
    )
  }

  return {
    name: title || metadata.source || url,
    url,
    language: metadata.language || 'fr',
    category: metadata.category || 'etudes',
    content
  }
}

// --------------------------------------------------
// LECTURE DES URL DANS CHROMADB
// --------------------------------------------------

async function getIndexedPages(collection) {
  const pages = new Map()
  let offset = 0

  while (true) {
    const result = await collection.get({
      limit: BATCH_SIZE,
      offset,
      include: ['metadatas']
    })

    if (result.ids.length === 0) {
      break
    }

    for (const metadata of result.metadatas || []) {
      const url = metadata?.url

      if (url && !pages.has(url)) {
        pages.set(url, metadata)
      }
    }

    offset += result.ids.length

    if (result.ids.length < BATCH_SIZE) {
      break
    }
  }

  return pages
}

// --------------------------------------------------
// VÉRIFICATION DES PASSAGES
// --------------------------------------------------

async function verifyPage(collection, document) {
  const expected = splitIntoChunks([document])

  const actual = await collection.get({
    where: {
      url: document.url
    },
    include: ['documents']
  })

  const expectedById = new Map(
    expected.map(chunk => [
      chunk.id,
      chunk.content
    ])
  )

  if (actual.ids.length !== expectedById.size) {
    throw new Error(
      'Le nombre de passages enregistrés est incorrect'
    )
  }

  for (let i = 0; i < actual.ids.length; i++) {
    const id = actual.ids[i]
    const content = actual.documents[i]

    if (
      !expectedById.has(id) ||
      expectedById.get(id) !== content
    ) {
      throw new Error(
        `Passage incorrect après réindexation : ${id}`
      )
    }
  }

  return actual.ids.length
}

// --------------------------------------------------
// EXCLUSION DES PORTAILS INTERACTIFS
// --------------------------------------------------

const EXCLUDED_HOSTS = new Set([
  'uozone2.uottawa.ca',
  'uoforms2.uottawa.ca',
  'uocampus.public.uottawa.ca',
  'institutdp.uottawa.ca',
  'pdinstitute.uottawa.ca',
  'labinfo.uottawa.ca',
  'virtualtour.uottawa.ca',
  'visitevirtuelle.uottawa.ca',
  'emagasin.uottawa.ca'
])

function isInteractivePortal(url) {
  try {
    const parsed = new URL(url)

    return EXCLUDED_HOSTS.has(
      parsed.hostname.toLowerCase()
    )
  } catch {
    return false
  }
}

// --------------------------------------------------
// EXCLUSION DES FORMULAIRES ET CONNEXIONS
// --------------------------------------------------

// Ces pages ont produit 0 caractère lors des tests.
// Elles ne sont PAS supprimées de ChromaDB.

const EXCLUDED_PAGE_PATHS = new Set([
  '/notre-universite/form/commentaires-sur-accessibilite',
  '/faculte-medecine/inscription-medpoint-signup',
  '/faculte-medecine/demande-participation',
  '/etudes/carriere-apprentissage-experientiel/partagez-votre-experience',
  '/faculte-droit/form/national-program',
  '/about-us/administration-services/protection/filing-formal-complaint-compliment',
  '/vie-campus/sante-mieux-etre/centre-sante-mieux-etre-etudiant/commentaires',
  '/notre-universite/administration-services/protection/deposer-plainte-compliment'
])

function isExcludedNonDocument(url) {
  try {
    const parsed = new URL(url)

    const hostname =
      parsed.hostname.toLowerCase()

    const pathname =
      parsed.pathname.toLowerCase().replace(/\/$/, '')

    // Page de connexion de la carte uOttawa.
    if (
      hostname === 'carteuottawacard.uottawa.ca' &&
      pathname === '/login.aspx'
    ) {
      return true
    }

    // Formulaires explicitement identifiés.
    return (
      (
        hostname === 'www.uottawa.ca' ||
        hostname === 'www2.uottawa.ca'
      ) &&
      EXCLUDED_PAGE_PATHS.has(pathname)
    )
  } catch {
    return false
  }
}

// --------------------------------------------------
// RÉINDEXATION PROGRESSIVE
// --------------------------------------------------

async function reindexDocuments() {
  const startTime = Date.now()

  console.log(
    'Début de la réindexation progressive...'
  )

  const collection = await getCollection()
  const state = await loadState()

  const completed = new Set(state.completed)
  const failures = state.failures

  console.log(
    'Lecture des URL présentes dans ChromaDB...'
  )

  const pages = await getIndexedPages(collection)

  console.log(
    `URL distinctes trouvées : ${pages.size}`
  )

  console.log(
    `URL déjà réindexées : ${completed.size}`
  )

  // ----------------------------------------------
  // COMPTER LES URL EXCLUES
  // ----------------------------------------------

  const skippedPortals = [...pages.keys()]
    .filter(url => (
      !completed.has(url) &&
      isValidUrl(url) &&
      isInteractivePortal(url)
    )).length

  console.log(
    `Portails interactifs ignorés : ${skippedPortals}`
  )

  const skippedNonDocuments = [...pages.keys()]
    .filter(url => (
      !completed.has(url) &&
      isValidUrl(url) &&
      !isInteractivePortal(url) &&
      isExcludedNonDocument(url)
    )).length

  console.log(
    `Formulaires et connexions ignorés : ${skippedNonDocuments}`
  )

  // ----------------------------------------------
  // SÉLECTION DES PAGES À TRAITER
  // ----------------------------------------------

  // Conserver les URL originales.
  // La fusion des variantes sera traitée séparément.

  const pending = [...pages.entries()]
    .filter(([url]) => !completed.has(url))
    .filter(([url]) => isValidUrl(url))
    .filter(([url]) => !isInteractivePortal(url))
    .filter(([url]) => !isExcludedNonDocument(url))
    .filter(([url]) => (
      (failures[url]?.attempts || 0) < MAX_RETRIES
    ))

  const skippedFailures = [...pages.keys()]
    .filter(url => (
      !completed.has(url) &&
      isValidUrl(url) &&
      !isInteractivePortal(url) &&
      !isExcludedNonDocument(url) &&
      (failures[url]?.attempts || 0) >= MAX_RETRIES
    )).length

  console.log(
    `Pages mises de côté après ${MAX_RETRIES} échecs : ${skippedFailures}`
  )

  console.log(
    `URL admissibles restantes : ${pending.length}`
  )

  const totalToAttempt = Number.isFinite(MAX_PAGES)
    ? Math.min(MAX_PAGES, pending.length)
    : pending.length

  console.log(
    `Pages prévues pour ce lancement : ${totalToAttempt}`
  )

  let attempted = 0
  let succeeded = 0
  let failed = 0

  // ----------------------------------------------
  // TRAITEMENT DES PAGES
  // ----------------------------------------------

  for (const [url, metadata] of pending) {
    if (attempted >= MAX_PAGES) {
      break
    }

    attempted++

    console.log(
      `\n[${attempted}/${totalToAttempt}] Réindexation : ${url}`
    )

    try {
      const document = await downloadDocument(
        url,
        metadata
      )

      const chunks = splitIntoChunks([document])

      if (chunks.length === 0) {
        throw new Error(
          'Aucun passage à indexer'
        )
      }

      console.log(
        `Nouveaux passages : ${chunks.length}`
      )

      // ------------------------------------------
      // PROTECTION DU CONTENU EXISTANT
      // ------------------------------------------

      const existing = await collection.get({
        where: { url },
        include: ['documents']
      })

      const oldDocuments =
        existing.documents || []

      const oldLength = oldDocuments.reduce(
        (total, text) =>
          total + (text?.length || 0),
        0
      )

      const newLength =
        document.content.length

      if (oldLength > 0) {
        const ratio = newLength / oldLength

        console.log(
          `Ancien volume : ${oldLength} caractères`
        )

        console.log(
          `Nouveau volume : ${newLength} caractères`
        )

        console.log(
          `Ratio de contenu : ${(ratio * 100).toFixed(1)} %`
        )

        if (ratio < 0.4) {
          throw new Error(
            'Réindexation suspendue : diminution importante du contenu'
          )
        }
      }

      // ------------------------------------------
      // INDEXATION DANS CHROMADB
      // ------------------------------------------

      await indexPage(document, collection)

      // Vérifier les passages enregistrés.
      const verifiedCount = await verifyPage(
        collection,
        document
      )

      // Marquer comme terminé uniquement
      // après vérification réussie.
      completed.add(url)
      delete failures[url]

      await saveState(completed, failures)

      succeeded++

      console.log(
        `SUCCÈS : ${verifiedCount} passages vérifiés`
      )

    } catch (error) {
      failed++

      const previous =
        failures[url]?.attempts || 0

      failures[url] = {
        attempts: previous + 1,
        lastError: error.message,
        lastAttempt: new Date().toISOString()
      }

      await saveState(completed, failures)

      console.error(
        `ÉCHEC : ${url}\n${error.message}`
      )

      // Ne pas ajouter cette URL à completed.
      // Elle pourra être retentée si elle
      // n'a pas atteint MAX_RETRIES.
    }

    await wait(REQUEST_DELAY)
  }

  // ----------------------------------------------
  // BILAN
  // ----------------------------------------------

  console.log('\n--- BILAN ---')

  console.log(
    `Pages tentées : ${attempted}`
  )

  console.log(
    `Réussites : ${succeeded}`
  )

  console.log(
    `Échecs : ${failed}`
  )

  console.log(
    `Pages terminées au total : ${completed.size}`
  )

  console.log(
    'Progression enregistrée dans reindex-state.json'
  )

  const elapsedSeconds =
    (Date.now() - startTime) / 1000

  console.log(
    `Durée totale : ${(elapsedSeconds / 60).toFixed(2)} minutes`
  )

  if (succeeded > 0) {
    console.log(
      `Temps moyen par réussite : ${(elapsedSeconds / succeeded).toFixed(1)} secondes`
    )
  }
}

// --------------------------------------------------
// LANCEMENT
// --------------------------------------------------

reindexDocuments().catch(error => {
  console.error(
    'Erreur de réindexation :',
    error
  )

  process.exitCode = 1
})

