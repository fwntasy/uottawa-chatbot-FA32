
import { mkdir, appendFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

// Les signalements sont indépendants des conversations et des QR codes.
const FEEDBACK_FILE = join(process.cwd(), 'data', 'feedback.jsonl')

const ALLOWED_CATEGORIES = new Set([
  'information',
  'navigation',
  'technical',
  'other'
])

export async function saveFeedback(input) {
  const category = input?.category

  const description =
    typeof input?.description === 'string'
      ? input.description.trim()
      : ''

  const language = input?.language === 'en' ? 'en' : 'fr'

  // Vérifier les données avant de les enregistrer.
  if (
    !ALLOWED_CATEGORIES.has(category) ||
    description.length < 10 ||
    description.length > 2000
  ) {
    const error = new Error('Invalid feedback')
    error.status = 400
    throw error
  }

  const entry = {
    id: randomUUID(),
    category,
    description,
    language,
    createdAt: new Date().toISOString()
  }

  // Créer le dossier data s'il n'existe pas.
  await mkdir(dirname(FEEDBACK_FILE), { recursive: true })

  // Ajouter le signalement au fichier.
  await appendFile(
    FEEDBACK_FILE,
    JSON.stringify(entry) + '\n',
    {
      encoding: 'utf8',
      mode: 0o600
    }
  )

  return entry.id
}
