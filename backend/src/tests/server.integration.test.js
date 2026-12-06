import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'


// ==========================================
// CONFIGURATION
// ==========================================

const BASE_URL =
  process.env.TEST_BASE_URL ||
  'http://localhost:3000'

const REQUEST_TIMEOUT = 240000

const TEST_TIMEOUT = 900000

const options = {
  timeout: TEST_TIMEOUT
}

const conversations = new Set()

const ADMISSION_QUESTION =
  "Quelles sont les conditions d'admission ?"

const PRECISE_ADMISSION_QUESTION =
  "Quelles sont les conditions d'admission au premier cycle en génie logiciel ?"

const SITE_QUESTION =
  'Où se trouve le bâtiment SITE ?'

const INDOOR_QUESTION =
  'Comment aller de Morisset à Pérez par un trajet intérieur ?'

const OUTDOOR_QUESTION =
  'Comment aller de Morisset à Pérez par un trajet extérieur ?'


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

  const duration = Date.now() - startedAt

  if (!response.ok) {

    console.warn('\n=== ERREUR HTTP ===')

    console.warn('Endpoint :', endpoint)

    console.warn('Méthode :', method)

    console.warn('Statut HTTP :', response.status)

    console.warn('Réponse :', data)

    console.warn('Durée :', `${duration} ms`)

    console.warn('===================\n')
  }

  return {
    status: response.status,
    data,
    duration
  }
}


// ==========================================
// CRÉATION DES CONVERSATIONS
// ==========================================

async function newConversation(
  languageMode = 'fr'
) {

  const result = await request(
    '/api/session',
    'POST',
    {
      languageMode
    }
  )

  assert.equal(result.status, 200)

  assert.equal(
    result.data.status,
    'success'
  )

  assert.ok(result.data.conversationId)

  const conversationId =
    result.data.conversationId

  conversations.add(conversationId)

  return conversationId
}


// ==========================================
// RÉCUPÉRATION D'UNE SESSION
// ==========================================

async function getSession(
  conversationId,
  languageMode = 'fr'
) {

  const result = await request(
    '/api/session',
    'POST',
    {
      conversationId,
      languageMode
    }
  )

  assert.equal(result.status, 200)

  assert.equal(
    result.data.conversationId,
    conversationId
  )

  assert.ok(
    Array.isArray(result.data.messages)
  )

  return result.data
}


// ==========================================
// ENVOI D'UN MESSAGE
// ==========================================

async function chat(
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

  console.log('Étudiant :', message)

  console.log('Chatbot :', result.data.reply)

  console.log('HTTP :', result.status)

  console.log(
    'Clarification :',
    result.data.clarificationPending === true
  )

  console.log(
    'Étape de clarification :',
    result.data.clarificationStage ||
    'Non indiquée'
  )

  console.log(
    'Statut RAG :',
    result.data.ragStatus ||
    'Non indiqué'
  )

  console.log(
    'Nombre de sources :',
    Array.isArray(result.data.sources)
      ? result.data.sources.length
      : 'Non disponible'
  )

  console.log(
    'Durée :',
    `${result.duration} ms`
  )

  console.log('==========================================\n')

  return result
}


// ==========================================
// VALIDATION D'UNE RÉPONSE
// ==========================================

function assertSuccess(result) {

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
}


// ==========================================
// VALIDATION DES CLARIFICATIONS
// ==========================================

function assertPending(result) {

  assertSuccess(result)

  assert.equal(
    result.data.clarificationPending,
    true,
    'Une clarification était attendue.'
  )

  assert.deepEqual(
    result.data.sources,
    []
  )
}


function assertPreRagPending(result) {

  assertPending(result)

  assert.notEqual(
    result.data.clarificationStage,
    'postRag',
    'Une clarification avant RAG était attendue.'
  )
}


function assertPostRagPending(result) {

  assertPending(result)

  assert.equal(
    result.data.clarificationStage,
    'postRag',
    'Une clarification après RAG était attendue.'
  )
}


// ==========================================
// VALIDATION D'UNE RÉPONSE FINALE
// ==========================================

function assertFinal(result) {

  assertSuccess(result)

  assert.notEqual(
    result.data.clarificationPending,
    true,
    'Une réponse finale était attendue.'
  )

  assert.notEqual(
    result.data.clarificationStage,
    'postRag'
  )

  if (result.data.ragStatus === 'insufficient') {

    assert.equal(
      result.data.clarificationPending,
      false
    )

    assert.deepEqual(
      result.data.sources,
      []
    )
  }
}


// ==========================================
// VALIDATION D'UNE RÉPONSE DOCUMENTAIRE
// ==========================================

function assertDocumentaryResponse(result) {

  assertSuccess(result)

  if (result.data.clarificationPending === true) {

    assertPostRagPending(result)

    return 'postRag'
  }

  assertFinal(result)

  if (result.data.ragStatus === 'insufficient') {

    return 'insufficient'
  }

  return 'final'
}


// ==========================================
// TERMINER UNE CLARIFICATION APRÈS RAG
// ==========================================

async function finishDocumentaryResponse(
  conversationId,
  result,
  languageMode = 'fr'
) {

  const decision =
    assertDocumentaryResponse(result)

  if (decision !== 'postRag') {

    return {
      result,
      additionalMessages: 0,
      postRagObserved: false
    }
  }

  console.log(
    'Clarification après RAG observée.'
  )

  const generalAnswer =
    languageMode === 'en'
      ? 'Please give me a general answer.'
      : 'Donne-moi simplement une réponse générale.'

  const finalResult = await chat(
    conversationId,
    generalAnswer,
    languageMode
  )

  assertFinal(finalResult)

  return {
    result: finalResult,
    additionalMessages: 1,
    postRagObserved: true
  }
}


// ==========================================
// VALIDATION DES SOURCES
// ==========================================

function assertSourceIntegrity(result) {

  assertSuccess(result)

  if (
    result.data.clarificationPending === true ||
    result.data.ragStatus === 'insufficient'
  ) {

    assert.deepEqual(
      result.data.sources,
      []
    )

    return
  }

  const urls = new Set()

  for (const source of result.data.sources) {

    assert.ok(source)

    assert.equal(
      typeof source,
      'object'
    )

    assert.ok(
      !Array.isArray(source)
    )

    if (
      typeof source.url === 'string' &&
      source.url.trim().length > 0
    ) {

      const url = source.url.trim()

      assert.ok(
        !urls.has(url),
        `Source dupliquée : ${url}`
      )

      urls.add(url)
    }
  }
}


// ==========================================
// VALIDATION DE L'HISTORIQUE
// ==========================================

async function assertHistory(
  conversationId,
  expectedTurns,
  languageMode = 'fr'
) {

  const session = await getSession(
    conversationId,
    languageMode
  )

  const messages = session.messages

  assert.equal(
    messages.length,
    expectedTurns.length * 2
  )

  for (
    let i = 0;
    i < expectedTurns.length;
    i++
  ) {

    const userMessage = messages[i * 2]

    const assistantMessage =
      messages[i * 2 + 1]

    assert.equal(
      userMessage.role,
      'user'
    )

    assert.equal(
      assistantMessage.role,
      'assistant'
    )

    assert.equal(
      userMessage.content,
      expectedTurns[i].question
    )

    assert.equal(
      assistantMessage.content,
      expectedTurns[i].reply
    )
  }

  return messages
}


// ==========================================
// NETTOYAGE APRÈS CHAQUE TEST
// ==========================================

// Supprimer uniquement les conversations
// créées par cette suite de tests.

afterEach(async () => {

  const errors = []

  for (const conversationId of conversations) {

    try {

      const result = await request(
        `/api/session/${conversationId}`,
        'DELETE'
      )

      if (result.status !== 200) {

        errors.push(
          `Suppression impossible : ${conversationId}`
        )
      }

    } catch (error) {

      errors.push(error.message)
    }
  }

  conversations.clear()

  assert.equal(
    errors.length,
    0,
    errors.join('\n')
  )
})


// ==========================================
// SECTION 1
// SERVEUR ET SESSIONS
// ==========================================


// ------------------------------------------
// TEST 01
// ------------------------------------------

test(
  '01 - Le backend est opérationnel',
  options,
  async () => {

    const result = await request(
      '/api/health?lang=fr'
    )

    assert.equal(result.status, 200)

    assert.equal(
      result.data.status,
      'success'
    )
  }
)


// ------------------------------------------
// TEST 02
// ------------------------------------------

test(
  '02 - Création et reprise de conversation',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const session = await getSession(
      conversationId
    )

    assert.deepEqual(
      session.messages,
      []
    )
  }
)


// ------------------------------------------
// TEST 03
// ------------------------------------------

test(
  '03 - Refus des messages vides',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,
      '   '
    )

    assert.equal(
      result.status,
      400
    )
  }
)


// ------------------------------------------
// TEST 04
// ------------------------------------------

test(
  '04 - Refus des conversations inexistantes',
  options,
  async () => {

    const result = await chat(
      'conversation-inexistante-test',
      'Bonjour'
    )

    assert.equal(
      result.status,
      410
    )
  }
)


// ==========================================
// SECTION 2
// CLARIFICATIONS STRUCTURÉES
// ==========================================


// ------------------------------------------
// TEST 05
// ------------------------------------------

test(
  '05 - Question précise sans clarification avant RAG',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,
      PRECISE_ADMISSION_QUESTION
    )

    await finishDocumentaryResponse(
      conversationId,
      result
    )
  }
)


// ------------------------------------------
// TEST 06
// ------------------------------------------

test(
  '06 - Admission ambiguë : clarification',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(result)

    assert.match(
      result.data.reply,
      /programme/i
    )

    assert.match(
      result.data.reply,
      /cycle/i
    )
  }
)


// ------------------------------------------
// TEST 07
// ------------------------------------------

test(
  '07 - Clarification progressive sur trois messages',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(first)

    const second = await chat(
      conversationId,
      'En génie logiciel.'
    )

    assertPreRagPending(second)

    assert.match(
      second.data.reply,
      /cycle|études supérieures/i
    )

    const third = await chat(
      conversationId,
      'Au premier cycle.'
    )

    await finishDocumentaryResponse(
      conversationId,
      third
    )
  }
)


// ------------------------------------------
// TEST 08
// ------------------------------------------

test(
  '08 - Clarification complète en une réponse',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(first)

    const second = await chat(
      conversationId,
      'En génie logiciel au premier cycle.'
    )

    await finishDocumentaryResponse(
      conversationId,
      second
    )
  }
)


// ==========================================
// SECTION 3
// CLARIFICATIONS GÉNÉRALES
// ==========================================


// ------------------------------------------
// TEST 09
// ------------------------------------------

test(
  '09 - Question générale sur les frais',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,
      'Combien coûtent les études ?'
    )

    assertPreRagPending(result)
  }
)


// ------------------------------------------
// TEST 10
// ------------------------------------------

test(
  '10 - Réponse à une clarification générale',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      'Combien coûtent les études ?'
    )

    assertPreRagPending(first)

    const second = await chat(
      conversationId,
      'Je suis un étudiant international au premier cycle en génie logiciel.'
    )

    await finishDocumentaryResponse(
      conversationId,
      second
    )
  }
)


// ==========================================
// SECTION 4
// ANNULATION ET LIMITE DE TENTATIVES
// ==========================================


// ------------------------------------------
// TEST 11
// ------------------------------------------

test(
  '11 - Limite de deux tentatives échouées',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(first)

    const second = await chat(
      conversationId,
      'Je ne sais pas.'
    )

    assertPreRagPending(second)

    const third = await chat(
      conversationId,
      'Peut-être.'
    )

    assertFinal(third)
  }
)


// ------------------------------------------
// TEST 12
// ------------------------------------------

test(
  '12 - Réponse générale demandée explicitement',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(first)

    const second = await chat(
      conversationId,
      'Donne-moi simplement une réponse générale.'
    )

    assertFinal(second)
  }
)


// ------------------------------------------
// TEST 13
// ------------------------------------------

test(
  '13 - Changement de sujet',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(first)

    const second = await chat(
      conversationId,
      SITE_QUESTION
    )

    assertFinal(second)
  }
)


// ==========================================
// SECTION 5
// BILINGUISME
// ==========================================


// ------------------------------------------
// TEST 14
// ------------------------------------------

test(
  '14 - Clarification structurée en anglais',
  options,
  async () => {

    const conversationId =
      await newConversation('en')

    const first = await chat(
      conversationId,
      'What are the admission requirements?',
      'en'
    )

    assertPreRagPending(first)

    assert.match(
      first.data.reply,
      /program/i
    )

    assert.match(
      first.data.reply,
      /level of study/i
    )

    const second = await chat(
      conversationId,
      'Software engineering.',
      'en'
    )

    assertPreRagPending(second)

    assert.match(
      second.data.reply,
      /undergraduate|graduate/i
    )

    const third = await chat(
      conversationId,
      'Undergraduate.',
      'en'
    )

    await finishDocumentaryResponse(
      conversationId,
      third,
      'en'
    )
  }
)


// ------------------------------------------
// TEST 15
// ------------------------------------------

test(
  '15 - Conservation automatique de la langue anglaise',
  options,
  async () => {

    const conversationId =
      await newConversation('auto')

    const first = await chat(
      conversationId,
      'What are the admission requirements?',
      'auto'
    )

    assertPreRagPending(first)

    assert.match(
      first.data.reply,
      /program/i
    )

    const second = await chat(
      conversationId,
      'Software engineering.',
      'auto'
    )

    assertPreRagPending(second)

    assert.match(
      second.data.reply,
      /undergraduate|graduate/i
    )
  }
)


// ==========================================
// SECTION 6
// NAVIGATION
// ==========================================


// ------------------------------------------
// TEST 16
// ------------------------------------------

test(
  '16 - Navigation intérieure Morisset vers Pérez',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,
      INDOOR_QUESTION
    )

    assertFinal(result)

    assert.ok(
      result.data.indoorRoute,
      'Aucun résultat de navigation intérieure.'
    )

    assert.equal(
      result.data.indoorRoute.status,
      'ok'
    )

    assert.deepEqual(
      result.data.sources,
      []
    )
  }
)


// ------------------------------------------
// TEST 17
// ------------------------------------------

test(
  '17 - Navigation extérieure',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,
      OUTDOOR_QUESTION
    )

    assertFinal(result)

    assert.ok(
      result.data.route,
      'Aucun trajet extérieur retourné.'
    )

    assert.deepEqual(
      result.data.sources,
      []
    )
  }
)


// ------------------------------------------
// TEST 18
// ------------------------------------------

test(
  '18 - Navigation pendant une clarification active',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(first)

    const second = await chat(
      conversationId,
      INDOOR_QUESTION
    )

    assertFinal(second)

    assert.ok(
      second.data.indoorRoute
    )

    assert.equal(
      second.data.indoorRoute.status,
      'ok'
    )

    const third = await chat(
      conversationId,
      SITE_QUESTION
    )

    assertFinal(third)
  }
)


// ==========================================
// SECTION 7
// ISOLATION DES CONVERSATIONS
// ==========================================


// ------------------------------------------
// TEST 19
// ------------------------------------------

test(
  '19 - Isolation de deux conversations',
  options,
  async () => {

    const conversationA =
      await newConversation()

    const conversationB =
      await newConversation()

    assert.notEqual(
      conversationA,
      conversationB
    )

    const first = await chat(
      conversationA,
      ADMISSION_QUESTION
    )

    assertPreRagPending(first)

    const second = await chat(
      conversationB,
      SITE_QUESTION
    )

    assertFinal(second)

    const third = await chat(
      conversationA,
      'En génie logiciel.'
    )

    assertPreRagPending(third)

    assert.match(
      third.data.reply,
      /cycle|études supérieures/i
    )
  }
)


// ==========================================
// SECTION 8
// HISTORIQUE ET CODE QR
// ==========================================


// ------------------------------------------
// TEST 20
// ------------------------------------------

test(
  '20 - Historique, résumé et QR à usage unique',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const turns = []

    const first = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(first)

    turns.push({
      question: ADMISSION_QUESTION,
      reply: first.data.reply
    })

    const precision =
      'En génie logiciel au premier cycle.'

    const second = await chat(
      conversationId,
      precision
    )

    const decision =
      assertDocumentaryResponse(second)

    turns.push({
      question: precision,
      reply: second.data.reply
    })

    if (decision === 'postRag') {

      const generalQuestion =
        'Donne-moi simplement une réponse générale.'

      const third = await chat(
        conversationId,
        generalQuestion
      )

      assertFinal(third)

      turns.push({
        question: generalQuestion,
        reply: third.data.reply
      })
    }

    // Vérifier l'historique complet.

    await assertHistory(
      conversationId,
      turns
    )

    // Créer le QR.

    const qr = await request(
      `/api/session/${conversationId}/qr`,
      'POST',
      {
        languageMode: 'fr'
      }
    )

    assert.equal(
      qr.status,
      200,
      JSON.stringify(qr.data)
    )

    assert.ok(qr.data.token)

    assert.ok(qr.data.url)

    assert.ok(qr.data.expiresAt)

    const token = qr.data.token

    // Prévisualiser sans consommer.

    const preview = await request(
      `/api/qr/${token}?lang=fr`
    )

    assert.equal(
      preview.status,
      200
    )

    assert.equal(
      preview.data.confirmationRequired,
      true
    )

    // Consommer le QR.

    const consumed = await request(
      `/api/qr/${token}/consume`,
      'POST',
      {
        languageMode: 'fr'
      }
    )

    assert.equal(
      consumed.status,
      200
    )

    assert.ok(
      consumed.data.summary
    )

    // Une deuxième consommation
    // doit être refusée.

    const consumedAgain = await request(
      `/api/qr/${token}/consume`,
      'POST',
      {
        languageMode: 'fr'
      }
    )

    assert.equal(
      consumedAgain.status,
      404
    )
  }
)


// ==========================================
// SECTION 9
// INTÉGRATION DOCUMENTAIRE APRÈS RAG
// ==========================================


// ------------------------------------------
// TEST 21
// ------------------------------------------

test(
  '21 - Question documentaire simple sans clarification inutile',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,
      SITE_QUESTION
    )

    assertFinal(result)

    assertSourceIntegrity(result)

    assert.equal(
      result.data.conversationId,
      conversationId
    )
  }
)


// ------------------------------------------
// TEST 22
// ------------------------------------------

test(
  '22 - Admission avec programme, cycle et province connus',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,

      "Quelles sont les conditions d'admission au premier cycle en génie logiciel pour un candidat ayant effectué ses études secondaires au Québec ?"
    )

    const decision =
      assertDocumentaryResponse(result)

    if (decision === 'postRag') {

      // La province, le programme et le cycle
      // sont déjà connus.
      //
      // Une autre précision peut être légitime,
      // mais ces informations ne doivent pas
      // être demandées à nouveau.

      assert.doesNotMatch(
        result.data.reply,

        /dans quelle province|quelle est votre province|quel programme|quel cycle|premier cycle ou études supérieures/i
      )

      await finishDocumentaryResponse(
        conversationId,
        result
      )
    }

    assertSourceIntegrity(result)
  }
)


// ------------------------------------------
// TEST 23
// ------------------------------------------

test(
  '23 - Analyse documentaire avec situation potentiellement ambiguë',
  options,
  async context => {

    const conversationId =
      await newConversation()

    const result = await chat(
      conversationId,
      PRECISE_ADMISSION_QUESTION
    )

    const decision =
      assertDocumentaryResponse(result)

    if (decision !== 'postRag') {

      context.skip(
        `Clarification après RAG non déclenchée : ${decision}.`
      )

      return
    }

    assertPostRagPending(result)

    assertSourceIntegrity(result)

    await assertHistory(
      conversationId,
      [
        {
          question: PRECISE_ADMISSION_QUESTION,
          reply: result.data.reply
        }
      ]
    )
  }
)


// ------------------------------------------
// TEST 24
// ------------------------------------------

test(
  '24 - Réponse à une clarification documentaire',
  options,
  async context => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      PRECISE_ADMISSION_QUESTION
    )

    const decision =
      assertDocumentaryResponse(first)

    if (decision !== 'postRag') {

      context.skip(
        'Les documents n’ont pas déclenché de clarification après RAG.'
      )

      return
    }

    const clarification =
      first.data.reply

    let precision

    if (
      /province|ontario|québec|études secondaires/i
        .test(clarification)
    ) {

      precision =
        'Mes études secondaires ont été effectuées au Québec.'

    } else if (
      /international|canadien|résidence permanente/i
        .test(clarification)
    ) {

      precision =
        'Je suis un étudiant canadien.'

    } else {

      context.skip(
        `Question documentaire non prévue par ce scénario : ${clarification}`
      )

      return
    }

    const second = await chat(
      conversationId,
      precision
    )

    assertFinal(second)

    assertSourceIntegrity(second)

    await assertHistory(
      conversationId,
      [
        {
          question: PRECISE_ADMISSION_QUESTION,
          reply: first.data.reply
        },

        {
          question: precision,
          reply: second.data.reply
        }
      ]
    )
  }
)


// ------------------------------------------
// TEST 25
// ------------------------------------------

test(
  '25 - Réponse générale après clarification documentaire',
  options,
  async context => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      PRECISE_ADMISSION_QUESTION
    )

    const decision =
      assertDocumentaryResponse(first)

    if (decision !== 'postRag') {

      context.skip(
        'Aucune clarification documentaire à annuler.'
      )

      return
    }

    const second = await chat(
      conversationId,
      'Donne-moi simplement une réponse générale.'
    )

    assertFinal(second)

    assertSourceIntegrity(second)
  }
)


// ------------------------------------------
// TEST 26
// ------------------------------------------

test(
  '26 - Limite de deux réponses insuffisantes après RAG',
  options,
  async context => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      PRECISE_ADMISSION_QUESTION
    )

    const decision =
      assertDocumentaryResponse(first)

    if (decision !== 'postRag') {

      context.skip(
        'Aucune clarification documentaire active.'
      )

      return
    }

    const second = await chat(
      conversationId,
      'Je ne sais pas.'
    )

    assertPending(second)

    const third = await chat(
      conversationId,
      'Peut-être.'
    )

    assertFinal(third)

    assertSourceIntegrity(third)
  }
)


// ------------------------------------------
// TEST 27
// ------------------------------------------

test(
  '27 - Changement de sujet pendant une clarification après RAG',
  options,
  async context => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      PRECISE_ADMISSION_QUESTION
    )

    const decision =
      assertDocumentaryResponse(first)

    if (decision !== 'postRag') {

      context.skip(
        'Aucune clarification documentaire active.'
      )

      return
    }

    const second = await chat(
      conversationId,
      SITE_QUESTION
    )

    assertFinal(second)

    assertSourceIntegrity(second)

    // Une nouvelle question ambiguë doit
    // créer sa propre clarification.

    const third = await chat(
      conversationId,
      ADMISSION_QUESTION
    )

    assertPreRagPending(third)

    assert.match(
      third.data.reply,
      /programme/i
    )

    assert.match(
      third.data.reply,
      /cycle/i
    )
  }
)


// ------------------------------------------
// TEST 28
// ------------------------------------------

test(
  '28 - Navigation pendant une clarification après RAG',
  options,
  async context => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,
      PRECISE_ADMISSION_QUESTION
    )

    const decision =
      assertDocumentaryResponse(first)

    if (decision !== 'postRag') {

      context.skip(
        'Aucune clarification documentaire active.'
      )

      return
    }

    const second = await chat(
      conversationId,
      INDOOR_QUESTION
    )

    assertFinal(second)

    assert.ok(
      second.data.indoorRoute
    )

    assert.equal(
      second.data.indoorRoute.status,
      'ok'
    )

    assert.deepEqual(
      second.data.sources,
      []
    )

    const third = await chat(
      conversationId,
      SITE_QUESTION
    )

    assertFinal(third)
  }
)


// ------------------------------------------
// TEST 29
// ------------------------------------------

test(
  '29 - Intégrité des sources après analyse documentaire',
  options,
  async () => {

    const conversationId =
      await newConversation()

    const first = await chat(
      conversationId,

      'Quels sont les frais de scolarité annuels pour un étudiant international au premier cycle en génie logiciel ?'
    )

    assertDocumentaryResponse(first)

    assertSourceIntegrity(first)

    const completed =
      await finishDocumentaryResponse(
        conversationId,
        first
      )

    assertFinal(completed.result)

    assertSourceIntegrity(
      completed.result
    )
  }
)


// ------------------------------------------
// TEST 30
// ------------------------------------------

test(
  '30 - Analyse documentaire après RAG en anglais',
  options,
  async () => {

    const conversationId =
      await newConversation('en')

    const first = await chat(
      conversationId,

      'What are the admission requirements for an undergraduate software engineering applicant?',

      'en'
    )

    const decision =
      assertDocumentaryResponse(first)

    if (decision === 'postRag') {

      assert.match(
        first.data.reply,

        /\b(what|which|where|are|do|did|could|would|please|your|you)\b/i,

        'Une clarification en anglais était attendue.'
      )
    }

    const completed =
      await finishDocumentaryResponse(
        conversationId,
        first,
        'en'
      )

    assertFinal(completed.result)

    assertSourceIntegrity(
      completed.result
    )
  }
)