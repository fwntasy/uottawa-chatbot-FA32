
import { randomUUID } from 'crypto'
import db from '../database/database.js'

const INACTIVITY_MINUTES = 5

// Créer une nouvelle conversation
export function createConversation() {
  const id = randomUUID()
  const now = new Date()
  const expiresAt = new Date(
    now.getTime() + INACTIVITY_MINUTES * 60 * 1000
  )

  db.prepare(`
    INSERT INTO conversations (
      id, created_at, updated_at, expires_at, status
    )
    VALUES (?, ?, ?, ?, 'active')
  `).run(
    id,
    now.toISOString(),
    now.toISOString(),
    expiresAt.toISOString()
  )

  return id
}

// Enregistrer un message
export function saveMessage(conversationId, role, content, sources = []) {
  const now = new Date()
  const expiresAt = new Date(
    now.getTime() + INACTIVITY_MINUTES * 60 * 1000
  )

  db.prepare(`
    INSERT INTO messages (
      conversation_id, role, content, sources, created_at
    )
    VALUES (?, ?, ?, ?, ?)
  `).run(
    conversationId,
    role,
    content,
    JSON.stringify(sources),
    now.toISOString()
  )

  db.prepare(`
    UPDATE conversations
    SET updated_at = ?, expires_at = ?
    WHERE id = ? AND status = 'active'
  `).run(
    now.toISOString(),
    expiresAt.toISOString(),
    conversationId
  )
}

// Récupérer l'historique
export function getConversationMessages(conversationId) {
  return db.prepare(`
    SELECT role, content, sources, created_at
    FROM messages
    WHERE conversation_id = ?
    ORDER BY id ASC
  `).all(conversationId).map(message => ({
    ...message,
    sources: JSON.parse(message.sources || '[]')
  }))
}

// Vérifier si une conversation est encore valide
export function getActiveConversation(conversationId) {
  const conversation = db.prepare(`
    SELECT *
    FROM conversations
    WHERE id = ?
      AND status = 'active'
      AND expires_at > ?
  `).get(conversationId, new Date().toISOString())

  return conversation || null
}

// Supprimer les conversations expirées
export function deleteExpiredConversations() {
  return db.prepare(`
    DELETE FROM conversations
    WHERE expires_at <= ?
      AND status = 'active'
  `).run(new Date().toISOString()).changes
}

// Terminer une conversation immédiatement
export function deleteConversation(conversationId) {
  return db.prepare(`
    DELETE FROM conversations
    WHERE id = ?
  `).run(conversationId).changes
}

/**
 * Créer ou mettre à jour une clarification.
 */


export function saveClarification(
  conversationId,
  topic,
  knownFields,
  missingFields,
  originalQuestion,
  clarificationQuestion = null,
  failedAttempts = 0
) {
  const now = new Date().toISOString()

  db.prepare(`
    INSERT INTO conversation_clarifications (
      conversation_id,
      topic,
      known_fields,
      missing_fields,
      original_question,
      clarification_question,
      failed_attempts,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(conversation_id) DO UPDATE SET
      topic = excluded.topic,
      known_fields = excluded.known_fields,
      missing_fields = excluded.missing_fields,
      original_question = excluded.original_question,
      clarification_question = excluded.clarification_question,
      failed_attempts = excluded.failed_attempts,
      updated_at = excluded.updated_at
  `).run(
    conversationId,
    topic,
    JSON.stringify(knownFields),
    JSON.stringify(missingFields),
    originalQuestion,
    clarificationQuestion,
    failedAttempts,
    now
  )
}



/**
 * Récupérer la clarification d'une conversation.
 */


export function getClarification(conversationId) {
  const row = db.prepare(`
    SELECT
      topic,
      known_fields,
      missing_fields,
      original_question,
      clarification_question,
      failed_attempts,
      updated_at
    FROM conversation_clarifications
    WHERE conversation_id = ?
  `).get(conversationId)

  if (!row) {
    return null
  }

  return {
    topic: row.topic,
    knownFields: JSON.parse(row.known_fields),
    missingFields: JSON.parse(row.missing_fields),
    originalQuestion: row.original_question,
    clarificationQuestion: row.clarification_question,
    failedAttempts: row.failed_attempts,
    updatedAt: row.updated_at
  }
}



/**
 * Supprimer une clarification terminée ou abandonnée.
 */
export function clearClarification(conversationId) {
  return db.prepare(`
    DELETE FROM conversation_clarifications
    WHERE conversation_id = ?
  `).run(conversationId).changes
}
