
const OLLAMA_URL = 'http://localhost:11434/api/embed'
const EMBEDDING_MODEL = 'nomic-embed-text'

export async function generateEmbedding(text) {
  if (!text || typeof text !== 'string') {
    throw new Error('Le texte à transformer est invalide.')
  }

  const response = await fetch(OLLAMA_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: text
    })
  })

  if (!response.ok) {
    throw new Error(`Erreur Ollama : ${response.status}`)
  }

  const data = await response.json()

  return data.embeddings[0]
}


export async function generateEmbeddings(texts) {
  if (!Array.isArray(texts) || texts.length === 0) {
    return []
  }

  const BATCH_SIZE = 10
  const embeddings = []

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE)

    const response = await fetch('http://localhost:11434/api/embed', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'nomic-embed-text',
        input: batch
      })
    })

    if (!response.ok) {
      throw new Error(
        `Erreur Ollama : HTTP ${response.status}`
      )
    }

    const data = await response.json()

    if (
      !Array.isArray(data.embeddings) ||
      data.embeddings.length !== batch.length
    ) {
      throw new Error(
        'Nombre incorrect d’embeddings retournés par Ollama'
      )
    }

    for (const embedding of data.embeddings) {
      if (
        !Array.isArray(embedding) ||
        embedding.length === 0 ||
        !embedding.every(Number.isFinite)
      ) {
        throw new Error('Embedding invalide reçu d’Ollama')
      }
    }

    embeddings.push(...data.embeddings)

    console.log(
      `Embeddings générés : ${embeddings.length}/${texts.length}`
    )
  }

  return embeddings
}
