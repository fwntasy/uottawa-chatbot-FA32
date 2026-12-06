
import axios from 'axios'
import * as cheerio from 'cheerio'
import robotsParser from 'robots-parser'
import { sources } from './sources.js'

import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const STATE_FILE = path.join(__dirname, 'crawler-state.json')


const FAILURES_FILE = path.join(
  __dirname,
  'crawler-failures.json'
)


const USER_AGENT = 'uOttawaEducationalChatbot/1.0'
const MAX_PAGES = Number(process.env.MAX_PAGES ?? 20)

if (!Number.isSafeInteger(MAX_PAGES) || MAX_PAGES <= 0) {
  throw new Error('MAX_PAGES doit être un entier positif.')
}
const REQUEST_DELAY = 1000

const MAX_RETRIES = 3


function isPermanentHttpError(error) {
  return (
    error.status === 404 ||
    error.status === 410
  )
}


const visited = new Set()
const robotsCache = new Map()

function isOfficialUrl(url) {
  try {
    const hostname = new URL(url).hostname.toLowerCase()

    return (
      hostname === 'uottawa.ca' ||
      hostname.endsWith('.uottawa.ca')
    )
  } catch {
    return false
  }
}


export function normalizeUrl(url) {
  try {
    const parsed = new URL(url)

    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return null
    }

    // Refuser les URL contenant des identifiants
    if (parsed.username || parsed.password) {
      return null
    }

    if (!isOfficialUrl(parsed.href)) {
      return null
    }

    // Uniformiser les variantes du domaine principal
    if ([
      'uottawa.ca',
      'www2.uottawa.ca'
    ].includes(parsed.hostname.toLowerCase())) {
      parsed.hostname = 'www.uottawa.ca'
    }

    parsed.protocol = 'https:'
    parsed.hash = ''

    // Ignorer les fichiers non HTML courants
    if (/\.(pdf|jpg|jpeg|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp3|mp4|css|js|xml|ics)$/i.test(parsed.pathname)) {
      return null
    }

    // Supprimer les paramètres de recherche, de suivi
    // et de pagination. On conserve les autres paramètres.
    for (const key of [...parsed.searchParams.keys()]) {
      const normalizedKey = key.toLowerCase()

      if (
        normalizedKey.startsWith('utm_') ||
        [
          'fbclid', 'gclid', 'page', 'title',
          'keyword', 'search', 'q', 'sort'
        ].includes(normalizedKey)
      ) {
        parsed.searchParams.delete(key)
      }
    }

    if (parsed.pathname !== '/') {
      parsed.pathname = parsed.pathname.replace(/\/+$/, '')
    }

    return parsed.toString()
  } catch {
    return null
  }
}


function isCrawlableUrl(url) {
  const normalized = normalizeUrl(url)

  if (!normalized) return false

  const parsed = new URL(normalized)
  const pathname = parsed.pathname.toLowerCase()

  // Éviter les endpoints techniques et les formulaires
  const blockedPaths = [
    '/user/login',
    '/user/logout',
    '/user/register',
    '/admin',
    '/api/',
    '/search',
    '/recherche'
  ]

  if (blockedPaths.some(blocked =>
    pathname === blocked || pathname.startsWith(blocked + '/')
  )) {
    return false
  }

  return true
}


async function getRobots(origin) {
  if (robotsCache.has(origin)) {
    return robotsCache.get(origin)
  }

  const robotsUrl = `${origin}/robots.txt`

  try {
    const response = await axios.get(robotsUrl, {
      timeout: 15000,
      headers: { 'User-Agent': USER_AGENT },
      validateStatus: () => true
    })

    if (response.status === 404 || response.status === 410) {
      const parser = robotsParser(robotsUrl, '')
      robotsCache.set(origin, parser)
      return parser
    }

    if (response.status < 200 || response.status >= 300) {
      console.warn(`robots.txt inaccessible : ${robotsUrl}`)
      throw new Error(`robots.txt inaccessible : ${robotsUrl}`)
    }

    const parser = robotsParser(robotsUrl, response.data)
    robotsCache.set(origin, parser)

    return parser
  } catch (error) {
    console.warn(`Impossible de lire ${robotsUrl}: ${error.message}`)
    throw new Error(
  `Impossible de lire ${robotsUrl}: ${error.message}`
)
  }
}

async function canVisit(url) {
  const origin = new URL(url).origin
  const robots = await getRobots(origin)

  if (!robots) {
  throw new Error(`robots.txt indisponible : ${origin}`)
}

  return robots.isAllowed(url, USER_AGENT) !== false
}


async function fetchWithSafeRedirects(url) {
  let currentUrl = normalizeUrl(url)

if (!currentUrl) {
  throw new Error(`URL invalide : ${url}`)
}
  const seen = new Set()

  for (let redirectCount = 0; redirectCount <= 5; redirectCount++) {
    if (!isCrawlableUrl(currentUrl)) {
      throw new Error(`URL non autorisée : ${currentUrl}`)
    }

    if (seen.has(currentUrl)) {
      throw new Error(`Boucle de redirection : ${currentUrl}`)
    }

    seen.add(currentUrl)

    if (!await canVisit(currentUrl)) {
      throw new Error(`Accès interdit par robots.txt : ${currentUrl}`)
    }

    const response = await axios.get(currentUrl, {
      timeout: 20000,
      maxRedirects: 0,
      responseType: 'text',
      headers: {
        'User-Agent': USER_AGENT
      },
      validateStatus: () => true
    })

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.location

      if (!location) {
        throw new Error('Redirection sans destination')
      }

      const nextUrl = new URL(location, currentUrl).href

      if (!isCrawlableUrl(nextUrl)) {
        throw new Error(
          `Redirection vers une URL non autorisée : ${nextUrl}`
        )
      }

      currentUrl = normalizeUrl(nextUrl)
      continue
    }

    
if (response.status !== 200) {
  const error = new Error(`Erreur HTTP ${response.status}`)

  error.status = response.status

  throw error
}


    return {
      response,
      finalUrl: currentUrl
    }
  }

  throw new Error('Trop de redirections')
}


function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}


export function extractStructuredText($) {
  const main = $('main').first()

  const mainParagraphs = main.find('p').length
  const bodyParagraphs = $('body p').length

  const root =
    main.length &&
    (bodyParagraphs === 0 ||
      mainParagraphs / bodyParagraphs >= 0.5)
      ? main
      : $('body').first()

  // Travailler sur une copie pour éviter de modifier
  // le document HTML original.
  const $copy = root.clone()

  // Retirer les éléments sans intérêt pour le RAG.
  $copy.find(
  'script, style, noscript, nav, footer, header, ' +
  'form, iframe, svg, button, aside, ' +
  '[role="navigation"], [role="banner"], ' +
  '[role="contentinfo"]'
).remove()

  // Préserver les séparations entre les blocs HTML.
  $copy.find(
    'h1, h2, h3, h4, h5, h6, ' +
    'p, li, blockquote, tr, dt, dd'
  ).each((_, element) => {
    $(element).prepend('\n\n')
    $(element).append('\n\n')
  })

  // Ajouter un espace entre les cellules d'un tableau.
  $copy.find('th, td').each((_, element) => {
    $(element).append(' | ')
  })

  const text = $copy.text()

  return text
  .replace(/\r/g, '')
  .replace(/[^\S\n]+/g, ' ')
  .replace(/ *\n */g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .split(/\n\s*\n/)
  .map(block => block.replace(/\s*\n\s*/g, ' ').trim())
  .filter(Boolean)
  .join('\n\n')
}


async function loadCrawlerState() {
  try {
    const data = await fs.readFile(STATE_FILE, 'utf-8')
    return JSON.parse(data)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {
        visited: [],
        queue: []
      }
    }

    throw error
  }
}


async function saveCrawlerState(visited, queue) {
  const temporaryFile = `${STATE_FILE}.tmp`

  const data = JSON.stringify({
    visited: [...visited],
    queue
  }, null, 2)

  await fs.writeFile(temporaryFile, data, 'utf-8')

  // Remplacer le fichier principal seulement
  // lorsque l'écriture temporaire est terminée.
  await fs.rename(temporaryFile, STATE_FILE)
}


async function loadCrawlerFailures() {
  try {
    const data = await fs.readFile(FAILURES_FILE, 'utf-8')
    const parsed = JSON.parse(data)

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed)
    ) {
      throw new Error('Format de crawler-failures.json invalide')
    }

    return parsed
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {}
    }

    throw error
  }
}

async function saveCrawlerFailures(failures) {
  const temporaryFile = `${FAILURES_FILE}.tmp`

  await fs.writeFile(
    temporaryFile,
    JSON.stringify(failures, null, 2),
    'utf-8'
  )

  await fs.rename(temporaryFile, FAILURES_FILE)
}



export async function collectPages(onPage) {
  if (typeof onPage !== 'function') {
    throw new Error(
      'Une fonction d’indexation est nécessaire.'
    )
  }

  let indexedPages = 0

  // Charger la progression précédente
  const state = await loadCrawlerState()
  const failures = await loadCrawlerFailures()

  visited.clear()

  for (const url of state.visited || []) {
  const normalized = normalizeUrl(url)

  if (normalized) {
    visited.add(normalized)
  }
}

  
const queue = []
const queued = new Set()

for (const item of state.queue || []) {
  const normalized = normalizeUrl(item.url)

  if (
  !normalized ||
  !isCrawlableUrl(normalized) ||
  visited.has(normalized) ||
  queued.has(normalized) ||
  failures[normalized]
) {
  continue
}

  queue.push({
    ...item,
    url: normalized
  })

  queued.add(normalized)
}

  const failedThisRun = []
  const resolvedUrls = new Set()

  // Ajouter les nouvelles sources à chaque lancement,
// sans réintroduire les URL déjà visitées ou en attente.
for (const source of sources) {
  const url = normalizeUrl(source.url)

  if (
  url &&
  isCrawlableUrl(url) &&
  !visited.has(url) &&
  !queued.has(url) &&
  !failures[url]
) {
  queue.push({ url, source })
  queued.add(url)

  console.log(`Nouvelle source ajoutée : ${url}`)
}
}

  await saveCrawlerState(visited, queue)

  let processedThisRun = 0

  while (queue.length > 0 && processedThisRun < MAX_PAGES) {
    
const current = queue.shift()
queued.delete(current.url)

const url = current.url

if (visited.has(url)) continue

// Conserver la page en cours dans l'état sauvegardé.
// Si le programme s'arrête, elle sera reprise.
await saveCrawlerState(
  visited,
  [current, ...queue, ...failedThisRun]
)


processedThisRun++


    

    try {

// Vérifier les règles de robots.txt
    if (!await canVisit(url)) {
      console.log(`Page ignorée (robots.txt) : ${url}`)

      visited.add(url)
      await saveCrawlerState(
  visited,
  [...queue, ...failedThisRun]
)

      continue
    }

      console.log(
        `Téléchargement (${processedThisRun}/${MAX_PAGES}) : ${url}`
      )

      const { response, finalUrl } = await fetchWithSafeRedirects(url)

const normalizedFinalUrl = normalizeUrl(finalUrl)

if (!normalizedFinalUrl) {
  throw new Error(
    `Destination invalide après redirection : ${finalUrl}`
  )
}

if (resolvedUrls.has(normalizedFinalUrl)) {
  console.log(
    `Destination déjà traitée : ${normalizedFinalUrl}`
  )

  visited.add(url)

  await saveCrawlerState(
    visited,
    [...queue, ...failedThisRun]
  )

  await wait(REQUEST_DELAY)
  continue
}


if (!isCrawlableUrl(finalUrl)) {
  console.log(`Redirection ignorée : ${url} -> ${finalUrl}`)

  
resolvedUrls.add(normalizedFinalUrl)

visited.add(url)
visited.add(normalizedFinalUrl)

await saveCrawlerState(
  visited,
  [...queue, ...failedThisRun]
)


  await wait(REQUEST_DELAY)
  continue
}


      const contentType = response.headers['content-type'] || ''

      // Ignorer les fichiers qui ne sont pas du HTML
      if (!contentType.includes('text/html')) {
        console.log(`Page ignorée (pas du HTML) : ${url}`)

        visited.add(url)
        await saveCrawlerState(
  visited,
  [...queue, ...failedThisRun]
)

        await wait(REQUEST_DELAY)
        continue
      }

      const $ = cheerio.load(response.data)

      // Trouver les liens avant de retirer les éléments inutiles
      $('a[href]').each((_, element) => {
        const href = $(element).attr('href')

        if (!href) return

        try {
          const absoluteUrl = new URL(href, finalUrl).href
          const normalized = normalizeUrl(absoluteUrl)

          if (
  normalized &&
  isCrawlableUrl(normalized) &&
  !visited.has(normalized) &&
  !queued.has(normalized) &&
  !failures[normalized]
)
{
  queue.push({
    url: normalized,
    source: current.source
  })

  queued.add(normalized)
}
        } catch {
          // Ignorer les liens invalides
        }
      })

      // Extraire le texte en conservant sa structure.
const text = extractStructuredText($)

      // Ajouter le contenu seulement s'il existe
      
const title = $('title').text().trim()
const hasContentContainer =
  $('main').length > 0 || $('article').length > 0

const hasUsefulContent =
  text.length >= 300 ||
  (
    text.length >= 100 &&
    title.length >= 10 &&
    hasContentContainer
  )

if (hasUsefulContent) {
  const document = {
  name: $('title').text().trim() || finalUrl,
  url: normalizeUrl(finalUrl),
  language: current.source.language,
  category: current.source.category,
  content: text
}

  // Attendre la confirmation de ChromaDB
  // avant de marquer la page comme visitée.
  await onPage(document)

  indexedPages++

  console.log(`Page indexée : ${url}`)
} else {
  console.log(`Page vide ignorée : ${url}`)
}


      // Marquer la page comme visitée, même si elle est vide
      visited.add(url)
      await saveCrawlerState(
  visited,
  [...queue, ...failedThisRun]
)

    

  } catch (error) {
    console.error(`Erreur pour ${url} :`, error.message)

    const attempts = (current.attempts || 0) + 1
    const permanentError = isPermanentHttpError(error)

    if (!permanentError && attempts < MAX_RETRIES) {
      failedThisRun.push({
        ...current,
        attempts
      })

      console.log(
        `Nouvelle tentative prévue (${attempts}/${MAX_RETRIES}) : ${url}`
      )
    } else {
      failures[url] = {
        attempts,
        lastError: error.message,
        lastAttempt: new Date().toISOString(),
        permanent: permanentError
      }

      await saveCrawlerFailures(failures)

      if (permanentError) {
        console.log(
          `Page mise de côté (HTTP ${error.status}) : ${url}`
        )
      } else {
        console.log(
          `Page mise de côté après ${attempts} échecs : ${url}`
        )
      }
    }

    await saveCrawlerState(
      visited,
      [...queue, ...failedThisRun]
    )
  }

  await wait(REQUEST_DELAY)
}

queue.push(...failedThisRun)

await saveCrawlerState(visited, queue)

console.log(`Total de pages indexées : ${indexedPages}`)

if (queue.length > 0) {
  console.log(
    `Limite atteinte. ${queue.length} pages restent à explorer.`
  )
}

return indexedPages
}
