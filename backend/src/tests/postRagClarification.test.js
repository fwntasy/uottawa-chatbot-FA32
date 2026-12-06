import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'

import {
  createConversation,
  deleteConversation,
  saveClarification,
  getClarification
} from '../services/conversationService.js'

import {
  analyzePostRag,
  buildInsufficientResponse
} from '../services/postRagClarificationService.js'

import {
  analyzeUnstructuredFollowUp
} from '../services/clarificationService.js'

import {
  startPostRagClarification,
  processClarificationFollowUp
} from '../services/clarificationFlowService.js'


// ==========================================
// CONFIGURATION
// ==========================================

const originalFetch = globalThis.fetch

const conversations = new Set()

let ollamaCalls = 0
let lastRequest = null
let requestHistory = []

const ORIGINAL_QUESTION =
  "Quelles sont les conditions d'admission ?"

const SEARCH_QUERY =
  ORIGINAL_QUESTION +
  "\nProgramme: génie logiciel" +
  "\nCycle d'études: premier cycle"

const CLARIFICATION_QUESTION =
  'Dans quelle province avez-vous effectué vos études secondaires ?'

const MISSING_INFORMATION =
  'Province des études secondaires'

const KNOWN_FIELDS = {
  program: 'génie logiciel',
  studyLevel: 'premier cycle'
}


// ==========================================
// DOCUMENTS FICTIFS
// ==========================================

// Ces documents sont exclusivement destinés
// aux tests. Ils ne représentent pas des
// conditions officielles d'admission.

const DOCUMENTS = [
  {
    content:
      'Document fictif concernant les candidats ayant étudié en Ontario.',

    metadata: {
      source: 'Admission Ontario - Test',
      url: 'https://example.com/ontario'
    }
  },

  {
    content:
      'Document fictif concernant les candidats ayant étudié au Québec.',

    metadata: {
      source: 'Admission Québec - Test',
      url: 'https://example.com/quebec'
    }
  },

  {
    content:
      'Document fictif concernant les heures de la bibliothèque.',

    metadata: {
      source: 'Bibliothèque - Test',
      url: 'https://example.com/library'
    }
  }
]


// ==========================================
// FONCTIONS UTILITAIRES
// ==========================================

function newConversation() {

  const id = createConversation()

  conversations.add(id)

  return id
}


// ==========================================
// SIMULATION D'OLLAMA
// ==========================================

function mockOllama(...responses) {

  let index = 0

  globalThis.fetch = async (url, options) => {

    ollamaCalls++

    lastRequest = JSON.parse(options.body)

    requestHistory.push(lastRequest)

    assert.match(
      String(url),
      /11434\/api\/chat/
    )

    assert.ok(
      index < responses.length,
      'Appel supplémentaire inattendu à Ollama.'
    )

    const response = responses[index++]

    // Simuler une erreur réseau.

    if (response instanceof Error) {

      throw response
    }

    // Simuler une erreur HTTP.

    if (
      response &&
      typeof response === 'object' &&
      Number.isInteger(response.mockHttpStatus)
    ) {

      return {
        ok: false,
        status: response.mockHttpStatus,

        json: async () => ({
          error: 'Erreur HTTP simulée.'
        })
      }
    }

    // Simuler une réponse normale.

    return {
      ok: true,
      status: 200,

      json: async () => ({
        message: {
          content:
            typeof response === 'string'
              ? response
              : JSON.stringify(response)
        }
      })
    }
  }
}


// ==========================================
// INTERDICTION DES APPELS À OLLAMA
// ==========================================

function forbidOllama() {

  globalThis.fetch = async () => {

    ollamaCalls++

    throw new Error(
      'Aucun appel à Ollama ne devrait être effectué.'
    )
  }
}


// ==========================================
// CONSTRUCTION DES ANALYSES FICTIVES
// ==========================================

function readyAnalysis(overrides = {}) {

  return {
    decision: 'ready',
    reason: 'Documents pertinents.',
    clarificationQuestion: null,
    missingInformation: null,
    relevantDocumentIds: [1, 2],
    ...overrides
  }
}


function clarificationAnalysis(overrides = {}) {

  return {
    decision: 'clarification',
    reason: 'Plusieurs situations sont possibles.',
    clarificationQuestion: CLARIFICATION_QUESTION,
    missingInformation: MISSING_INFORMATION,
    relevantDocumentIds: [1, 2],
    ...overrides
  }
}


function insufficientAnalysis(overrides = {}) {

  return {
    decision: 'insufficient',
    reason: 'Documents insuffisants.',
    clarificationQuestion: null,
    missingInformation: null,
    relevantDocumentIds: [],
    ...overrides
  }
}


function followUpAnalysis(
  decision,
  interpretedAnswer = null
) {

  return {
    decision,
    interpretedAnswer
  }
}


// ==========================================
// CRÉATION DES CLARIFICATIONS
// ==========================================

function createPostRagClarification(
  conversationId,
  options = {}
) {

  return startPostRagClarification(
    conversationId,
    ORIGINAL_QUESTION,
    SEARCH_QUERY,
    clarificationAnalysis(),
    { ...KNOWN_FIELDS },
    options
  )
}


function createGeneralClarification(conversationId) {

  saveClarification(
    conversationId,
    'general',
    { studyLevel: 'premier cycle' },
    ['generalAnswer'],
    'Combien coûtent les études ?',
    'Êtes-vous un étudiant international ?',
    0
  )
}


// ==========================================
// VÉRIFICATION DE LA PERSISTANCE
// ==========================================

function assertPostRagStatePreserved(
  conversationId,
  previousState
) {

  assert.deepEqual(
    getClarification(conversationId),
    previousState
  )
}


// ==========================================
// VÉRIFICATION DES REJETS APRÈS CORRECTION
// ==========================================

async function assertRejectedAfterRetry(
  invalidResponse,
  expectedMessage,
  options = {}
) {
  const callsBefore = ollamaCalls
  const historyBefore = requestHistory.length

  mockOllama(
    invalidResponse,
    invalidResponse
  )

  const result = await analyzePostRag(
    SEARCH_QUERY,
    DOCUMENTS,
    'fr',
    options
  )

  assert.equal(result.decision, 'analysis_failed')

  assert.ok(
    typeof result.reason === 'string' &&
    result.reason.trim().length > 0
  )

  assert.equal(result.clarificationQuestion, null)
  assert.equal(result.missingInformation, null)
  assert.deepEqual(result.relevantDocumentIds, [])

  assert.equal(ollamaCalls - callsBefore, 2)

  assert.equal(
    requestHistory.length - historyBefore,
    2
  )

  const correctionPrompt =
    requestHistory[historyBefore + 1].messages[0].content

  assert.match(
    correctionPrompt,
    /TENTATIVE CORRECTIVE/
  )

  assert.match(
    correctionPrompt,
    expectedMessage
  )
}


// ==========================================
// VÉRIFICATION D'UNE RÉCUPÉRATION RÉUSSIE
// ==========================================

async function assertSuccessfulRecovery(
  invalidResponse,
  validResponse = readyAnalysis(),
  options = {},
  language = 'fr'
) {

  const callsBefore = ollamaCalls

  mockOllama(
    invalidResponse,
    validResponse
  )

  const result = await analyzePostRag(
    SEARCH_QUERY,
    DOCUMENTS,
    language,
    options
  )

  assert.deepEqual(
    result,
    validResponse
  )

  assert.equal(
    ollamaCalls - callsBefore,
    2
  )

  return result
}


// ==========================================
// NETTOYAGE APRÈS CHAQUE TEST
// ==========================================

afterEach(() => {

  globalThis.fetch = originalFetch

  ollamaCalls = 0

  lastRequest = null

  requestHistory = []

  for (const id of conversations) {

    deleteConversation(id)
  }

  conversations.clear()
})


// ==========================================
// PARTIE 1
// ANALYSE DOCUMENTAIRE APRÈS RAG
// ==========================================


// ------------------------------------------
// TEST 01
// ------------------------------------------

test('01 - Documents pertinents : ready', async () => {

  mockOllama(readyAnalysis())

  const result = await analyzePostRag(
    SEARCH_QUERY,
    DOCUMENTS,
    'fr'
  )

  assert.equal(result.decision, 'ready')

  assert.deepEqual(
    result.relevantDocumentIds,
    [1, 2]
  )

  assert.equal(result.clarificationQuestion, null)

  assert.equal(result.missingInformation, null)

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 02
// ------------------------------------------

test('02 - Ambiguïté documentaire : clarification', async () => {

  mockOllama(clarificationAnalysis())

  const result = await analyzePostRag(
    SEARCH_QUERY,
    DOCUMENTS,
    'fr'
  )

  assert.equal(result.decision, 'clarification')

  assert.equal(
    result.clarificationQuestion,
    CLARIFICATION_QUESTION
  )

  assert.equal(
    result.missingInformation,
    MISSING_INFORMATION
  )

  assert.deepEqual(
    result.relevantDocumentIds,
    [1, 2]
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 03
// ------------------------------------------

test('03 - Documents hors sujet : insufficient', async () => {

  mockOllama(insufficientAnalysis())

  const result = await analyzePostRag(
    SEARCH_QUERY,
    [DOCUMENTS[2]],
    'fr'
  )

  assert.equal(result.decision, 'insufficient')

  assert.deepEqual(
    result.relevantDocumentIds,
    []
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 04
// ------------------------------------------

test('04 - Aucun document : aucun appel Ollama', async () => {

  forbidOllama()

  const result = await analyzePostRag(
    SEARCH_QUERY,
    [],
    'fr'
  )

  assert.equal(result.decision, 'insufficient')

  assert.equal(ollamaCalls, 0)
})


// ------------------------------------------
// TEST 05
// ------------------------------------------

test('05 - Documents non exploitables', async () => {

  forbidOllama()

  const result = await analyzePostRag(
    SEARCH_QUERY,

    [
      null,
      {},
      { content: '' },
      { content: '   ' }
    ],

    'fr'
  )

  assert.equal(result.decision, 'insufficient')

  assert.equal(ollamaCalls, 0)
})


// ------------------------------------------
// TEST 06
// ------------------------------------------

test('06 - Requête documentaire vide', async () => {

  forbidOllama()

  await assert.rejects(
    () => analyzePostRag(
      '   ',
      DOCUMENTS,
      'fr'
    ),

    /Requête documentaire invalide/
  )

  assert.equal(ollamaCalls, 0)
})


// ------------------------------------------
// TEST 07
// ------------------------------------------

test('07 - Décision documentaire inconnue', async () => {

  await assertRejectedAfterRetry(
    readyAnalysis({
      decision: 'unknown'
    }),

    /Décision après RAG invalide/
  )
})


// ------------------------------------------
// TEST 08
// ------------------------------------------

test('08 - Identifiant documentaire hors limites', async () => {

  await assertRejectedAfterRetry(
    readyAnalysis({
      relevantDocumentIds: [99]
    }),

    /Identifiant documentaire invalide/
  )
})


// ------------------------------------------
// TEST 09
// ------------------------------------------

test('09 - Identifiants documentaires invalides', async () => {

  for (const invalidId of [0, -1, 1.5, '1']) {

    await assertRejectedAfterRetry(
      readyAnalysis({
        relevantDocumentIds: [invalidId]
      }),

      /Identifiant documentaire invalide/
    )
  }

  assert.equal(ollamaCalls, 8)
})


// ------------------------------------------
// TEST 10
// ------------------------------------------

test('10 - Suppression des identifiants dupliqués', async () => {

  mockOllama(
    readyAnalysis({
      relevantDocumentIds: [1, 1, 2, 2]
    })
  )

  const result = await analyzePostRag(
    SEARCH_QUERY,
    DOCUMENTS
  )

  assert.deepEqual(
    result.relevantDocumentIds,
    [1, 2]
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 11
// ------------------------------------------

test('11 - Ready sans document pertinent interdit', async () => {

  await assertRejectedAfterRetry(
    readyAnalysis({
      relevantDocumentIds: []
    }),

    /Aucun document pertinent/
  )
})


// ------------------------------------------
// TEST 12
// ------------------------------------------

test('12 - Clarification sans question interdite', async () => {

  await assertRejectedAfterRetry(
    clarificationAnalysis({
      clarificationQuestion: null
    }),

    /Question après RAG invalide/
  )
})


// ------------------------------------------
// TEST 13
// ------------------------------------------

test('13 - Clarification sans information manquante', async () => {

  await assertRejectedAfterRetry(
    clarificationAnalysis({
      missingInformation: ''
    }),

    /Information manquante invalide/
  )
})


// ------------------------------------------
// TEST 14
// ------------------------------------------

test('14 - Clarification documentaire non autorisée', async () => {

  await assertRejectedAfterRetry(
    clarificationAnalysis(),

    /Une clarification supplémentaire est interdite/,

    {
      allowClarification: false
    }
  )
})


// ------------------------------------------
// TEST 15
// ------------------------------------------

test('15 - Réponses insuffisantes bilingues', () => {

  const french = buildInsufficientResponse('fr')

  const english = buildInsufficientResponse('en')

  assert.equal(typeof french, 'string')

  assert.equal(typeof english, 'string')

  assert.ok(french.trim().length > 0)

  assert.ok(english.trim().length > 0)

  assert.notEqual(french, english)

  assert.equal(ollamaCalls, 0)
})


// ==========================================
// PARTIE 2
// ANALYSE NON STRUCTURÉE OPTIMISÉE
// ==========================================


// ------------------------------------------
// TEST 16
// ------------------------------------------

test('16 - Réponse suffisante en un seul appel', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis(
      'answered',
      'Études secondaires effectuées au Québec'
    )
  )

  const result = await analyzeUnstructuredFollowUp(
    'Au Québec.',
    getClarification(id),
    'fr'
  )

  assert.equal(result.decision, 'answered')

  assert.equal(
    result.interpretedAnswer,
    'Études secondaires effectuées au Québec'
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 17
// ------------------------------------------

test('17 - Réponse insuffisante en un seul appel', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('insufficient')
  )

  const result = await analyzeUnstructuredFollowUp(
    'Je ne sais pas.',
    getClarification(id),
    'fr'
  )

  assert.equal(result.decision, 'insufficient')

  assert.equal(result.interpretedAnswer, null)

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 18
// ------------------------------------------

test('18 - Détection du changement de sujet', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('topicChanged')
  )

  const result = await analyzeUnstructuredFollowUp(
    'Où se trouve la bibliothèque ?',
    getClarification(id),
    'fr'
  )

  assert.equal(result.decision, 'topicChanged')

  assert.equal(result.interpretedAnswer, null)

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 19
// ------------------------------------------

test('19 - Détection de la demande générale', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('generalAnswer')
  )

  const result = await analyzeUnstructuredFollowUp(
    'Donne-moi une réponse générale.',
    getClarification(id),
    'fr'
  )

  assert.equal(result.decision, 'generalAnswer')

  assert.equal(result.interpretedAnswer, null)

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 20
// ------------------------------------------

test('20 - Réponse vide sans appel Ollama', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  forbidOllama()

  const result = await analyzeUnstructuredFollowUp(
    '   ',
    getClarification(id),
    'fr'
  )

  assert.equal(result.decision, 'insufficient')

  assert.equal(result.interpretedAnswer, null)

  assert.equal(ollamaCalls, 0)
})


// ------------------------------------------
// TEST 21
// ------------------------------------------

test('21 - Décision non structurée invalide', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('unknown')
  )

  await assert.rejects(
    () => analyzeUnstructuredFollowUp(
      'Au Québec.',
      getClarification(id),
      'fr'
    ),

    /Décision de suivi non structurée invalide/
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 22
// ------------------------------------------

test('22 - Réponse suffisante sans précision', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('answered', null)
  )

  await assert.rejects(
    () => analyzeUnstructuredFollowUp(
      'Au Québec.',
      getClarification(id),
      'fr'
    ),

    /Précision interprétée invalide/
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 23
// ------------------------------------------

test('23 - Réponse insuffisante avec précision interdite', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis(
      'insufficient',
      'Précision inventée'
    )
  )

  await assert.rejects(
    () => analyzeUnstructuredFollowUp(
      'Je ne sais pas.',
      getClarification(id),
      'fr'
    ),

    /précision null/i
  )

  assert.equal(ollamaCalls, 1)
})


// ==========================================
// PARTIE 3
// PERSISTANCE SQLITE APRÈS RAG
// ==========================================


// ------------------------------------------
// TEST 24
// ------------------------------------------

test('24 - Création d’une clarification après RAG', () => {

  const id = newConversation()

  forbidOllama()

  const result = createPostRagClarification(id)

  assert.equal(result.status, 'pending')

  assert.equal(result.topic, 'postRag')

  assert.equal(result.structured, false)

  assert.equal(
    result.question,
    CLARIFICATION_QUESTION
  )

  assert.equal(
    result.allowPostRagClarification,
    false
  )

  const state = getClarification(id)

  assert.ok(state)

  assert.equal(state.topic, 'postRag')

  assert.equal(state.failedAttempts, 0)

  assert.deepEqual(
    state.missingFields,
    ['postRagAnswer']
  )

  assert.equal(ollamaCalls, 0)
})


// ------------------------------------------
// TEST 25
// ------------------------------------------

test('25 - Conservation de la question et des précisions', () => {

  const id = newConversation()

  createPostRagClarification(id)

  const state = getClarification(id)

  assert.equal(
    state.originalQuestion,
    ORIGINAL_QUESTION
  )

  assert.equal(
    state.knownFields.program,
    KNOWN_FIELDS.program
  )

  assert.equal(
    state.knownFields.studyLevel,
    KNOWN_FIELDS.studyLevel
  )

  assert.equal(
    state.knownFields.previousSearchQuery,
    SEARCH_QUERY
  )

  assert.equal(
    state.knownFields.postRagMissingInformation,
    MISSING_INFORMATION
  )
})


// ------------------------------------------
// TEST 26
// ------------------------------------------

test('26 - Création après RAG non autorisée', () => {

  const id = newConversation()

  const result = createPostRagClarification(
    id,

    {
      allowPostRagClarification: false
    }
  )

  assert.equal(result.status, 'skipped')

  assert.equal(
    result.reason,
    'clarificationNotAllowed'
  )

  assert.equal(
    getClarification(id),
    null
  )
})


// ------------------------------------------
// TEST 27
// ------------------------------------------

test('27 - Aucune clarification pour une décision ready', () => {

  const id = newConversation()

  const result = startPostRagClarification(
    id,
    ORIGINAL_QUESTION,
    SEARCH_QUERY,
    readyAnalysis(),
    KNOWN_FIELDS
  )

  assert.equal(result.status, 'skipped')

  assert.equal(
    result.reason,
    'clarificationNotRequired'
  )

  assert.equal(getClarification(id), null)
})


// ------------------------------------------
// TEST 28
// ------------------------------------------

test('28 - Protection contre une clarification déjà active', () => {

  const id = newConversation()

  createPostRagClarification(id)

  const before = getClarification(id)

  const result = createPostRagClarification(id)

  assert.equal(result.status, 'skipped')

  assert.equal(
    result.reason,
    'clarificationAlreadyPending'
  )

  assertPostRagStatePreserved(
    id,
    before
  )
})


// ------------------------------------------
// TEST 29
// ------------------------------------------

test('29 - Isolation des clarifications après RAG', () => {

  const first = newConversation()

  const second = newConversation()

  createPostRagClarification(first)

  assert.ok(getClarification(first))

  assert.equal(
    getClarification(second),
    null
  )

  createGeneralClarification(second)

  assert.equal(
    getClarification(first).topic,
    'postRag'
  )

  assert.equal(
    getClarification(second).topic,
    'general'
  )
})


// ------------------------------------------
// TEST 30
// ------------------------------------------

test('30 - Suppression en cascade après RAG', () => {

  const id = newConversation()

  createPostRagClarification(id)

  assert.ok(getClarification(id))

  deleteConversation(id)

  assert.equal(
    getClarification(id),
    null
  )
})


// ==========================================
// PARTIE 4
// FLUX COMPLET ET PRÉVENTION DES BOUCLES
// ==========================================


// ------------------------------------------
// TEST 31
// ------------------------------------------

test('31 - Clarification après RAG complétée', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  const precision =
    'Études secondaires effectuées au Québec'

  mockOllama(
    followUpAnalysis(
      'answered',
      precision
    )
  )

  const result = await processClarificationFollowUp(
    id,
    'Au Québec.',
    'fr'
  )

  assert.equal(result.status, 'completed')

  assert.equal(result.topic, 'postRag')

  assert.equal(
    result.originalQuestion,
    ORIGINAL_QUESTION
  )

  assert.equal(
    result.knownFields.postRagAnswer,
    precision
  )

  assert.equal(
    result.knownFields.program,
    KNOWN_FIELDS.program
  )

  assert.equal(
    result.knownFields.studyLevel,
    KNOWN_FIELDS.studyLevel
  )

  assert.ok(
    result.searchQuery.startsWith(SEARCH_QUERY)
  )

  assert.match(
    result.searchQuery,
    /Québec/i
  )

  assert.doesNotMatch(
    result.searchQuery,
    /previousSearchQuery|postRagMissingInformation/
  )

  assert.equal(
    result.allowPostRagClarification,
    false
  )

  assert.equal(getClarification(id), null)

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 32
// ------------------------------------------

test('32 - Première réponse insuffisante après RAG', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  const before = getClarification(id)

  mockOllama(
    followUpAnalysis('insufficient')
  )

  const result = await processClarificationFollowUp(
    id,
    'Je ne sais pas.',
    'fr'
  )

  assert.equal(result.status, 'pending')

  assert.equal(result.failedAttempts, 1)

  assert.equal(
    result.question,
    CLARIFICATION_QUESTION
  )

  assert.equal(
    result.allowPostRagClarification,
    false
  )

  const state = getClarification(id)

  assert.equal(state.failedAttempts, 1)

  assert.deepEqual(
    state.knownFields,
    before.knownFields
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 33
// ------------------------------------------

test('33 - Deux réponses insuffisantes après RAG', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('insufficient'),
    followUpAnalysis('insufficient')
  )

  const first = await processClarificationFollowUp(
    id,
    'Je ne sais pas.',
    'fr'
  )

  assert.equal(first.status, 'pending')

  assert.equal(first.failedAttempts, 1)

  const second = await processClarificationFollowUp(
    id,
    'Peut-être.',
    'fr'
  )

  assert.equal(second.status, 'cancelled')

  assert.equal(second.reason, 'maxAttempts')

  assert.equal(second.failedAttempts, 2)

  assert.equal(
    second.searchQuery,
    SEARCH_QUERY
  )

  assert.equal(
    second.allowPostRagClarification,
    false
  )

  assert.equal(getClarification(id), null)

  assert.equal(ollamaCalls, 2)
})


// ------------------------------------------
// TEST 34
// ------------------------------------------

test('34 - Deux réponses vides après RAG', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  forbidOllama()

  const first = await processClarificationFollowUp(
    id,
    '',
    'fr'
  )

  assert.equal(first.status, 'pending')

  assert.equal(first.failedAttempts, 1)

  const second = await processClarificationFollowUp(
    id,
    '   ',
    'fr'
  )

  assert.equal(second.status, 'cancelled')

  assert.equal(second.reason, 'maxAttempts')

  assert.equal(second.failedAttempts, 2)

  assert.equal(
    second.allowPostRagClarification,
    false
  )

  assert.equal(getClarification(id), null)

  assert.equal(ollamaCalls, 0)
})


// ------------------------------------------
// TEST 35
// ------------------------------------------

test('35 - Réponse générale après RAG', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('generalAnswer')
  )

  const result = await processClarificationFollowUp(
    id,
    'Donne-moi une réponse générale.',
    'fr'
  )

  assert.equal(result.status, 'cancelled')

  assert.equal(result.reason, 'general')

  assert.equal(
    result.searchQuery,
    SEARCH_QUERY
  )

  assert.equal(
    result.allowPostRagClarification,
    false
  )

  assert.equal(getClarification(id), null)

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 36
// ------------------------------------------

test('36 - Changement de sujet après RAG', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('topicChanged')
  )

  const result = await processClarificationFollowUp(
    id,
    'Où se trouve la bibliothèque ?',
    'fr'
  )

  assert.equal(result.status, 'cancelled')

  assert.equal(result.reason, 'topicChanged')

  assert.equal(result.searchQuery, undefined)

  assert.equal(
    result.allowPostRagClarification,
    true
  )

  assert.equal(getClarification(id), null)

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 37
// ------------------------------------------

test('37 - Réponse valide après une tentative échouée', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  mockOllama(
    followUpAnalysis('insufficient'),

    followUpAnalysis(
      'answered',
      'Études secondaires effectuées en Ontario'
    )
  )

  const first = await processClarificationFollowUp(
    id,
    'Je ne sais pas.',
    'fr'
  )

  assert.equal(first.status, 'pending')

  assert.equal(first.failedAttempts, 1)

  const second = await processClarificationFollowUp(
    id,
    'En Ontario.',
    'fr'
  )

  assert.equal(second.status, 'completed')

  assert.match(
    second.searchQuery,
    /Ontario/i
  )

  assert.equal(
    second.allowPostRagClarification,
    false
  )

  assert.equal(getClarification(id), null)

  assert.equal(ollamaCalls, 2)
})


// ------------------------------------------
// TEST 38
// ------------------------------------------

test('38 - Erreur Ollama sans perte de clarification après RAG', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  const before = getClarification(id)

  mockOllama(
    new Error('Ollama indisponible')
  )

  await assert.rejects(
    () => processClarificationFollowUp(
      id,
      'Au Québec.',
      'fr'
    ),

    /Ollama indisponible/
  )

  assertPostRagStatePreserved(
    id,
    before
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 39
// ------------------------------------------

test('39 - JSON invalide sans modification de SQLite', async () => {

  const id = newConversation()

  createPostRagClarification(id)

  const before = getClarification(id)

  mockOllama('JSON invalide')

  await assert.rejects(
    () => processClarificationFollowUp(
      id,
      'Au Québec.',
      'fr'
    ),

    /JSON invalide/i
  )

  assertPostRagStatePreserved(
    id,
    before
  )

  assert.equal(ollamaCalls, 1)
})


// ------------------------------------------
// TEST 40
// ------------------------------------------

test('40 - Clarification générale avant RAG optimisée', async () => {

  const id = newConversation()

  createGeneralClarification(id)

  mockOllama(
    followUpAnalysis(
      'answered',
      'Étudiant international'
    )
  )

  const result = await processClarificationFollowUp(
    id,
    'Oui.',
    'fr'
  )

  assert.equal(result.status, 'completed')

  assert.equal(
    result.knownFields.generalAnswer,
    'Étudiant international'
  )

  assert.equal(
    result.knownFields.studyLevel,
    'premier cycle'
  )

  assert.match(
    result.searchQuery,
    /international/i
  )

  assert.match(
    result.searchQuery,
    /premier cycle/i
  )

  assert.equal(
    result.allowPostRagClarification,
    true
  )

  assert.equal(getClarification(id), null)

  assert.equal(ollamaCalls, 1)
})


// ==========================================
// PARTIE 5
// RÉCUPÉRATION DES RÉPONSES INVALIDES
// ==========================================


// ------------------------------------------
// TEST 41
// ------------------------------------------

test('41 - Récupération après un JSON invalide', async () => {

  await assertSuccessfulRecovery(
    '{"decision":',
    readyAnalysis()
  )
})


// ------------------------------------------
// TEST 42
// ------------------------------------------

test('42 - Récupération après une réponse vide', async () => {

  await assertSuccessfulRecovery(
    '   ',
    readyAnalysis()
  )
})


// ------------------------------------------
// TEST 43
// ------------------------------------------

test('43 - Récupération après un objet JSON incorrect', async () => {

  for (const invalidResponse of [
    null,
    [],
    42,
    '"Réponse textuelle"'
  ]) {

    await assertSuccessfulRecovery(
      invalidResponse,
      readyAnalysis()
    )
  }

  assert.equal(ollamaCalls, 8)
})


// ------------------------------------------
// TEST 44
// ------------------------------------------

test('44 - Récupération après une décision invalide', async () => {

  await assertSuccessfulRecovery(
    readyAnalysis({
      decision: 'unknown'
    }),

    readyAnalysis()
  )
})


// ------------------------------------------
// TEST 45
// ------------------------------------------

test('45 - Récupération après une justification manquante', async () => {

  const invalidResponse = readyAnalysis()

  delete invalidResponse.reason

  await assertSuccessfulRecovery(
    invalidResponse,
    readyAnalysis()
  )
})


// ------------------------------------------
// TEST 46
// ------------------------------------------

test('46 - Récupération après un identifiant invalide', async () => {

  await assertSuccessfulRecovery(
    readyAnalysis({
      relevantDocumentIds: [99]
    }),

    readyAnalysis({
      relevantDocumentIds: [2]
    })
  )
})


// ------------------------------------------
// TEST 47
// ------------------------------------------

test('47 - Récupération après une question manquante', async () => {

  const invalidResponse = clarificationAnalysis()

  delete invalidResponse.clarificationQuestion

  const result = await assertSuccessfulRecovery(
    invalidResponse,
    clarificationAnalysis()
  )

  assert.equal(result.decision, 'clarification')

  assert.equal(
    result.clarificationQuestion,
    CLARIFICATION_QUESTION
  )
})


// ------------------------------------------
// TEST 48
// ------------------------------------------

test('48 - Récupération après une information manquante invalide', async () => {

  const result = await assertSuccessfulRecovery(
    clarificationAnalysis({
      missingInformation: null
    }),

    clarificationAnalysis()
  )

  assert.equal(
    result.missingInformation,
    MISSING_INFORMATION
  )
})


// ------------------------------------------
// TEST 49
// ------------------------------------------

test('49 - Récupération après une clarification interdite', async () => {

  const result = await assertSuccessfulRecovery(
    clarificationAnalysis(),

    readyAnalysis({
      reason: 'Les deux situations peuvent être présentées.'
    }),

    {
      allowClarification: false
    }
  )

  assert.equal(result.decision, 'ready')

  assert.equal(result.clarificationQuestion, null)

  assert.equal(result.missingInformation, null)

  // Le schéma correctif ne doit pas
  // réautoriser la clarification.

  assert.deepEqual(
    lastRequest.format.properties.decision.enum,
    ['ready', 'insufficient']
  )

  assert.equal(
    lastRequest.format.properties.clarificationQuestion.type,
    'null'
  )

  assert.equal(
    lastRequest.format.properties.missingInformation.type,
    'null'
  )
})


// ------------------------------------------
// TEST 50
// ------------------------------------------

test('50 - Deux réponses invalides consécutives', async () => {

  mockOllama(
    'JSON invalide',

    readyAnalysis({
      relevantDocumentIds: [99]
    }),

    // Cette troisième réponse ne doit
    // jamais être utilisée.
    readyAnalysis()
  )

  const result = await analyzePostRag(
    SEARCH_QUERY,
    DOCUMENTS,
    'fr'
  )

  assert.deepEqual(result, {
    decision: 'analysis_failed',
    reason: 'L’analyse documentaire n’a pas pu être validée.',
    clarificationQuestion: null,
    missingInformation: null,
    relevantDocumentIds: []
  })

  assert.equal(ollamaCalls, 2)

  assert.equal(requestHistory.length, 2)
})
// ------------------------------------------
// TEST 51
// ------------------------------------------

test('51 - Erreur réseau sans tentative corrective', async () => {

  const networkError = new Error(
    'Connexion à Ollama impossible.'
  )

  mockOllama(
    networkError,
    readyAnalysis()
  )

  await assert.rejects(
    () => analyzePostRag(
      SEARCH_QUERY,
      DOCUMENTS,
      'fr'
    ),

    error => {

      assert.equal(error, networkError)

      return true
    }
  )

  assert.equal(ollamaCalls, 1)

  assert.equal(requestHistory.length, 1)
})


// ------------------------------------------
// TEST 52
// ------------------------------------------

test('52 - Erreur HTTP sans tentative corrective', async () => {

  mockOllama(
    {
      mockHttpStatus: 503
    },

    readyAnalysis()
  )

  await assert.rejects(
    () => analyzePostRag(
      SEARCH_QUERY,
      DOCUMENTS,
      'fr'
    ),

    /Erreur Ollama : 503/
  )

  assert.equal(ollamaCalls, 1)

  assert.equal(requestHistory.length, 1)
})


// ------------------------------------------
// TEST 53
// ------------------------------------------

test('53 - Erreur réseau pendant la correction', async () => {

  const networkError = new Error(
    'Connexion interrompue pendant la correction.'
  )

  mockOllama(
    'JSON invalide',
    networkError,
    readyAnalysis()
  )

  await assert.rejects(
    () => analyzePostRag(
      SEARCH_QUERY,
      DOCUMENTS,
      'fr'
    ),

    error => {

      assert.equal(error, networkError)

      return true
    }
  )

  assert.equal(ollamaCalls, 2)

  assert.equal(requestHistory.length, 2)
})


// ------------------------------------------
// TEST 54
// ------------------------------------------

test('54 - Conservation du contexte et du schéma JSON', async () => {

  await assertSuccessfulRecovery(
    'JSON invalide',
    readyAnalysis()
  )

  assert.equal(requestHistory.length, 2)

  const firstRequest = requestHistory[0]

  const secondRequest = requestHistory[1]

  // Même modèle.

  assert.equal(
    secondRequest.model,
    firstRequest.model
  )

  // Mêmes paramètres de génération.

  assert.deepEqual(
    secondRequest.options,
    firstRequest.options
  )

  assert.equal(
    secondRequest.stream,
    firstRequest.stream
  )

  // Même schéma JSON.

  assert.deepEqual(
    secondRequest.format,
    firstRequest.format
  )

  // Même contexte documentaire.

  const firstUserMessage = firstRequest.messages.find(
    message => message.role === 'user'
  )

  const secondUserMessage = secondRequest.messages.find(
    message => message.role === 'user'
  )

  assert.ok(firstUserMessage)

  assert.ok(secondUserMessage)

  assert.equal(
    secondUserMessage.content,
    firstUserMessage.content
  )

  // Vérification du contenu original.

  const context = JSON.parse(
    secondUserMessage.content
  )

  assert.equal(
    context.studentRequest,
    SEARCH_QUERY
  )

  assert.equal(
    context.allowClarification,
    true
  )

  assert.equal(
    context.documents.length,
    DOCUMENTS.length
  )

  for (let i = 0; i < DOCUMENTS.length; i++) {

    assert.equal(
      context.documents[i].id,
      i + 1
    )

    assert.equal(
      context.documents[i].content,
      DOCUMENTS[i].content.trim()
    )

    assert.equal(
      context.documents[i].source,
      DOCUMENTS[i].metadata.source
    )

    assert.equal(
      context.documents[i].url,
      DOCUMENTS[i].metadata.url
    )
  }

  // Le prompt original doit être conservé.

  const firstSystemMessage = firstRequest.messages.find(
    message => message.role === 'system'
  )

  const secondSystemMessage = secondRequest.messages.find(
    message => message.role === 'system'
  )

  assert.ok(firstSystemMessage)

  assert.ok(secondSystemMessage)

  assert.ok(
    secondSystemMessage.content.startsWith(
      firstSystemMessage.content
    )
  )

  // Le deuxième prompt doit contenir
  // des instructions supplémentaires.

  assert.ok(
    secondSystemMessage.content.length >
    firstSystemMessage.content.length
  )
})


// ------------------------------------------
// TEST 55
// ------------------------------------------

test('55 - Transmission du diagnostic au prompt correctif', async () => {

  for (const language of ['fr', 'en']) {

    const startIndex = requestHistory.length

    await assertSuccessfulRecovery(
      readyAnalysis({
        relevantDocumentIds: [99]
      }),

      readyAnalysis({
        reason: language === 'en'
          ? 'Relevant documents.'
          : 'Documents pertinents.'
      }),

      {},

      language
    )

    const firstRequest =
      requestHistory[startIndex]

    const secondRequest =
      requestHistory[startIndex + 1]

    const firstPrompt = firstRequest.messages.find(
      message => message.role === 'system'
    ).content

    const secondPrompt = secondRequest.messages.find(
      message => message.role === 'system'
    ).content

    // Le premier appel ne doit contenir
    // aucun diagnostic correctif.

    assert.doesNotMatch(
      firstPrompt,
      /TENTATIVE CORRECTIVE/
    )

    // Le deuxième appel doit contenir
    // les instructions de correction.

    assert.match(
      secondPrompt,
      /TENTATIVE CORRECTIVE/
    )

    // Vérification de l'erreur exacte.

    assert.match(
      secondPrompt,
      /Identifiant documentaire invalide : 99/
    )

    // Vérification de la langue.

    if (language === 'en') {

      assert.match(
        secondPrompt,
        /Write all natural-language values in English/
      )

    } else {

      assert.match(
        secondPrompt,
        /Rédige toutes les valeurs textuelles naturelles en français/
      )
    }

    // Le schéma doit rester identique.

    assert.deepEqual(
      secondRequest.format,
      firstRequest.format
    )
  }

  assert.equal(ollamaCalls, 4)
})