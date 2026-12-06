
import { collectPages, normalizeUrl } from './scraper.js'
import { indexPage } from './indexPage.js'
import { getCollection } from '../services/vectorStore.js'

const BATCH_SIZE = 500

async function getIndexedUrls(collection) {
  const indexedUrls = new Set()
  let offset = 0

  while (true) {
    const result = await collection.get({
      limit: BATCH_SIZE,
      offset,
      include: ['metadatas']
    })

    const metadatas = result.metadatas || []

    for (const metadata of metadatas) {
      if (!metadata?.url) continue

      const url = normalizeUrl(metadata.url)

      if (url) indexedUrls.add(url)
    }

    if (result.ids.length < BATCH_SIZE) break

    offset += result.ids.length
  }

  return indexedUrls
}

async function indexDocuments() {
  console.log('Début de l’indexation...')

  const collection = await getCollection()

  console.log('Lecture des URL présentes dans ChromaDB...')

  const indexedUrls = await getIndexedUrls(collection)

  console.log(
    `URL déjà présentes dans ChromaDB : ${indexedUrls.size}`
  )

  let newPages = 0
  let skippedPages = 0

  const exploredPages = await collectPages(async document => {
    const url = normalizeUrl(document.url)

    if (!url) {
      throw new Error(`URL invalide : ${document.url}`)
    }

    if (indexedUrls.has(url)) {
      skippedPages++
      console.log(`Déjà indexée, ignorée : ${url}`)
      return
    }

    await indexPage(document, collection)

    indexedUrls.add(url)
    newPages++

    console.log(`Nouvelle page indexée : ${url}`)
  })

  console.log('\n--- BILAN ---')
  console.log(`Pages transmises au callback : ${exploredPages}`)
  console.log(`Nouvelles pages indexées : ${newPages}`)
  console.log(`Pages déjà indexées ignorées : ${skippedPages}`)
}

indexDocuments().catch(error => {
  console.error('Erreur durant l’indexation :', error)
  process.exitCode = 1
})
