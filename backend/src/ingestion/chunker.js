
import { createHash } from 'crypto'

const CHUNK_SIZE = 1200
const OVERLAP = 180
const MIN_CHUNK_SIZE = 600

function findCutPosition(text, start, targetEnd) {
  if (targetEnd >= text.length) {
    return text.length
  }

  const minimumEnd = Math.min(
    start + MIN_CHUNK_SIZE,
    targetEnd
  )

  // Privilégier une séparation entre paragraphes.
for (let i = targetEnd; i >= minimumEnd; i--) {
  if (text.slice(i - 2, i) === '\n\n') {
    return i
  }
}

  // Chercher une fin de phrase près de la limite.
  for (let i = targetEnd; i >= minimumEnd; i--) {
    if (
      /[.!?]/.test(text[i - 1] || '') &&
      /\s/.test(text[i] || '')
    ) {
      return i
    }
  }

  // Sinon, couper à la fin d'un mot.
  for (let i = targetEnd; i > start; i--) {
    if (/\s/.test(text[i] || '')) {
      return i
    }
  }

  // Dernier recours : couper à la limite.
  return targetEnd
}

function findNextStart(text, start, end) {
  const overlapStart = Math.max(start + 1, end - OVERLAP)

  // Recommencer de préférence au début d'un paragraphe.
for (let i = overlapStart; i < end; i++) {
  if (text.slice(i - 2, i) === '\n\n') {
    return i
  }
}

  // Recommencer de préférence au début d'une phrase.
  for (let i = overlapStart; i < end; i++) {
    if (
      i === 0 ||
      (
        /[.!?]/.test(text[i - 1] || '') &&
        /\s/.test(text[i] || '')
      )
    ) {
      const next = i === 0 ? 0 : i + 1

      if (next > start && next < end) {
        return next
      }
    }
  }

  // Sinon, recommencer au début d'un mot.
  for (let i = overlapStart; i < end; i++) {
    if (
      /\s/.test(text[i - 1] || '') &&
      !/\s/.test(text[i] || '')
    ) {
      return i
    }
  }

  return overlapStart
}

export function splitIntoChunks(documents) {
  const chunks = []

  for (const doc of documents) {
    const text = String(doc.content || '')
  .replace(/\r\n?/g, '\n')
  .replace(/[^\S\n]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

    if (!text) continue

    const urlHash = createHash('sha256')
      .update(doc.url)
      .digest('hex')
      .slice(0, 16)

    let start = 0
    let chunkIndex = 0

    while (start < text.length) {
      const targetEnd = Math.min(
        start + CHUNK_SIZE,
        text.length
      )

      const end = findCutPosition(
        text,
        start,
        targetEnd
      )

      const content = text.slice(start, end).trim()

      if (content) {
        chunks.push({
          id: `${urlHash}-${chunkIndex}`,
          content,
          metadata: {
            source: doc.name,
            url: doc.url,
            category: doc.category,
            language: doc.language
          }
        })

        chunkIndex++
      }

      if (end >= text.length) {
        break
      }

      const nextStart = findNextStart(
        text,
        start,
        end
      )

      // Garantir une progression à chaque itération.
      start = nextStart > start ? nextStart : end
    }
  }

  console.log(
    `Nombre de passages créés : ${chunks.length}`
  )

  return chunks
}
