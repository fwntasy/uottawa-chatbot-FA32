import {
  getClarification,
  saveClarification,
  clearClarification
} from './conversationService.js'

import {
  analyzeClarification,
  analyzeClarificationFollowUp,
  updateClarificationState,
  buildClarificationQuestion,
  extractInitialClarificationFields,
  buildClarifiedSearchQuery,
  analyzeUnstructuredFollowUp,
  normalizeRequestCategories
} from './clarificationService.js'

const MAX_FAILED_ATTEMPTS = 2

// ==========================================
// FONCTIONS UTILITAIRES
// ==========================================

function isNonEmptyString(value) {

  return (
    typeof value === 'string' &&
    value.trim().length > 0
  )

}

/**
 * Déterminer si une clarification provient
 * de l'analyse documentaire après RAG.
 */

function isPostRagClarification(clarification) {

  return clarification.topic === 'postRag'

}

/**
 * Déterminer si une clarification est non structurée.
 */

function isGeneralClarification(clarification) {

  return (
    clarification.topic === 'general' ||
    isPostRagClarification(clarification)
  )

}

/**
 * Construire une question de clarification de secours.
 */

function getFallbackQuestion(language = 'fr') {

  return language === 'en'
    ? 'Could you clarify your answer?'
    : 'Pouvez-vous préciser votre réponse ?'

}

// ==========================================
// GESTION DES CATÉGORIES DOCUMENTAIRES
// ==========================================

/**
 * Fusionner les catégories précédemment connues
 * avec les nouvelles précisions.
 *
 * Une nouvelle catégorie remplace les anciennes
 * valeurs de la même dimension.
 *
 * Une dimension vide ne remplace pas une
 * information précédemment connue.
 */

export function mergeRequestCategories(
  previousCategories = {},
  newCategories = {}
) {

  const previous = normalizeRequestCategories(
    previousCategories
  )

  const incoming = normalizeRequestCategories(
    newCategories
  )

  const merged = {}

  for (const dimension of Object.keys(previous)) {

    merged[dimension] =
      incoming[dimension].length > 0
        ? [...incoming[dimension]]
        : [...previous[dimension]]

  }

  return merged

}

/**
 * Récupérer les catégories enregistrées
 * dans les précisions de la conversation.
 */

function getRequestCategories(knownFields = {}) {

  return normalizeRequestCategories(
    knownFields?.requestCategories
  )

}

/**
 * Séparer les précisions textuelles des
 * catégories documentaires.
 */

function getTextualKnownFields(knownFields = {}) {

  const {
    requestCategories,
    ...textualFields
  } = knownFields || {}

  return textualFields

}

/**
 * Enregistrer les catégories dans knownFields
 * afin de les conserver dans SQLite sans
 * modifier la structure de la base de données.
 */

function attachRequestCategories(
  knownFields = {},
  categories = {}
) {

  return {
    ...getTextualKnownFields(knownFields),

    requestCategories: normalizeRequestCategories(
      categories
    )
  }

}

/**
 * Normaliser un cycle d'études explicitement
 * enregistré sous forme textuelle.
 */

function normalizeStudyLevel(value) {

  if (!isNonEmptyString(value)) {
    return null
  }

  const normalized = value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const studyLevels = {

    undergraduate: [
      'premier cycle',
      '1er cycle',
      'undergraduate',
      'undergraduate studies',
      'undergraduate level',
      'baccalaureat',
      'bachelor',
      'bachelor s degree'
    ],

    graduate: [
      'etudes superieures',
      'cycles superieurs',
      'graduate',
      'graduate studies',
      'graduate level'
    ],

    masters: [
      'maitrise',
      'deuxieme cycle',
      '2e cycle',
      'master',
      'masters',
      'master s',
      'master s degree'
    ],

    doctorate: [
      'doctorat',
      'troisieme cycle',
      '3e cycle',
      'doctorate',
      'doctoral',
      'doctoral studies',
      'phd',
      'ph.d.'
    ]

  }

  for (const [category, values] of Object.entries(
    studyLevels
  )) {

    if (values.includes(normalized)) {
      return category
    }

  }

  return null

}

/**
 * Vérifier la cohérence entre le cycle
 * textuel et les catégories documentaires.
 *
 * En cas de conflit, ne pas appliquer
 * de catégorie restrictive sur le cycle.
 */

function reconcileStudyLevel(
  knownFields = {},
  categories = {}
) {

  const normalized = normalizeRequestCategories(
    categories
  )

  const textualStudyLevel = normalizeStudyLevel(
    knownFields.studyLevel
  )

  if (!textualStudyLevel) {
    return normalized
  }

  const categoryStudyLevels = normalized.studyLevel

  if (categoryStudyLevels.length === 0) {

    normalized.studyLevel = [
      textualStudyLevel
    ]

    return normalized

  }

  if (
    categoryStudyLevels.length === 1 &&
    categoryStudyLevels[0] === textualStudyLevel
  ) {

    return normalized

  }

  // Les catégories graduate, masters et doctorate
  // peuvent représenter des niveaux compatibles.

  if (
    textualStudyLevel === 'graduate' &&
    categoryStudyLevels.length === 1 &&
    ['masters', 'doctorate'].includes(
      categoryStudyLevels[0]
    )
  ) {

    return normalized

  }

  if (
    ['masters', 'doctorate'].includes(
      textualStudyLevel
    ) &&
    categoryStudyLevels.length === 1 &&
    categoryStudyLevels[0] === 'graduate'
  ) {

    normalized.studyLevel = [
      textualStudyLevel
    ]

    return normalized

  }

  // Conflit ou ambiguïté : aucune exclusion
  // documentaire ne doit être fondée sur ce cycle.

  normalized.studyLevel = []

  return normalized

}

// ==========================================
// CONSTRUCTION DE LA REQUÊTE FINALE
// ==========================================

/**
 * Construire la requête finale en conservant
 * le contexte et les précisions obtenues
 * avant et après RAG.
 */

function buildFinalSearchQuery(
  clarification,
  knownFields,
  language = 'fr'
) {

  const textualFields = getTextualKnownFields(
    knownFields
  )

  // ==========================================
  // CLARIFICATION APRÈS RAG
  // ==========================================

  if (isPostRagClarification(clarification)) {

    const previousSearchQuery =
      textualFields.previousSearchQuery ||
      clarification.originalQuestion

    const postRagAnswer =
      textualFields.postRagAnswer

    if (!isNonEmptyString(postRagAnswer)) {

      return previousSearchQuery

    }

    return buildClarifiedSearchQuery(
      previousSearchQuery,
      'general',
      {
        generalAnswer: postRagAnswer
      },
      language
    )

  }

  // ==========================================
  // CLARIFICATION GÉNÉRALE AVANT RAG
  // ==========================================

  if (clarification.topic === 'general') {

    const {
      previousSearchQuery,
      ...searchFields
    } = textualFields

    const baseQuery = isNonEmptyString(
      previousSearchQuery
    )
      ? previousSearchQuery
      : clarification.originalQuestion

    return buildClarifiedSearchQuery(
      baseQuery,
      'general',
      searchFields,
      language
    )

  }

  // ==========================================
  // CLARIFICATION STRUCTURÉE
  // ==========================================

  return buildClarifiedSearchQuery(
    clarification.originalQuestion,
    clarification.topic,
    textualFields,
    language
  )

}

/**
 * Construire un résultat de clarification terminée.
 */

function buildCompletedResult(
  conversationId,
  clarification,
  knownFields,
  language = 'fr'
) {

  const searchQuery = buildFinalSearchQuery(
    clarification,
    knownFields,
    language
  )

  const requestCategories = getRequestCategories(
    knownFields
  )

  const result = {

    status: 'completed',

    originalQuestion:
      clarification.originalQuestion,

    topic:
      clarification.topic,

    knownFields: getTextualKnownFields(
      knownFields
    ),

    requestCategories,

    searchQuery,

    allowPostRagClarification:
      !isPostRagClarification(clarification)

  }

  clearClarification(conversationId)

  return result

}

// ==========================================
// ANNULATION D'UNE CLARIFICATION
// ==========================================

/**
 * Terminer une clarification sans disposer
 * de toutes les informations nécessaires.
 */

function cancelClarification(
  conversationId,
  clarification,
  reason,
  language = 'fr'
) {

  const result = {

    status: 'cancelled',

    reason,

    originalQuestion:
      clarification.originalQuestion,

    requestCategories:
      normalizeRequestCategories(),

    allowPostRagClarification:
      reason === 'topicChanged'

  }

  // En cas de changement de sujet, les anciennes
  // précisions ne doivent pas être réutilisées.

  if (reason !== 'topicChanged') {

    result.topic =
      clarification.topic

    result.knownFields =
      getTextualKnownFields(
        clarification.knownFields
      )

    result.missingFields =
      clarification.missingFields

    result.failedAttempts =
      clarification.failedAttempts ?? 0

    result.searchQuery = buildFinalSearchQuery(
      clarification,
      clarification.knownFields,
      language
    )

    // Une demande explicite de réponse générale
    // ne doit pas entraîner de filtrage restrictif.

    if (reason !== 'general') {

      result.requestCategories =
        getRequestCategories(
          clarification.knownFields
        )

    }

  }

  clearClarification(conversationId)

  return result

}

// ==========================================
// PERSISTANCE D'UNE CLARIFICATION
// ==========================================

/**
 * Enregistrer une clarification encore incomplète.
 *
 * Cette fonction centralise :
 * - l'incrémentation du compteur ;
 * - sa réinitialisation en cas de progression ;
 * - la vérification de la limite ;
 * - la conservation des catégories ;
 * - l'enregistrement dans SQLite.
 */

function persistPending(
  conversationId,
  clarification,
  {
    knownFields = clarification.knownFields,
    missingFields = clarification.missingFields,
    question = clarification.clarificationQuestion,
    hasProgress = false,
    language = 'fr'
  } = {}
) {

  const failedAttempts = hasProgress
    ? 0
    : (clarification.failedAttempts ?? 0) + 1

  const updatedClarification = {

    ...clarification,

    knownFields,

    missingFields,

    failedAttempts

  }

  // Arrêter la clarification si la limite est atteinte.

  if (failedAttempts >= MAX_FAILED_ATTEMPTS) {

    return cancelClarification(
      conversationId,
      updatedClarification,
      'maxAttempts',
      language
    )

  }

  const nextQuestion =
    question ||
    buildClarificationQuestion(
      updatedClarification,
      language
    ) ||
    getFallbackQuestion(language)

  saveClarification(
    conversationId,
    clarification.topic,
    knownFields,
    missingFields,
    clarification.originalQuestion,
    nextQuestion,
    failedAttempts
  )

  return {

    status: 'pending',

    question: nextQuestion,

    missingFields,

    failedAttempts,

    requestCategories:
      getRequestCategories(knownFields),

    allowPostRagClarification:
      !isPostRagClarification(clarification)

  }

}

// ==========================================
// TRAITEMENT D'UNE RÉPONSE DE CLARIFICATION
// ==========================================

/**
 * Traiter la réponse de l'étudiant à une
 * clarification déjà en cours.
 */

export async function processClarificationFollowUp(
  conversationId,
  message,
  language = 'fr'
) {

  const clarification =
    getClarification(conversationId)

  // ==========================================
  // AUCUNE CLARIFICATION EN ATTENTE
  // ==========================================

  if (!clarification) {

    return {

      status: 'none',

      requestCategories:
        normalizeRequestCategories(),

      allowPostRagClarification: true

    }

  }

  // ==========================================
  // RÉPONSE VIDE
  // ==========================================

  if (!isNonEmptyString(message)) {

    return persistPending(
      conversationId,
      clarification,
      { language }
    )

  }

  // ==========================================
  // CLARIFICATION NON STRUCTURÉE
  // AVANT OU APRÈS RAG
  // ==========================================

  if (isGeneralClarification(clarification)) {

    // Un seul appel à Ministral.

    const analysis =
      await analyzeUnstructuredFollowUp(
        message,
        clarification,
        language
      )

    // ========================================
    // DEMANDE DE RÉPONSE GÉNÉRALE
    // ========================================

    if (analysis.decision === 'generalAnswer') {

      return cancelClarification(
        conversationId,
        clarification,
        'general',
        language
      )

    }

    // ========================================
    // CHANGEMENT DE SUJET
    // ========================================

    if (analysis.decision === 'topicChanged') {

      return cancelClarification(
        conversationId,
        clarification,
        'topicChanged',
        language
      )

    }

    // ========================================
    // RÉPONSE INSUFFISANTE
    // ========================================

    if (analysis.decision === 'insufficient') {

      return persistPending(
        conversationId,
        clarification,
        { language }
      )

    }

    // ========================================
    // RÉPONSE SUFFISANTE
    // ========================================

    if (analysis.decision === 'answered') {

      const answerField =
        isPostRagClarification(clarification)
          ? 'postRagAnswer'
          : 'generalAnswer'

      const textualFields = {

        ...getTextualKnownFields(
          clarification.knownFields
        ),

        [answerField]:
          analysis.interpretedAnswer

      }

      // Fusionner les anciennes catégories
      // avec les nouvelles précisions.

      const requestCategories =
        mergeRequestCategories(
          getRequestCategories(
            clarification.knownFields
          ),
          analysis.requestCategories
        )

      // Si le nouveau cycle contredit un ancien
      // champ textuel, retirer ce dernier afin
      // de ne pas réintroduire l'ancienne valeur.

      const incomingCategories =
        normalizeRequestCategories(
          analysis.requestCategories
        )

      if (
        incomingCategories.studyLevel.length > 0 &&
        isNonEmptyString(textualFields.studyLevel)
      ) {

        const previousStudyLevel =
          normalizeStudyLevel(
            textualFields.studyLevel
          )

        if (
          previousStudyLevel &&
          !incomingCategories.studyLevel.includes(
            previousStudyLevel
          )
        ) {

          delete textualFields.studyLevel

        }

      }

      const knownFields =
        attachRequestCategories(
          textualFields,
          requestCategories
        )

      return buildCompletedResult(
        conversationId,
        clarification,
        knownFields,
        language
      )

    }

    // Protection supplémentaire.

    throw new Error(
      'Décision de clarification non reconnue.'
    )

  }

  // ==========================================
  // CLARIFICATION STRUCTURÉE
  // ==========================================

  const analysis =
    await analyzeClarificationFollowUp(
      message,
      clarification,
      language
    )

  // L'étudiant demande une réponse générale.

  if (analysis.wantsGeneralAnswer) {

    return cancelClarification(
      conversationId,
      clarification,
      'general',
      language
    )

  }

  // L'étudiant change de sujet.

  if (analysis.topicChanged) {

    return cancelClarification(
      conversationId,
      clarification,
      'topicChanged',
      language
    )

  }

  // ==========================================
  // FUSION DES PRÉCISIONS TEXTUELLES
  // ==========================================

  const {
    requestCategories: ignoredCategories,
    ...extractedFields
  } = analysis.extractedFields || {}

  const state = updateClarificationState(
    {
      ...clarification,

      knownFields: getTextualKnownFields(
        clarification.knownFields
      )
    },
    {
      ...analysis,

      extractedFields
    }
  )

  // ==========================================
  // FUSION DES CATÉGORIES DOCUMENTAIRES
  // ==========================================

  const previousCategories =
    getRequestCategories(
      clarification.knownFields
    )

  const incomingCategories =
    normalizeRequestCategories(
      analysis.requestCategories
    )

  // Lorsqu'un nouveau cycle textuel est fourni,
  // il remplace le cycle précédemment enregistré.

  if (isNonEmptyString(extractedFields.studyLevel)) {

    previousCategories.studyLevel = []

  }

  const mergedCategories =
    mergeRequestCategories(
      previousCategories,
      incomingCategories
    )

  const requestCategories =
    reconcileStudyLevel(
      state.knownFields,
      mergedCategories
    )

  const updatedKnownFields =
    attachRequestCategories(
      state.knownFields,
      requestCategories
    )

  // ==========================================
  // CLARIFICATION ENCORE INCOMPLÈTE
  // ==========================================

  if (!state.completed) {

    const hasProgress =
      state.missingFields.length <
      clarification.missingFields.length

    const question = buildClarificationQuestion(
      {
        ...clarification,
        ...state,

        knownFields: updatedKnownFields
      },
      language
    )

    return persistPending(
      conversationId,
      clarification,
      {
        knownFields: updatedKnownFields,

        missingFields: state.missingFields,

        question,

        hasProgress,

        language
      }
    )

  }

  // ==========================================
  // CLARIFICATION TERMINÉE
  // ==========================================

  return buildCompletedResult(
    conversationId,
    clarification,
    updatedKnownFields,
    language
  )

}

// ==========================================
// CLARIFICATION AVANT RAG
// ==========================================

/**
 * Déterminer si une nouvelle question nécessite
 * une clarification avant la recherche RAG.
 */

export async function startClarification(
  conversationId,
  message,
  history = [],
  language = 'fr'
) {

  // Reconnaître les apostrophes droites
  // et typographiques.

  const isAdmissionRequirements =
    /conditions?\s+d['’]admission|critères?\s+d['’]admission|exigences?\s+d['’]admission|admission requirements/i
      .test(message)

  // ==========================================
  // CAS 1 : CONDITIONS D'ADMISSION
  // ==========================================

  if (isAdmissionRequirements) {

    const extractedFields =
      await extractInitialClarificationFields(
        message,
        language,
        history
      )

    const textualFields =
      getTextualKnownFields(
        extractedFields
      )

    const requestCategories =
      reconcileStudyLevel(
        textualFields,
        getRequestCategories(
          extractedFields
        )
      )

    const knownFields =
      attachRequestCategories(
        textualFields,
        requestCategories
      )

    const requiredFields = [
      'program',
      'studyLevel'
    ]

    const missingFields = requiredFields.filter(
      field =>
        !isNonEmptyString(knownFields[field])
    )

    // Aucune précision supplémentaire nécessaire.

    if (missingFields.length === 0) {

      return {

        status: 'ready',

        originalQuestion: message,

        topic: 'admission',

        knownFields: textualFields,

        requestCategories,

        searchQuery: buildClarifiedSearchQuery(
          message,
          'admission',
          textualFields,
          language
        ),

        allowPostRagClarification: true

      }

    }

    const clarification = {

      topic: 'admission',

      knownFields,

      missingFields,

      originalQuestion: message

    }

    const question =
      buildClarificationQuestion(
        clarification,
        language
      ) ||
      getFallbackQuestion(language)

    saveClarification(
      conversationId,
      clarification.topic,
      clarification.knownFields,
      clarification.missingFields,
      clarification.originalQuestion,
      question,
      0
    )

    return {

      status: 'pending',

      question,

      structured: true,

      missingFields,

      failedAttempts: 0,

      requestCategories,

      allowPostRagClarification: true

    }

  }

  // ==========================================
  // CAS 2 : AUTRES QUESTIONS
  // ==========================================

  const analysis = await analyzeClarification(
    message,
    history,
    language
  )

  const requestCategories =
    normalizeRequestCategories(
      analysis.requestCategories
    )

  // Aucune clarification nécessaire.

  if (!analysis.needsClarification) {

    return {

      status: 'ready',

      originalQuestion: message,

      topic: 'general',

      knownFields: {},

      requestCategories,

      searchQuery: analysis.searchQuery || message,

      allowPostRagClarification: true

    }

  }

  const question =
    analysis.clarificationQuestion

  // Protection supplémentaire.

  if (!isNonEmptyString(question)) {

    return {

      status: 'ready',

      originalQuestion: message,

      topic: 'general',

      knownFields: {},

      requestCategories,

      searchQuery: analysis.searchQuery || message,

      allowPostRagClarification: true

    }

  }

  const knownFields =
    attachRequestCategories(
      {
        previousSearchQuery:
          analysis.searchQuery || message
      },
      requestCategories
    )

  saveClarification(
    conversationId,
    'general',
    knownFields,
    ['generalAnswer'],
    message,
    question,
    0
  )

  return {

    status: 'pending',

    question,

    structured: false,

    failedAttempts: 0,

    requestCategories,

    allowPostRagClarification: true

  }

}

// ==========================================
// CLARIFICATION APRÈS RAG
// ==========================================

/**
 * Enregistrer une clarification issue de
 * l'analyse des documents récupérés.
 *
 * Cette fonction ne nécessite aucun appel
 * supplémentaire à Ministral.
 */

export function startPostRagClarification(
  conversationId,
  originalQuestion,
  searchQuery,
  postRagAnalysis,
  knownFields = {},
  options = {}
) {

  // ==========================================
  // VÉRIFICATION DES AUTORISATIONS
  // ==========================================

  if (options.allowPostRagClarification === false) {

    return {

      status: 'skipped',

      reason: 'clarificationNotAllowed',

      allowPostRagClarification: false

    }

  }

  // ==========================================
  // VALIDATION DES PARAMÈTRES
  // ==========================================

  if (!isNonEmptyString(originalQuestion)) {

    throw new Error(
      'Question originale après RAG invalide.'
    )

  }

  if (!isNonEmptyString(searchQuery)) {

    throw new Error(
      'Requête documentaire après RAG invalide.'
    )

  }

  if (
    !postRagAnalysis ||
    typeof postRagAnalysis !== 'object' ||
    Array.isArray(postRagAnalysis)
  ) {

    throw new Error(
      'Analyse après RAG invalide.'
    )

  }

  if (postRagAnalysis.decision !== 'clarification') {

    return {

      status: 'skipped',

      reason: 'clarificationNotRequired',

      allowPostRagClarification: false

    }

  }

  if (!isNonEmptyString(
    postRagAnalysis.clarificationQuestion
  )) {

    throw new Error(
      'Question de clarification après RAG invalide.'
    )

  }

  if (!isNonEmptyString(
    postRagAnalysis.missingInformation
  )) {

    throw new Error(
      'Information manquante après RAG invalide.'
    )

  }

  if (
    typeof knownFields !== 'object' ||
    knownFields === null ||
    Array.isArray(knownFields)
  ) {

    throw new Error(
      'Précisions précédentes invalides.'
    )

  }

  // ==========================================
  // PROTECTION CONTRE L'ÉCRASEMENT
  // ==========================================

  const existingClarification =
    getClarification(conversationId)

  if (existingClarification) {

    return {

      status: 'skipped',

      reason: 'clarificationAlreadyPending',

      allowPostRagClarification: false

    }

  }

  // ==========================================
  // CONSERVATION DES CATÉGORIES
  // ==========================================

  // Les catégories proviennent uniquement
  // des précisions précédemment obtenues.
  //
  // Les catégories présentes dans les documents
  // ne constituent pas des informations
  // confirmées sur la situation de l'étudiant.

  const requestCategories =
    options.requestCategories !== undefined
      ? normalizeRequestCategories(
          options.requestCategories
        )
      : getRequestCategories(
          knownFields
        )

  // ==========================================
  // CONSERVATION DES PRÉCISIONS
  // ==========================================

  const updatedKnownFields =
    attachRequestCategories(
      {
        ...getTextualKnownFields(
          knownFields
        ),

        previousSearchQuery:
          searchQuery.trim(),

        postRagMissingInformation:
          postRagAnalysis.missingInformation.trim()
      },
      requestCategories
    )

  // Empêcher la réutilisation accidentelle
  // d'une ancienne réponse après RAG.

  delete updatedKnownFields.postRagAnswer

  const question =
    postRagAnalysis.clarificationQuestion.trim()

  const missingFields = [
    'postRagAnswer'
  ]

  // ==========================================
  // ENREGISTREMENT DANS SQLITE
  // ==========================================

  saveClarification(
    conversationId,
    'postRag',
    updatedKnownFields,
    missingFields,
    originalQuestion.trim(),
    question,
    0
  )

  return {

    status: 'pending',

    topic: 'postRag',

    question,

    structured: false,

    missingFields,

    failedAttempts: 0,

    requestCategories,

    allowPostRagClarification: false

  }

}