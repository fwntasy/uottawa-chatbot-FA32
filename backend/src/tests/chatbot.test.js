import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// ==========================================
// CONFIGURATION
// ==========================================

const currentDirectory = path.dirname(
  fileURLToPath(import.meta.url)
)

const mode = process.env.TEST_MODE || 'unit'

const suites = {
  unit: [
  'clarification.test.js',
  'postRagClarification.test.js',
  'documentCompatibility.test.js'
],

  live: [
    'postRagClarification.live.test.js'
  ],

  retrieval: [
    'retrieval.diagnostic.test.js'
  ],

  integration: [
    'server.integration.test.js'
  ]
}

// ==========================================
// VALIDATION DU MODE
// ==========================================

const validModes = [
  ...Object.keys(suites),
  'all'
]

if (!validModes.includes(mode)) {
  console.error(`Mode invalide : ${mode}`)
  console.error(`Modes disponibles : ${validModes.join(', ')}`)
  process.exit(1)
}

const selectedFiles = mode === 'all'
  ? Object.values(suites).flat()
  : suites[mode]

// ==========================================
// ENVIRONNEMENT DES PROCESSUS ENFANTS
// ==========================================

const childEnv = { ...process.env }

delete childEnv.NODE_TEST_CONTEXT

// ==========================================
// EXÉCUTION DES TESTS
// ==========================================

const results = []
const totalStartedAt = Date.now()

for (const filename of selectedFiles) {

  console.log('\n==========================================')
  console.log(`Exécution : ${filename}`)
  console.log('==========================================\n')

  const startedAt = Date.now()

  const result = spawnSync(
    process.execPath,

    [
      '--test',
      '--test-concurrency=1',
      path.join(currentDirectory, filename)
    ],

    {
      cwd: path.resolve(currentDirectory, '..'),
      stdio: 'inherit',
      env: childEnv,
      timeout: 3500000
    }
  )

  const duration = (Date.now() - startedAt) / 1000

  const success =
    !result.error &&
    result.status === 0 &&
    !result.signal

  if (result.error) {
    console.error(result.error.message)
  }

  if (result.signal) {
    console.error(`Processus interrompu : ${result.signal}`)
  }

  results.push({
    filename,
    success,
    duration
  })
}

// ==========================================
// RÉSUMÉ FINAL
// ==========================================

console.log('\n==========================================')
console.log('RÉSUMÉ GLOBAL DES SUITES')
console.log('==========================================\n')

for (const result of results) {

  const status = result.success ? '✅ OK' : '❌ ÉCHEC'

  console.log(
    `${status} | ${result.filename} | ` +
    `${result.duration.toFixed(2)} s`
  )
}

const passed = results.filter(r => r.success).length
const failed = results.length - passed

const totalDuration =
  (Date.now() - totalStartedAt) / 1000

console.log('\nSuites exécutées :', results.length)
console.log('Suites réussies :', passed)
console.log('Suites échouées :', failed)
console.log('Durée totale :', totalDuration.toFixed(2), 's')

process.exitCode = failed > 0 ? 1 : 0