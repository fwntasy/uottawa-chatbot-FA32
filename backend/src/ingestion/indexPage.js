import { splitIntoChunks } from './chunker.js'
import { generateEmbeddings } from '../services/embeddings.js'



export async function indexPage(document, collection) {
  const chunks = splitIntoChunks([document])

  console.log(`Nombre de passages créés : ${chunks.length}`)

  if (chunks.length === 0) {
    throw new Error('Aucun passage à indexer')
  }

  console.log(`Indexation de : ${document.url}`)

  const existing = await collection.get({
    where: { url: document.url },
    include: ['documents', 'metadatas', 'embeddings']
  })

  const oldIds = existing.ids || []
  const newIds = chunks.map(chunk => chunk.id)

  const embeddings = await generateEmbeddings(
  chunks.map(chunk => chunk.content)
)

  const newIdSet = new Set(newIds)
  const idsToDelete = oldIds.filter(id => !newIdSet.has(id))

  // Sauvegarde des anciennes données en mémoire.
  const backup = {
    ids: [...oldIds],
    documents: existing.documents || [],
    metadatas: existing.metadatas || [],
    embeddings: existing.embeddings || []
  }

  try {
    await collection.upsert({
      ids: newIds,
      embeddings,
      documents: chunks.map(chunk => chunk.content),
      metadatas: chunks.map(chunk => chunk.metadata)
    })

    if (idsToDelete.length > 0) {
      await collection.delete({ ids: idsToDelete })

      console.log(
        `${idsToDelete.length} anciens passages supprimés.`
      )
    }

    console.log(
      `${newIds.length} passages enregistrés : ${document.url}`
    )
  } catch (error) {
    console.error(
      `Erreur pendant la mise à jour de ${document.url}`
    )

    // Tenter de restaurer les anciens passages.
    try {
      if (backup.ids.length > 0) {
        await collection.upsert({
          ids: backup.ids,
          embeddings: backup.embeddings,
          documents: backup.documents,
          metadatas: backup.metadatas
        })
      }

      // Retirer les nouveaux identifiants qui
      // n'existaient pas avant cette mise à jour.
      const oldIdSet = new Set(oldIds)
      const addedIds = newIds.filter(
        id => !oldIdSet.has(id)
      )

      if (addedIds.length > 0) {
        await collection.delete({ ids: addedIds })
      }

      console.log('Restauration terminée.')
    } catch (restoreError) {
      console.error(
        'ATTENTION : restauration incomplète :',
        restoreError.message
      )
    }

    throw error
  }
}
