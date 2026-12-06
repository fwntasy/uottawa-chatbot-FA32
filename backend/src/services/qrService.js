
import { randomBytes, createHash } from 'crypto'
import db from '../database/database.js'

const QR_EXPIRATION_MINUTES = 15

// Transformer le jeton en hash pour ne pas le stocker en clair
function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

// Créer un partage temporaire
export function createQrShare(conversationId, summary) {
  if (!conversationId || !summary || !summary.trim()) {
    throw new Error('Conversation ou résumé invalide.')
  }

  const conversation = db.prepare(`
    SELECT id
    FROM conversations
    WHERE id = ? AND status = 'active'
  `).get(conversationId)

  if (!conversation) {
    throw new Error('Conversation introuvable ou inactive.')
  }

  const token = randomBytes(32).toString('hex')
  const tokenHash = hashToken(token)

  const now = new Date()
  const expiresAt = new Date(
    now.getTime() + QR_EXPIRATION_MINUTES * 60 * 1000
  )

  const transaction = db.transaction(() => {
    db.prepare(`
      INSERT INTO qr_shares (
        conversation_id,
        token_hash,
        summary,
        created_at,
        expires_at
      )
      VALUES (?, ?, ?, ?, ?)
    `).run(
      conversationId,
      tokenHash,
      summary.trim(),
      now.toISOString(),
      expiresAt.toISOString()
    )

    // La conversation reste disponible pendant la durée du QR
    db.prepare(`
      UPDATE conversations
      SET status = 'qr_pending',
          updated_at = ?,
          expires_at = ?
      WHERE id = ?
    `).run(
      now.toISOString(),
      expiresAt.toISOString(),
      conversationId
    )
  })

  transaction()

  return {
    token,
    expiresAt: expiresAt.toISOString()
  }
}

// Consulter le résumé une seule fois et supprimer les données
export function consumeQrShare(token) {
  if (!token || typeof token !== 'string') {
    return null
  }

  const tokenHash = hashToken(token)
  const now = new Date().toISOString()

  const transaction = db.transaction(() => {
    const share = db.prepare(`
      SELECT conversation_id, summary, expires_at
      FROM qr_shares
      WHERE token_hash = ?
    `).get(tokenHash)

    if (!share) {
      return null
    }

    if (share.expires_at <= now) {
      db.prepare(`
        DELETE FROM conversations
        WHERE id = ?
      `).run(share.conversation_id)

      return null
    }

    const summary = share.summary

    // La suppression de la conversation supprime aussi le partage QR
    db.prepare(`
      DELETE FROM conversations
      WHERE id = ?
    `).run(share.conversation_id)

    return summary
  })

  return transaction()
}


export function getQrSharePreview(token) {
  if (!token || typeof token !== 'string') {
    return null
  }

  const tokenHash = hashToken(token)
  const now = new Date().toISOString()

  const share = db.prepare(`
    SELECT expires_at
    FROM qr_shares
    WHERE token_hash = ?
  `).get(tokenHash)

  if (!share) {
    return null
  }

  if (share.expires_at <= now) {
    db.prepare(`
      DELETE FROM conversations
      WHERE id = (
        SELECT conversation_id
        FROM qr_shares
        WHERE token_hash = ?
      )
    `).run(tokenHash)

    return null
  }

  return {
    expiresAt: share.expires_at
  }
}

export function deleteExpiredQrShares() {
  const now = new Date().toISOString()

  const transaction = db.transaction(() => {
    const expiredShares = db.prepare(`
      SELECT conversation_id
      FROM qr_shares
      WHERE expires_at <= ?
    `).all(now)

    const deleteConversation = db.prepare(`
      DELETE FROM conversations
      WHERE id = ?
    `)

    for (const share of expiredShares) {
      deleteConversation.run(share.conversation_id)
    }

    return expiredShares.length
  })

  return transaction()
}
