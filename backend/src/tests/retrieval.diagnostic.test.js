import { test } from 'node:test'
import assert from 'node:assert/strict'


// ==========================================
// CONFIGURATION
// ==========================================

const BASE_URL =
  process.env.BASE_URL || 'http://127.0.0.1:3000'

const REQUEST_TIMEOUT = 240000

const TEST_TIMEOUT = 900000


// ==========================================
// FONCTIONS UTILITAIRES
// ==========================================

async function request(
  endpoint,
  method = 'GET',
  body = undefined
) {

  const startedAt = Date.now()

  const response = await fetch(
    `${BASE_URL}${endpoint}`,
    {
      method,

      headers: {
        'Content-Type': 'application/json'
      },

      body: body === undefined
        ? undefined
        : JSON.stringify(body),

      signal: AbortSignal.timeout(
        REQUEST_TIMEOUT
      )
    }
  )

  const rawBody = await response.text()

  let data

  try {

    data = JSON.parse(rawBody)

  } catch {

    data = {
      status: 'error',
      code: 'NON_JSON_RESPONSE',
      error: rawBody
    }

  }

  return {
    status: response.status,
    data,
    duration: Date.now() - startedAt
  }

}


// ==========================================
// CRÉATION D'UNE CONVERSATION
// ==========================================

async function createSession(languageMode = 'fr') {

  const result = await request(
    '/api/session',
    'POST',
    { languageMode }
  )

  assert.equal(
    result.status,
    200,
    JSON.stringify(result.data)
  )

  assert.equal(
    result.data.status,
    'success'
  )

  assert.ok(result.data.conversationId)

  return result.data.conversationId

}


// ==========================================
// SUPPRESSION D'UNE CONVERSATION
// ==========================================

async function deleteSession(conversationId) {

  const result = await request(
    `/api/session/${conversationId}`,
    'DELETE'
  )

  assert.equal(
    result.status,
    200,
    JSON.stringify(result.data)
  )

}


// ==========================================
// ENVOI D'UN MESSAGE
// ==========================================

async function sendMessage(
  conversationId,
  message,
  languageMode = 'fr'
) {

  const result = await request(
    '/api/chat',
    'POST',
    {
      conversationId,
      message,
      languageMode
    }
  )

  console.log('\n==========================================')

  console.log('Conversation :', conversationId)

  console.log('Étudiant :', message)

  console.log('Chatbot :', result.data.reply)

  console.log('HTTP :', result.status)

  console.log(
    'Clarification :',
    result.data.clarificationPending === true
  )

  console.log(
    'Étape :',
    result.data.clarificationStage || 'Non indiquée'
  )

  console.log(
    'Statut RAG :',
    result.data.ragStatus || 'Non indiqué'
  )

  console.log(
    'Sources :',
    JSON.stringify(result.data.sources, null, 2)
  )

  console.log(
    'Durée :',
    `${result.duration} ms`
  )

  console.log('==========================================\n')

  assert.equal(
    result.status,
    200,
    JSON.stringify(result.data)
  )

  assert.equal(
    result.data.status,
    'success'
  )

  assert.equal(
    typeof result.data.reply,
    'string'
  )

  assert.ok(
    result.data.reply.trim().length > 0
  )

  assert.ok(
    Array.isArray(result.data.sources)
  )

  return result

}


// ==========================================
// EXÉCUTION D'UN SCÉNARIO DE DIAGNOSTIC
// ==========================================

async function runDiagnostic(
  name,
  messages,
  languageMode = 'fr'
) {

  console.log('\n##########################################')

  console.log('DIAGNOSTIC :', name)

  console.log('##########################################')

  const startedAt = Date.now()

  const conversationId = await createSession(
    languageMode
  )

  const results = []

  try {

    for (const message of messages) {

      const result = await sendMessage(
        conversationId,
        message,
        languageMode
      )

      results.push(result)

    }

    const finalResult =
      results[results.length - 1]

    let decision

    if (
      finalResult.data.clarificationPending === true
    ) {

      decision =
        finalResult.data.clarificationStage === 'postRag'
          ? 'clarification après RAG'
          : 'clarification en attente'

    } else if (
      finalResult.data.ragStatus === 'insufficient'
    ) {

      decision = 'insufficient'

    } else {

      decision = 'réponse finale'

    }

    console.log('\n=== BILAN DU DIAGNOSTIC ===')

    console.log('Scénario :', name)

    console.log('Décision finale :', decision)

    console.log(
      'Nombre de messages :',
      results.length
    )

    console.log(
      'Nombre de sources finales :',
      finalResult.data.sources.length
    )

    console.log(
      'Durée totale :',
      `${Date.now() - startedAt} ms`
    )

    console.log('============================\n')

    return results

  } finally {

    await deleteSession(conversationId)

  }

}


// ==========================================
// DIAGNOSTIC 01
// LOCALISATION DU SITE
// ==========================================

test(
  '01 - Localisation du bâtiment SITE',
  { timeout: TEST_TIMEOUT },
  async () => {

    await runDiagnostic(
      'Localisation du bâtiment SITE',
      [
        'Où se trouve le bâtiment SITE ?'
      ]
    )

  }
)


// ==========================================
// DIAGNOSTIC 02
// ADMISSION GÉNÉRALE
// ==========================================

test(
  '02 - Admission générale et report d’admission',
  { timeout: TEST_TIMEOUT },
  async () => {

    await runDiagnostic(
      'Admission générale',
      [
        "Quelles sont les conditions d'admission ?",

        'Donne-moi simplement une réponse générale.'
      ]
    )

  }
)


// ==========================================
// DIAGNOSTIC 03
// ADMISSION EN GÉNIE LOGICIEL
// ==========================================

test(
  '03 - Admission au premier cycle en génie logiciel',
  { timeout: TEST_TIMEOUT },
  async () => {

    await runDiagnostic(
      'Admission en génie logiciel',
      [
        "Quelles sont les conditions d'admission au premier cycle en génie logiciel ?"
      ]
    )

  }
)


// ==========================================
// DIAGNOSTIC 04
// ADMISSION POUR UN CANDIDAT DU QUÉBEC
// ==========================================

test(
  '04 - Admission avec province connue',
  { timeout: TEST_TIMEOUT },
  async () => {

    await runDiagnostic(
      'Admission pour un candidat du Québec',
      [
        "Quelles sont les conditions d'admission au premier cycle en génie logiciel pour un candidat ayant effectué ses études secondaires au Québec ?"
      ]
    )

  }
)


// ==========================================
// DIAGNOSTIC 05
// FRAIS DE SCOLARITÉ INTERNATIONAUX
// ==========================================

test(
  '05 - Frais de scolarité internationaux',
  { timeout: TEST_TIMEOUT },
  async () => {

    await runDiagnostic(
      'Frais de scolarité internationaux',
      [
        'Quels sont les frais de scolarité annuels pour un étudiant international au premier cycle en génie logiciel ?'
      ]
    )

  }
)