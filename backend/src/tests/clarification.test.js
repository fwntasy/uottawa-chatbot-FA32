
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'

import db from '../database/database.js'

import {
  createConversation,
  deleteConversation,
  saveClarification,
  getClarification,
  clearClarification
} from '../services/conversationService.js'

import {
  analyzeClarification,
  updateClarificationState,
  buildClarificationQuestion,
  buildClarifiedSearchQuery,
  extractInitialClarificationFields,
  interpretGeneralClarificationAnswer
} from '../services/clarificationService.js'

import {
  startClarification,
  processClarificationFollowUp
} from '../services/clarificationFlowService.js'


// ==========================================
// CONFIGURATION
// ==========================================

const TEST_OLLAMA = process.env.TEST_OLLAMA === '1'

const ollamaOptions = {
  skip: !TEST_OLLAMA,
  timeout: 180000
}

const conversations = new Set()

const originalFetch = globalThis.fetch


function newConversation() {
  const id = createConversation()
  conversations.add(id)
  return id
}


function createGeneralClarification(
  conversationId,
  knownFields = {},
  language = 'fr'
) {
  saveClarification(
    conversationId,
    'general',
    knownFields,
    ['generalAnswer'],

    language === 'en'
      ? 'How much is tuition?'
      : 'Combien coûtent les études ?',

    language === 'en'
      ? 'Are you an international student?'
      : 'Êtes-vous un étudiant international ?',

    0
  )
}


function createAdmissionClarification(
  conversationId,
  knownFields = {},
  language = 'fr'
) {
  const missingFields = [
    'program',
    'studyLevel'
  ].filter(field => !knownFields[field])

  const clarification = {
    topic: 'admission',
    knownFields,
    missingFields
  }

  saveClarification(
    conversationId,
    clarification.topic,
    knownFields,
    missingFields,

    language === 'en'
      ? 'What are the admission requirements?'
      : "Quelles sont les conditions d'admission ?",

    buildClarificationQuestion(
      clarification,
      language
    ),

    0
  )
}


// Nettoyer uniquement les conversations
// créées par les tests.

afterEach(() => {
  globalThis.fetch = originalFetch

  for (const id of conversations) {
    deleteConversation(id)
  }

  conversations.clear()
})


// ==========================================
// PARTIE 1 : BASE DE DONNÉES
// ==========================================

test('01 - Structure SQLite et migrations', () => {

  const columns = db
    .prepare(
      'PRAGMA table_info(conversation_clarifications)'
    )
    .all()

  const names = columns.map(column => column.name)

  const required = [
    'conversation_id',
    'topic',
    'known_fields',
    'missing_fields',
    'original_question',
    'clarification_question',
    'failed_attempts',
    'updated_at'
  ]

  for (const name of required) {
    assert.ok(
      names.includes(name),
      `Colonne manquante : ${name}`
    )
  }

  const attempts = columns.find(
    column => column.name === 'failed_attempts'
  )

  assert.equal(attempts.type, 'INTEGER')
  assert.equal(attempts.notnull, 1)
  assert.equal(Number(attempts.dflt_value), 0)

  assert.equal(
    db.pragma('foreign_keys', { simple: true }),
    1
  )
})


test('02 - Enregistrement et récupération', () => {

  const id = newConversation()

  createGeneralClarification(id, {
    studyLevel: 'premier cycle'
  })

  const clarification = getClarification(id)

  assert.ok(clarification)

  assert.equal(
    clarification.topic,
    'general'
  )

  assert.deepEqual(
    clarification.knownFields,
    { studyLevel: 'premier cycle' }
  )

  assert.deepEqual(
    clarification.missingFields,
    ['generalAnswer']
  )

  assert.equal(
    clarification.clarificationQuestion,
    'Êtes-vous un étudiant international ?'
  )

  assert.equal(
    clarification.failedAttempts,
    0
  )
})


test('03 - Mise à jour du compteur SQLite', () => {

  const id = newConversation()

  createGeneralClarification(id)

  const state = getClarification(id)

  saveClarification(
    id,
    state.topic,
    state.knownFields,
    state.missingFields,
    state.originalQuestion,
    state.clarificationQuestion,
    1
  )

  const updated = getClarification(id)

  assert.equal(updated.failedAttempts, 1)

  assert.equal(
    updated.clarificationQuestion,
    state.clarificationQuestion
  )
})


test('04 - Isolation des conversations', () => {

  const first = newConversation()
  const second = newConversation()

  createGeneralClarification(first)

  createAdmissionClarification(second, {
    program: 'génie logiciel'
  })

  clearClarification(first)

  assert.equal(
    getClarification(first),
    null
  )

  assert.equal(
    getClarification(second).topic,
    'admission'
  )
})


test('05 - Suppression en cascade', () => {

  const id = newConversation()

  createGeneralClarification(id)

  assert.ok(getClarification(id))

  deleteConversation(id)

  assert.equal(
    getClarification(id),
    null
  )
})


// ==========================================
// PARTIE 2 : FONCTIONS JAVASCRIPT
// ==========================================

test('06 - Fusion des précisions partielles', () => {

  const result = updateClarificationState(
    {
      knownFields: {},
      missingFields: [
        'program',
        'studyLevel'
      ]
    },
    {
      topicChanged: false,
      wantsGeneralAnswer: false,
      extractedFields: {
        program: 'génie logiciel'
      }
    }
  )

  assert.equal(result.completed, false)
  assert.equal(result.cancelled, false)

  assert.deepEqual(
    result.knownFields,
    { program: 'génie logiciel' }
  )

  assert.deepEqual(
    result.missingFields,
    ['studyLevel']
  )
})


test('07 - Fusion complète des précisions', () => {

  const result = updateClarificationState(
    {
      knownFields: {
        program: 'génie logiciel'
      },
      missingFields: ['studyLevel']
    },
    {
      topicChanged: false,
      wantsGeneralAnswer: false,
      extractedFields: {
        studyLevel: 'premier cycle'
      }
    }
  )

  assert.equal(result.completed, true)
  assert.equal(result.cancelled, false)

  assert.deepEqual(
    result.knownFields,
    {
      program: 'génie logiciel',
      studyLevel: 'premier cycle'
    }
  )

  assert.deepEqual(result.missingFields, [])
})


test('08 - Annulation lors d’un changement de sujet', () => {

  const result = updateClarificationState(
    {
      knownFields: {
        program: 'génie logiciel'
      },
      missingFields: ['studyLevel']
    },
    {
      topicChanged: true,
      wantsGeneralAnswer: false,
      extractedFields: {}
    }
  )

  assert.equal(result.cancelled, true)
  assert.equal(result.completed, false)

  assert.deepEqual(
    result.knownFields,
    { program: 'génie logiciel' }
  )
})


test('09 - Questions structurées en français', () => {

  const question = buildClarificationQuestion({
    topic: 'admission',
    knownFields: {
      program: 'génie logiciel'
    },
    missingFields: ['studyLevel']
  }, 'fr')

  assert.match(question, /premier cycle/i)
  assert.match(question, /études supérieures/i)
  assert.match(question, /génie logiciel/i)
})


test('10 - Questions structurées en anglais', () => {

  const question = buildClarificationQuestion({
    topic: 'admission',
    knownFields: {
      program: 'software engineering'
    },
    missingFields: ['studyLevel']
  }, 'en')

  assert.match(question, /undergraduate/i)
  assert.match(question, /graduate/i)
  assert.match(question, /software engineering/i)
})


test('11 - Conservation de la question initiale', () => {

  const originalQuestion =
    "Quelles sont les conditions d'admission pour les étudiants internationaux ?"

  const result = buildClarifiedSearchQuery(
    originalQuestion,
    'admission',
    {
      program: 'génie logiciel',
      studyLevel: 'premier cycle'
    },
    'fr'
  )

  assert.ok(
    result.startsWith(originalQuestion)
  )

  assert.match(result, /étudiants internationaux/i)
  assert.match(result, /Programme: génie logiciel/i)
  assert.match(result, /Cycle d'études: premier cycle/i)
})


test('12 - Construction RAG en anglais', () => {

  const originalQuestion =
    'What are the admission requirements for international students?'

  const result = buildClarifiedSearchQuery(
    originalQuestion,
    'admission',
    {
      program: 'software engineering',
      studyLevel: 'undergraduate'
    },
    'en'
  )

  assert.ok(
    result.startsWith(originalQuestion)
  )

  assert.match(result, /Program: software engineering/i)
  assert.match(result, /Level of study: undergraduate/i)
})


test('13 - Requête sans précision supplémentaire', () => {

  const question = 'Où se trouve le pavillon SITE ?'

  assert.equal(
    buildClarifiedSearchQuery(
      question,
      'general',
      {},
      'fr'
    ),
    question
  )
})


// ==========================================
// PARTIE 3 : PRÉVENTION DES BOUCLES
// Sans appel à Ollama
// ==========================================

test('14 - Aucune clarification en attente', async () => {

  const id = newConversation()

  const result = await processClarificationFollowUp(
    id,
    'Bonjour'
  )

  assert.equal(result.status, 'none')
})


test('15 - Première réponse vide générale', async () => {

  const id = newConversation()

  createGeneralClarification(id, {
    studyLevel: 'premier cycle'
  })

  const result = await processClarificationFollowUp(
    id,
    ''
  )

  assert.equal(result.status, 'pending')
  assert.equal(result.failedAttempts, 1)

  assert.equal(
    result.question,
    'Êtes-vous un étudiant international ?'
  )

  const state = getClarification(id)

  assert.equal(state.failedAttempts, 1)

  assert.deepEqual(
    state.knownFields,
    { studyLevel: 'premier cycle' }
  )
})


test('16 - Deux réponses vides générales', async () => {

  const id = newConversation()

  createGeneralClarification(id, {
    studyLevel: 'premier cycle'
  })

  await processClarificationFollowUp(id, '')

  const result = await processClarificationFollowUp(
    id,
    '   '
  )

  assert.equal(result.status, 'cancelled')
  assert.equal(result.reason, 'maxAttempts')
  assert.equal(result.failedAttempts, 2)

  assert.deepEqual(
    result.knownFields,
    { studyLevel: 'premier cycle' }
  )

  assert.match(
    result.searchQuery,
    /premier cycle/i
  )

  assert.equal(getClarification(id), null)
})


test('17 - Première réponse vide structurée', async () => {

  const id = newConversation()

  createAdmissionClarification(id, {
    program: 'génie logiciel'
  })

  const result = await processClarificationFollowUp(
    id,
    ''
  )

  assert.equal(result.status, 'pending')
  assert.equal(result.failedAttempts, 1)

  assert.match(result.question, /génie logiciel/i)

  assert.deepEqual(
    getClarification(id).missingFields,
    ['studyLevel']
  )
})


test('18 - Deux réponses vides structurées', async () => {

  const id = newConversation()

  createAdmissionClarification(id, {
    program: 'génie logiciel'
  })

  await processClarificationFollowUp(id, '')

  const result = await processClarificationFollowUp(
    id,
    '   '
  )

  assert.equal(result.status, 'cancelled')
  assert.equal(result.reason, 'maxAttempts')
  assert.equal(result.failedAttempts, 2)

  assert.deepEqual(
    result.knownFields,
    { program: 'génie logiciel' }
  )

  assert.deepEqual(
    result.missingFields,
    ['studyLevel']
  )

  assert.match(result.searchQuery, /génie logiciel/i)

  assert.equal(getClarification(id), null)
})


test('19 - Nouvelle clarification, nouveau compteur', async () => {

  const id = newConversation()

  createGeneralClarification(id)

  await processClarificationFollowUp(id, '')
  await processClarificationFollowUp(id, '')

  assert.equal(getClarification(id), null)

  createGeneralClarification(id)

  assert.equal(
    getClarification(id).failedAttempts,
    0
  )
})


// ==========================================
// PARTIE 4 : GESTION DES ERREURS
// Simulation des réponses d'Ollama
// ==========================================

test('20 - Réponse HTTP invalide', async () => {

  globalThis.fetch = async () => ({
    ok: false,
    status: 500
  })

  await assert.rejects(
    () => analyzeClarification('Bonjour'),
    /Erreur Ollama : 500/
  )
})


test('21 - Réponse JSON invalide', async () => {

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      message: {
        content: 'JSON invalide'
      }
    })
  })

  await assert.rejects(
    () => analyzeClarification('Bonjour'),
    /JSON invalide/i
  )
})


test('22 - Extraction avec champ manquant', async () => {

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      message: {
        content: JSON.stringify({
          program: 'génie logiciel'
        })
      }
    })
  })

  await assert.rejects(
    () => extractInitialClarificationFields(
      "Quelles sont les conditions d'admission ?"
    ),
    /Champ d'extraction manquant/
  )
})


test('23 - Erreur Ollama sans perte de clarification', async () => {

  const id = newConversation()

  createGeneralClarification(id)

  const before = getClarification(id)

  globalThis.fetch = async () => {
    throw new Error('Ollama indisponible')
  }

  await assert.rejects(
    () => processClarificationFollowUp(id, 'Oui.'),
    /Ollama indisponible/
  )

  const after = getClarification(id)

  assert.deepEqual(after, before)
})


test('24 - Interprétation mal structurée', async () => {

  const id = newConversation()

  createGeneralClarification(id)

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      message: {
        content: JSON.stringify({
          sufficient: true,
          interpretedAnswer: null
        })
      }
    })
  })

  await assert.rejects(
    () => interpretGeneralClarificationAnswer(
      'Oui.',
      getClarification(id)
    ),
    /Précision interprétée invalide/
  )
})


// ==========================================
// PARTIE 5 : TESTS AVEC MINISTRAL
// ==========================================

test('25 - Question simple sans clarification',
  ollamaOptions,
  async () => {

    const id = newConversation()

    const result = await startClarification(
      id,
      'Où se trouve le pavillon SITE ?'
    )

    assert.equal(result.status, 'ready')
    assert.ok(result.searchQuery)
    assert.equal(getClarification(id), null)
  }
)


test('26 - Admission sans précision',
  ollamaOptions,
  async () => {

    const id = newConversation()

    const result = await startClarification(
      id,
      "Quelles sont les conditions d'admission ?"
    )

    assert.equal(result.status, 'pending')
    assert.equal(result.structured, true)

    assert.deepEqual(
      result.missingFields,
      ['program', 'studyLevel']
    )

    assert.equal(
      getClarification(id).failedAttempts,
      0
    )
  }
)


test('27 - Admission avec apostrophe typographique',
  ollamaOptions,
  async () => {

    const id = newConversation()

    const result = await startClarification(
      id,
      'Quelles sont les conditions d’admission ?'
    )

    assert.equal(result.status, 'pending')
    assert.equal(result.structured, true)
  }
)


test('28 - Admission déjà complète',
  ollamaOptions,
  async () => {

    const id = newConversation()

    const result = await startClarification(
      id,
      "Quelles sont les conditions d'admission en génie logiciel au premier cycle ?"
    )

    assert.equal(result.status, 'ready')
    assert.equal(getClarification(id), null)
  }
)


test('29 - Clarification structurée progressive',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createAdmissionClarification(id)

    const first = await processClarificationFollowUp(
      id,
      'En génie logiciel.'
    )

    assert.equal(first.status, 'pending')

    assert.deepEqual(
      first.missingFields,
      ['studyLevel']
    )

    const second = await processClarificationFollowUp(
      id,
      'Au premier cycle.'
    )

    assert.equal(second.status, 'completed')

    assert.match(
      second.searchQuery,
      /génie logiciel/i
    )

    assert.match(
      second.searchQuery,
      /premier cycle/i
    )

    assert.equal(getClarification(id), null)
  }
)


test('30 - Réinitialisation après progression',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createAdmissionClarification(id)

    const first = await processClarificationFollowUp(
      id,
      'Je ne sais pas.'
    )

    assert.equal(first.status, 'pending')
    assert.equal(first.failedAttempts, 1)

    const second = await processClarificationFollowUp(
      id,
      'En génie logiciel.'
    )

    assert.equal(second.status, 'pending')
    assert.equal(second.failedAttempts, 0)

    assert.deepEqual(
      second.missingFields,
      ['studyLevel']
    )

    assert.equal(
      getClarification(id).failedAttempts,
      0
    )
  }
)


test('31 - Interprétation de Oui',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createGeneralClarification(id)

    const result = await processClarificationFollowUp(
      id,
      'Oui.'
    )

    assert.equal(result.status, 'completed')

    assert.match(
      result.knownFields.generalAnswer,
      /international/i
    )

    assert.doesNotMatch(
      result.knownFields.generalAnswer,
      /non international/i
    )

    assert.equal(getClarification(id), null)
  }
)


test('32 - Interprétation de Non',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createGeneralClarification(id)

    const result = await processClarificationFollowUp(
      id,
      'Non.'
    )

    assert.equal(result.status, 'completed')

    assert.match(
      result.knownFields.generalAnswer,
      /non[- ]international|pas.*international/i
    )

    assert.equal(getClarification(id), null)
  }
)


test('33 - Deux réponses insuffisantes générales',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createGeneralClarification(id, {
      studyLevel: 'premier cycle'
    })

    const first = await processClarificationFollowUp(
      id,
      'Je ne sais pas.'
    )

    assert.equal(first.status, 'pending')
    assert.equal(first.failedAttempts, 1)

    const second = await processClarificationFollowUp(
      id,
      'Peut-être.'
    )

    assert.equal(second.status, 'cancelled')
    assert.equal(second.reason, 'maxAttempts')
    assert.equal(second.failedAttempts, 2)

    assert.match(second.searchQuery, /premier cycle/i)

    assert.equal(getClarification(id), null)
  }
)


test('34 - Deux réponses insuffisantes structurées',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createAdmissionClarification(id, {
      program: 'génie logiciel'
    })

    const first = await processClarificationFollowUp(
      id,
      'Je ne sais pas.'
    )

    assert.equal(first.status, 'pending')
    assert.equal(first.failedAttempts, 1)

    const second = await processClarificationFollowUp(
      id,
      'Peut-être.'
    )

    assert.equal(second.status, 'cancelled')
    assert.equal(second.reason, 'maxAttempts')
    assert.equal(second.failedAttempts, 2)

    assert.match(second.searchQuery, /génie logiciel/i)

    assert.equal(getClarification(id), null)
  }
)


test('35 - Demande générale avec conservation des précisions',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createGeneralClarification(id, {
      studyLevel: 'premier cycle'
    })

    const result = await processClarificationFollowUp(
      id,
      'Donne-moi plutôt une réponse générale.'
    )

    assert.equal(result.status, 'cancelled')
    assert.equal(result.reason, 'general')

    assert.deepEqual(
      result.knownFields,
      { studyLevel: 'premier cycle' }
    )

    assert.match(result.searchQuery, /premier cycle/i)

    assert.equal(getClarification(id), null)
  }
)


test('36 - Demande générale structurée',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createAdmissionClarification(id, {
      program: 'génie logiciel'
    })

    const result = await processClarificationFollowUp(
      id,
      'Donne-moi plutôt une réponse générale.'
    )

    assert.equal(result.status, 'cancelled')
    assert.equal(result.reason, 'general')

    assert.match(result.searchQuery, /génie logiciel/i)

    assert.equal(getClarification(id), null)
  }
)


test('37 - Changement de sujet',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createGeneralClarification(id)

    const result = await processClarificationFollowUp(
      id,
      'Où se trouve la bibliothèque ?'
    )

    assert.equal(result.status, 'cancelled')
    assert.equal(result.reason, 'topicChanged')

    assert.equal(result.searchQuery, undefined)
    assert.equal(getClarification(id), null)
  }
)


test('38 - Réponse valide après un échec',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createGeneralClarification(id)

    const first = await processClarificationFollowUp(
      id,
      'Je ne sais pas.'
    )

    assert.equal(first.status, 'pending')
    assert.equal(first.failedAttempts, 1)

    const second = await processClarificationFollowUp(
      id,
      'Oui.'
    )

    assert.equal(second.status, 'completed')

    assert.match(
      second.knownFields.generalAnswer,
      /international/i
    )

    assert.equal(getClarification(id), null)
  }
)


test('39 - Admission complète en anglais',
  ollamaOptions,
  async () => {

    const id = newConversation()

    const result = await startClarification(
      id,
      'What are the admission requirements for undergraduate software engineering?',
      [],
      'en'
    )

    assert.equal(result.status, 'ready')
    assert.equal(getClarification(id), null)
  }
)


test('40 - Clarification structurée en anglais',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createAdmissionClarification(id, {}, 'en')

    const first = await processClarificationFollowUp(
      id,
      'Software engineering.',
      'en'
    )

    assert.equal(first.status, 'pending')

    assert.match(first.question, /undergraduate/i)

    const second = await processClarificationFollowUp(
      id,
      'Undergraduate.',
      'en'
    )

    assert.equal(second.status, 'completed')

    assert.match(second.searchQuery, /Program:/)
    assert.match(second.searchQuery, /Level of study:/)

    assert.match(
      second.searchQuery,
      /software engineering/i
    )

    assert.match(
      second.searchQuery,
      /undergraduate/i
    )

    assert.equal(getClarification(id), null)
  }
)


test('41 - Clarification générale en anglais',
  ollamaOptions,
  async () => {

    const id = newConversation()

    createGeneralClarification(id, {}, 'en')

    const result = await processClarificationFollowUp(
      id,
      'Yes.',
      'en'
    )

    assert.equal(result.status, 'completed')

    assert.match(
      result.searchQuery,
      /Student clarification:/
    )

    assert.match(
      result.knownFields.generalAnswer,
      /international student/i
    )

    assert.equal(getClarification(id), null)
  }
)


test('42 - Déclenchement automatique général',
  ollamaOptions,
  async () => {

    const id = newConversation()

    const result = await startClarification(
      id,
      'Combien coûtent les études à uOttawa ?'
    )

    assert.equal(result.status, 'pending')
    assert.equal(result.structured, false)

    const state = getClarification(id)

    assert.equal(state.topic, 'general')

    assert.equal(
      state.clarificationQuestion,
      result.question
    )

    assert.equal(state.failedAttempts, 0)
  }
)
