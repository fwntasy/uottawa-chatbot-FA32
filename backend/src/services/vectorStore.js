import { ChromaClient } from 'chromadb'

const client = new ChromaClient({
  host: 'localhost',
  port: 8000,
  ssl: false
})

const COLLECTION_NAME = 'uottawa_documents'

export async function getCollection() {
  try {
    return await client.getCollection({
      name: COLLECTION_NAME,
      embeddingFunction: null
    })
  } catch (error) {
    return await client.createCollection({
      name: COLLECTION_NAME,
      embeddingFunction: null
    })
  }
}