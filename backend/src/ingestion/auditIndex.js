
import { getCollection } from '../services/vectorStore.js'
import { normalizeUrl } from './scraper.js'

async function auditIndex() {
  const collection = await getCollection()

  const batchSize = 500
  let offset = 0

  const urls = new Set()
  const canonicalGroups = new Map()
  let totalChunks = 0

  while (true) {
    const result = await collection.get({
      limit: batchSize,
      offset,
      include: ['metadatas']
    })

    if (result.ids.length === 0) break

    totalChunks += result.ids.length

    for (const metadata of result.metadatas) {
      const url = metadata?.url

      if (!url) continue

      urls.add(url)

      const canonical = normalizeUrl(url)

      if (!canonical) continue

      if (!canonicalGroups.has(canonical)) {
        canonicalGroups.set(canonical, new Set())
      }

      canonicalGroups.get(canonical).add(url)
    }

    offset += result.ids.length

    if (result.ids.length < batchSize) break
  }

  const duplicates = [...canonicalGroups.entries()]
    .filter(([, variants]) => variants.size > 1)

  console.log('\n--- AUDIT CHROMADB ---')
  console.log(`Passages : ${totalChunks}`)
  console.log(`URL distinctes : ${urls.size}`)
  console.log(`URL normalisées : ${canonicalGroups.size}`)
  console.log(`Groupes avec variantes : ${duplicates.length}`)

  console.log('\n--- EXEMPLES DE VARIANTES ---')

  for (const [canonical, variants] of duplicates.slice(0, 10)) {
    console.log(`\nURL normalisée : ${canonical}`)

    for (const variant of variants) {
      console.log(`  - ${variant}`)
    }
  }

  console.log('\n--- FIN DE L’AUDIT ---')
}

auditIndex().catch(error => {
  console.error('Erreur durant l’audit :', error)
  process.exitCode = 1
})
