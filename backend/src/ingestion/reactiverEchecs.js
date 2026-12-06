
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const STATE_FILE = path.join(__dirname, 'reindex-state.json')
const PREVIEW_ONLY = !process.argv.includes('--apply')

async function reactiverEchecs() {
  const content = await fs.readFile(STATE_FILE, 'utf-8')
  const state = JSON.parse(content)

  if (!Array.isArray(state.completed)) {
    throw new Error('Format invalide : completed doit être un tableau')
  }

  if (
    !state.failures ||
    typeof state.failures !== 'object' ||
    Array.isArray(state.failures)
  ) {
    throw new Error('Format invalide : failures doit être un objet')
  }

  const completed = new Set(state.completed)
  const failures = state.failures

  const candidates = Object.entries(failures)
    .filter(([url, failure]) => {
      return (
        !completed.has(url) &&
        (failure?.attempts || 0) >= 3 &&
        typeof failure?.lastError === 'string' &&
        /^Contenu trop court\s*\(\d+\s*caractères?\)/i.test(
          failure.lastError.trim()
        )
      )
    })
    .map(([url]) => url)

  console.log('\n--- RÉACTIVATION DES ÉCHECS ---')
  console.log('Pages terminées :', completed.size)
  console.log('Échecs enregistrés :', Object.keys(failures).length)
  console.log('URL admissibles à la réactivation :', candidates.length)

  console.log('\nExemples :')
  for (const url of candidates.slice(0, 10)) {
    console.log('-', url)
  }

  if (PREVIEW_ONLY) {
    console.log('\nMODE PRÉVISUALISATION')
    console.log('Aucun fichier modifié.')
    console.log('Pour appliquer : node reactiverEchecs.js --apply')
    return
  }

  if (candidates.length === 0) {
    console.log('\nAucune URL à réactiver.')
    return
  }

  // Sauvegarde unique, sans écraser une sauvegarde existante.
  const backupFile = path.join(
    __dirname,
    `reindex-state.backup-${Date.now()}.json`
  )

  await fs.copyFile(
    STATE_FILE,
    backupFile,
    fs.constants.COPYFILE_EXCL
  )

  for (const url of candidates) {
    delete failures[url]
  }

  const temporaryFile = `${STATE_FILE}.reactivation.tmp`

  try {
    await fs.writeFile(
      temporaryFile,
      JSON.stringify(state, null, 2),
      'utf-8'
    )

    await fs.rename(temporaryFile, STATE_FILE)
  } catch (error) {
    await fs.rm(temporaryFile, { force: true })
    throw error
  }

  console.log('\n--- RÉSULTAT ---')
  console.log('URL réactivées :', candidates.length)
  console.log('Pages terminées conservées :', state.completed.length)
  console.log('Autres échecs conservés :', Object.keys(failures).length)
  console.log('Sauvegarde créée :', backupFile)
  console.log('\nRéactivation terminée.')
}

reactiverEchecs().catch(error => {
  console.error('Erreur :', error.message)
  process.exitCode = 1
})
