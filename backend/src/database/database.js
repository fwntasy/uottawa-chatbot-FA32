
import Database from 'better-sqlite3'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Le fichier SQLite sera créé dans backend/data
const databasePath = path.join(__dirname, '../../data/chatbot.db')

const db = new Database(databasePath)

// Activer les clés étrangères
db.pragma('foreign_keys = ON')

// Créer la table des conversations
db.exec(`
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
  );
`)

// Créer la table des messages
db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    sources TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (conversation_id)
      REFERENCES conversations(id)
      ON DELETE CASCADE
  );
`)

// Créer la table des partages par QR code
db.exec(`
  CREATE TABLE IF NOT EXISTS qr_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL UNIQUE,
    token_hash TEXT NOT NULL UNIQUE,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,

    FOREIGN KEY (conversation_id)
      REFERENCES conversations(id)
      ON DELETE CASCADE
  );
`)

/* Créer la table des clarifications en cours */
db.exec(`
  CREATE TABLE IF NOT EXISTS conversation_clarifications (
    conversation_id TEXT PRIMARY KEY,

    topic TEXT NOT NULL,

    known_fields TEXT NOT NULL DEFAULT '{}',

    missing_fields TEXT NOT NULL DEFAULT '[]',

    original_question TEXT NOT NULL,

    updated_at TEXT NOT NULL,

    FOREIGN KEY (conversation_id)
      REFERENCES conversations(id)
      ON DELETE CASCADE
  );
`)


// Vérifier les colonnes existantes.
const clarificationColumns = db
  .prepare('PRAGMA table_info(conversation_clarifications)')
  .all()

const hasClarificationQuestion =
  clarificationColumns.some(
    column => column.name === 'clarification_question'
  )

// Ajouter la colonne si elle n'existe pas.
if (!hasClarificationQuestion) {
  db.exec(`
    ALTER TABLE conversation_clarifications
    ADD COLUMN clarification_question TEXT
  `)
}


const hasFailedAttempts = db
  .prepare('PRAGMA table_info(conversation_clarifications)')
  .all()
  .some(column => column.name === 'failed_attempts')

if (!hasFailedAttempts) {
  db.exec(`
    ALTER TABLE conversation_clarifications
    ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0
  `)
}

export default db
