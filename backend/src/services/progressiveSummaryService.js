
import { generateConversationSummary } from './summaryService.js'
import {
  getActiveConversation,
  getConversationMessages
} from './conversationService.js'

const summaryCache = new Map()

function getEntry(conversationId) {
  if (!summaryCache.has(conversationId)) {
    summaryCache.set(conversationId, {
      summary: null,
      language: null,
      messageCount: 0,
      pending: null,
      generation: 0
    })
  }

  return summaryCache.get(conversationId)
}

// Préparer un résumé en arrière-plan.
export function prepareConversationSummary(conversationId, language = 'fr') {
  if (!getActiveConversation(conversationId)) return

  const messages = getConversationMessages(conversationId)
  const entry = getEntry(conversationId)

  // Ne rien faire si la même version est déjà prête.
  if (
    entry.summary &&
    entry.messageCount === messages.length &&
    entry.language === language
  ) {
    return
  }

  // Éviter plusieurs générations simultanées.
  if (entry.pending) return

  const generation = ++entry.generation
  const messageCount = messages.length

  const task = generateConversationSummary(messages, language)
    .then(summary => {
      // Ne pas recréer un cache supprimé entre-temps.
      if (summaryCache.get(conversationId) !== entry) return

      // Ne conserver que les résumés encore pertinents.
      if (
        entry.generation === generation &&
        getActiveConversation(conversationId)
      ) {
        entry.summary = summary
        entry.language = language
        entry.messageCount = messageCount
      }
    })
    .catch(error => {
      console.error('Résumé progressif :', error.message)
    })
    .finally(() => {
      if (entry.pending === task) {
        entry.pending = null
      }
    })

  entry.pending = task
}

// Récupérer un résumé prêt ou le compléter à la demande.
export async function getPreparedConversationSummary(
  conversationId,
  language = 'fr'
) {
  const entry = getEntry(conversationId)

  // Attendre une génération déjà en cours.
  if (entry.pending) {
    await entry.pending
  }

  if (!getActiveConversation(conversationId)) {
    throw new Error('Conversation expirée ou supprimée.')
  }

  const messages = getConversationMessages(conversationId)

  if (
    entry.summary &&
    entry.messageCount === messages.length &&
    entry.language === language
  ) {
    return entry.summary
  }

  // Solution de secours si le cache est absent ou périmé.
  return generateConversationSummary(messages, language)
}

// Supprimer immédiatement les données temporaires.
export function clearPreparedConversationSummary(conversationId) {
  summaryCache.delete(conversationId)
}

// Nettoyer les caches dont les conversations ont expiré.
export function cleanupPreparedSummaries() {
  for (const conversationId of summaryCache.keys()) {
    if (!getActiveConversation(conversationId)) {
      summaryCache.delete(conversationId)
    }
  }
}
