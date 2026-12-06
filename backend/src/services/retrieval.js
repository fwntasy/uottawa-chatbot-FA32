import { generateEmbedding } from './embeddings.js'

import { getCollection } from './vectorStore.js'

import {
  confirmDocumentCategories,
  evaluateDocumentCompatibility
} from './documentCompatibilityService.js'

import {
  normalizeRequestCategories
} from './clarificationService.js'

import {
  searchLexical,
  buildFTSQueries
} from './lexicalSearch.js'

// ==========================================
// CONFIGURATION
// ==========================================

const CONFIG = Object.freeze({
  DEFAULT_LIMIT: 6,

  VECTOR_MIN_RESULTS: 60,
  VECTOR_MULTIPLIER: 10,

  LEXICAL_MIN_RESULTS: 60,
  LEXICAL_MULTIPLIER: 10,
  LEXICAL_MAX_RESULTS: 200,

  RRF_K: 30,

  VECTOR_WEIGHT: 1.2,
  LEXICAL_WEIGHT: 1.0,

  FUSION_WEIGHT: 0.70,
  CONTENT_WEIGHT: 0.20,
  TITLE_WEIGHT: 0.05,
  PHRASE_WEIGHT: 0.05,

  MAX_PASSAGES_PER_PAGE: 2,

  DEBUG_TOP_RESULTS: 10
})

// ==========================================
// NORMALISATION
// ==========================================

function normalize(text = '') {
  return String(text)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
}

function tokenize(text = '') {
  return normalize(text)
    .match(/[\p{L}\p{N}]+/gu) || []
}

function normalizeForComparison(text = '') {
  return tokenize(text).join(' ')
}

// Conserver les chiffres, la ponctuation,
// les accents et la casse pour les doublons.
//
// Seules les différences d'espacement
// sont ignorées.

function normalizeContent(text = '') {
  return String(text)
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .trim()
}

// ==========================================
// NORMALISATION DES URL
// ==========================================

function canonicalUrl(value = '') {
  try {
    const url = new URL(value)

    url.hash = ''

    if (
      url.hostname === 'uottawa.ca' ||
      url.hostname === 'www2.uottawa.ca'
    ) {
      url.hostname = 'www.uottawa.ca'
    }

    for (const key of [...url.searchParams.keys()]) {
      const normalizedKey = key.toLowerCase()

      if (
        normalizedKey.startsWith('utm_') ||
        [
          '_gl',
          '_ga',
          'gclid',
          'fbclid'
        ].includes(normalizedKey)
      ) {
        url.searchParams.delete(key)
      }
    }

    url.searchParams.sort()

    url.pathname = url.pathname
      .replace(/\/+/g, '/')
      .replace(/\/+$/, '') || '/'

    return url.toString()

  } catch {
    return String(value).trim()
  }
}

// ==========================================
// VALIDATION
// ==========================================

function validateParameters(question, limit) {
  if (
    typeof question !== 'string' ||
    !question.trim()
  ) {
    throw new Error(
      'La question est invalide.'
    )
  }

  if (
    !Number.isInteger(limit) ||
    limit <= 0
  ) {
    throw new Error(
      'La limite documentaire est invalide.'
    )
  }
}

// ==========================================
// PRÉPARATION DES DOCUMENTS
// ==========================================

function prepareDocument(doc) {
  const metadata = doc.metadata || {}

  const title =
    metadata.source ||
    metadata.title ||
    ''

  const url = metadata.url || ''

  const content = doc.content

  return {
    ...doc,

    metadata,

    contentKey:
      normalizeContent(content),

    normalizedContent:
      normalizeForComparison(content),

    contentWords:
      new Set(tokenize(content)),

    titleWords:
      new Set(tokenize(title)),

    pageKey:
      canonicalUrl(url) || doc.id
  }
}

// ==========================================
// VALIDATION DES CANDIDATS
// ==========================================

function isValidCandidate(candidate) {
  return (
    candidate &&
    typeof candidate.id === 'string' &&
    candidate.id.trim() &&
    typeof candidate.content === 'string' &&
    candidate.content.trim()
  )
}

// ==========================================
// CORRESPONDANCE DES TERMES
// ==========================================

function matchesTerm(words, term) {
  if (words.has(term)) {
    return true
  }

  // Variantes simples du singulier
  // et du pluriel.

  if (term.length >= 4) {
    if (
      words.has(`${term}s`) ||
      words.has(`${term}x`)
    ) {
      return true
    }

    if (
      term.endsWith('s') ||
      term.endsWith('x')
    ) {
      return words.has(
        term.slice(0, -1)
      )
    }
  }

  return false
}

// ==========================================
// COUVERTURE DES TERMES
// ==========================================

function calculateCoverage(words, terms) {
  if (terms.length === 0) {
    return 0
  }

  let matched = 0

  for (const term of terms) {
    if (matchesTerm(words, term)) {
      matched++
    }
  }

  return matched / terms.length
}

// ==========================================
// COUVERTURE DES EXPRESSIONS
// ==========================================

function calculatePhraseCoverage(
  normalizedContent,
  phrases
) {
  if (phrases.length === 0) {
    return 0
  }

  const content =
    ` ${normalizedContent} `

  let matched = 0

  for (const phrase of phrases) {
    if (
      content.includes(` ${phrase} `)
    ) {
      matched++
    }
  }

  return matched / phrases.length
}

// ==========================================
// RECHERCHE VECTORIELLE
// ==========================================

async function executeVectorSearch(
  question,
  limit
) {
  const collection = await getCollection()

  const embeddingStartedAt =
    performance.now()

  const embedding =
    await generateEmbedding(question)

  const embeddingDuration =
    performance.now() - embeddingStartedAt

  const vectorStartedAt =
    performance.now()

  const requestedResults = Math.max(
    CONFIG.VECTOR_MIN_RESULTS,

    limit * CONFIG.VECTOR_MULTIPLIER
  )

  const result = await collection.query({
    queryEmbeddings: [
      embedding
    ],

    nResults: requestedResults,

    include: [
      'documents',
      'metadatas',
      'distances'
    ]
  })

  const vectorDuration =
    performance.now() - vectorStartedAt

  const ids = result.ids?.[0] || []

  const documents =
    result.documents?.[0] || []

  const metadatas =
    result.metadatas?.[0] || []

  const distances =
    result.distances?.[0] || []

  const candidates = []

  ids.forEach((id, index) => {
    const candidate = {
      id,

      content: documents[index],

      metadata: metadatas[index] || {},

      distance: distances[index] ?? null,

      vectorRank: index + 1,

      lexicalRank: null,

      lexicalFusionScore: null,

      bm25Score: null
    }

    if (isValidCandidate(candidate)) {
      candidates.push(candidate)
    }
  })

  return {
    candidates,

    embeddingDuration,

    vectorDuration
  }
}

// ==========================================
// RECHERCHE LEXICALE SQLITE
// ==========================================

function executeLexicalSearch(
  question,
  limit
) {
  const startedAt = performance.now()

  const requestedResults = Math.min(
    CONFIG.LEXICAL_MAX_RESULTS,

    Math.max(
      CONFIG.LEXICAL_MIN_RESULTS,

      limit * CONFIG.LEXICAL_MULTIPLIER
    )
  )

  const results = searchLexical(
    question,
    requestedResults
  )

  const candidates = results
    .filter(isValidCandidate)
    .map(doc => ({
      id: doc.id,

      documentId: doc.documentId,

      content: doc.content,

      metadata: doc.metadata || {},

      canonicalUrl: doc.canonicalUrl,

      distance: null,

      vectorRank: null,

      lexicalRank: doc.lexicalRank,

      lexicalFusionScore:
        doc.lexicalFusionScore,

      bm25Score: doc.bm25Score,

      matchedQueries:
        doc.matchedQueries || []
    }))

  return {
    candidates,

    duration:
      performance.now() - startedAt
  }
}

// ==========================================
// FUSION DES RANGS
// ==========================================

function mergeCandidateRanks(target, source) {
  // Conserver le meilleur rang vectoriel.

  if (
    source.vectorRank !== null &&
    (
      target.vectorRank === null ||
      source.vectorRank < target.vectorRank
    )
  ) {
    target.vectorRank = source.vectorRank

    target.distance = source.distance
  }

  // Conserver le meilleur rang lexical.

  if (
    source.lexicalRank !== null &&
    (
      target.lexicalRank === null ||
      source.lexicalRank < target.lexicalRank
    )
  ) {
    target.lexicalRank =
      source.lexicalRank

    target.lexicalFusionScore =
      source.lexicalFusionScore

    target.bm25Score =
      source.bm25Score

    target.matchedQueries =
      source.matchedQueries || []
  }

  return target
}

// ==========================================
// FUSION ET DÉDUPLICATION
// ==========================================

function mergeCandidates(
  vectorCandidates,
  lexicalCandidates
) {
  const candidates = new Map()

  const allCandidates = [
    ...vectorCandidates,
    ...lexicalCandidates
  ]

  for (const candidate of allCandidates) {
    if (!isValidCandidate(candidate)) {
      continue
    }

    // Un même passage peut être associé
    // à plusieurs identifiants ChromaDB
    // ou à plusieurs URL.
    //
    // Le contenu exact permet de retrouver
    // ces doublons sans modifier ChromaDB.

    const key = normalizeContent(
      candidate.content
    )

    if (!candidates.has(key)) {
      candidates.set(key, {
        ...candidate
      })

      continue
    }

    const existing = candidates.get(key)

    mergeCandidateRanks(
      existing,
      candidate
    )
  }

  return [...candidates.values()]
    .map(prepareDocument)
}

// ==========================================
// CALCUL DU SCORE RRF
// ==========================================

function calculateRRF(doc) {
  const vectorScore =
    doc.vectorRank !== null

      ? CONFIG.VECTOR_WEIGHT /
        (
          CONFIG.RRF_K +
          doc.vectorRank
        )

      : 0

  const lexicalScore =
    doc.lexicalRank !== null

      ? CONFIG.LEXICAL_WEIGHT /
        (
          CONFIG.RRF_K +
          doc.lexicalRank
        )

      : 0

  return vectorScore + lexicalScore
}

// ==========================================
// NORMALISATION DU SCORE RRF
// ==========================================

function normalizeRRF(
  score,
  vectorAvailable,
  lexicalAvailable
) {
  let maximumPossibleScore = 0

  if (vectorAvailable) {
    maximumPossibleScore +=
      CONFIG.VECTOR_WEIGHT /
      (CONFIG.RRF_K + 1)
  }

  if (lexicalAvailable) {
    maximumPossibleScore +=
      CONFIG.LEXICAL_WEIGHT /
      (CONFIG.RRF_K + 1)
  }

  if (maximumPossibleScore === 0) {
    return 0
  }

  return score / maximumPossibleScore
}

// ==========================================
// RECLASSEMENT ALGORITHMIQUE
// ==========================================

function rerankDocument(
  doc,
  terms,
  phrases,
  vectorAvailable,
  lexicalAvailable
) {
  const scoreRRF = calculateRRF(doc)

  const fusionScore = normalizeRRF(
    scoreRRF,

    vectorAvailable,

    lexicalAvailable
  )

  const contentCoverage =
    calculateCoverage(
      doc.contentWords,
      terms
    )

  const titleCoverage =
    calculateCoverage(
      doc.titleWords,
      terms
    )

  const phraseCoverage =
    calculatePhraseCoverage(
      doc.normalizedContent,
      phrases
    )

  // Renormaliser les pondérations
  // lorsque la question ne contient
  // aucun terme ou aucune expression
  // exploitable.

  const contentWeight =
    terms.length > 0
      ? CONFIG.CONTENT_WEIGHT
      : 0

  const titleWeight =
    terms.length > 0
      ? CONFIG.TITLE_WEIGHT
      : 0

  const phraseWeight =
    phrases.length > 0
      ? CONFIG.PHRASE_WEIGHT
      : 0

  const totalWeight =
    CONFIG.FUSION_WEIGHT +
    contentWeight +
    titleWeight +
    phraseWeight

  const finalScore = (
    fusionScore *
      CONFIG.FUSION_WEIGHT +

    contentCoverage *
      contentWeight +

    titleCoverage *
      titleWeight +

    phraseCoverage *
      phraseWeight
  ) / totalWeight

  return {
    ...doc,

    scoreRRF,

    rerankScore: finalScore,

    scoreDetails: {
      fusionScore,

      contentCoverage,

      titleCoverage,

      phraseCoverage
    }
  }
}

// ==========================================
// CLASSEMENT FINAL
// ==========================================

function rankDocuments(
  candidates,
  terms,
  phrases,
  vectorAvailable,
  lexicalAvailable
) {
  return candidates
    .map(doc =>
      rerankDocument(
        doc,

        terms,

        phrases,

        vectorAvailable,

        lexicalAvailable
      )
    )
    .sort((a, b) =>
      b.rerankScore - a.rerankScore ||

      b.scoreRRF - a.scoreRRF ||

      (
        a.vectorRank ??
        Number.POSITIVE_INFINITY
      ) -
      (
        b.vectorRank ??
        Number.POSITIVE_INFINITY
      ) ||

      a.id.localeCompare(b.id)
    )
}

// ==========================================
// SÉLECTION DOCUMENTAIRE
// ==========================================

function selectDocuments(ranked, limit) {
  const selected = []

  const selectedIds = new Set()

  const selectedContents = new Set()

  const pageCounts = new Map()

  function addDocument(doc, maxPerPage) {
    if (selected.length >= limit) {
      return false
    }

    if (selectedIds.has(doc.id)) {
      return false
    }

    if (
      selectedContents.has(doc.contentKey)
    ) {
      return false
    }

    const count =
      pageCounts.get(doc.pageKey) || 0

    if (count >= maxPerPage) {
      return false
    }

    selected.push(doc)

    selectedIds.add(doc.id)

    selectedContents.add(doc.contentKey)

    pageCounts.set(
      doc.pageKey,
      count + 1
    )

    return true
  }

  // ========================================
  // 1. Sélection par ordre de pertinence
  // ========================================

  for (const doc of ranked) {
    if (selected.length >= limit) {
      break
    }

    addDocument(
      doc,
      CONFIG.MAX_PASSAGES_PER_PAGE
    )
  }

  // ========================================
  // 2. Compléter si nécessaire
  // ========================================

  // Si trop peu de pages sont disponibles,
  // autoriser davantage de passages issus
  // d'une même page.

  if (selected.length < limit) {
    for (const doc of ranked) {
      if (selected.length >= limit) {
        break
      }

      addDocument(
        doc,
        Number.POSITIVE_INFINITY
      )
    }
  }

  // Restaurer l'ordre de pertinence
  // après la sélection complémentaire.

  const positions = new Map(
    ranked.map((doc, index) => [
      doc,
      index
    ])
  )

  return selected.sort(
    (a, b) =>
      positions.get(a) -
      positions.get(b)
  )
}

// ==========================================
// DIAGNOSTIC
// ==========================================

function printDiagnostics({
  question,
  limit,
  terms,
  phrases,
  vectorResult,
  lexicalResult,
  vectorError,
  lexicalError,
  candidateCount,
  uniqueCandidates,
  ranked,
  selectedDocuments,
  rankingDuration,
  selectionDuration,
  totalDuration
}) {
  const debugMode =
    process.env.DEBUG_RETRIEVAL

  if (
    debugMode !== '1' &&
    debugMode !== '2'
  ) {
    return
  }

  console.log(
    '\n=== DIAGNOSTIC RETRIEVAL HYBRIDE ==='
  )

  console.log('Question :', question)

  console.log('Limite :', limit)

  console.log('Termes :', terms)

  console.log('Expressions :', phrases)

  console.log(
    'Résultats vectoriels :',
    vectorResult?.candidates.length || 0
  )

  console.log(
    'Résultats lexicaux :',
    lexicalResult?.candidates.length || 0
  )

  console.log(
    'Candidats avant fusion :',
    candidateCount
  )

  console.log(
    'Candidats après fusion :',
    uniqueCandidates.length
  )

  console.log(
    'Doublons fusionnés :',
    candidateCount -
    uniqueCandidates.length
  )

  console.log(
    'Candidats présents dans les deux recherches :',

    uniqueCandidates.filter(doc =>
      doc.vectorRank !== null &&
      doc.lexicalRank !== null
    ).length
  )

  if (vectorError) {
    console.log(
      'Erreur vectorielle :',
      vectorError.message
    )
  }

  if (lexicalError) {
    console.log(
      'Erreur lexicale :',
      lexicalError.message
    )
  }

  // Mode détaillé.

  if (debugMode === '2') {
    console.log(
      '\n=== CLASSEMENT DES CANDIDATS ==='
    )

    ranked
      .slice(0, CONFIG.DEBUG_TOP_RESULTS)
      .forEach((doc, index) => {
        console.log(JSON.stringify({
          position: index + 1,

          id: doc.id,

          titre: doc.metadata.source,

          url: doc.metadata.url,

          vectorRank: doc.vectorRank,

          lexicalRank: doc.lexicalRank,

          distance: doc.distance,

          scoreRRF: doc.scoreRRF,

          rerankScore: doc.rerankScore,

          details: doc.scoreDetails,

          extrait: doc.content
            .replace(/\s+/gu, ' ')
            .slice(0, 350)
        }, null, 2))
      })
  }

  // Documents réellement transmis
  // au service de clarification post-RAG.

  console.log(
    '\n=== DOCUMENTS SÉLECTIONNÉS ==='
  )

  selectedDocuments.forEach(
    (doc, index) => {
      console.log(
        `\nDocument ${index + 1}`
      )

      console.log(
        'Titre :',
        doc.metadata.source
      )

      console.log(
        'URL :',
        doc.metadata.url
      )

      console.log(
        'Rang vectoriel :',
        doc.vectorRank
      )

      console.log(
        'Rang lexical :',
        doc.lexicalRank
      )

      console.log(
        'Score final :',
        doc.rerankScore.toFixed(6)
      )

      console.log(
        'Extrait :',

        debugMode === '2'

          ? doc.content

          : doc.content
              .replace(/\s+/gu, ' ')
              .slice(0, 350)
      )
    }
  )

  console.log(
    '\n=== PERFORMANCES RETRIEVAL ==='
  )

  console.log(
    'Génération embedding :',

    vectorResult
      ? `${vectorResult.embeddingDuration.toFixed(2)} ms`
      : 'Indisponible'
  )

  console.log(
    'Recherche vectorielle :',

    vectorResult
      ? `${vectorResult.vectorDuration.toFixed(2)} ms`
      : 'Indisponible'
  )

  console.log(
    'Recherche lexicale :',

    lexicalResult
      ? `${lexicalResult.duration.toFixed(2)} ms`
      : 'Indisponible'
  )

  console.log(
    'Fusion et classement :',
    `${rankingDuration.toFixed(2)} ms`
  )

  console.log(
    'Sélection documentaire :',
    `${selectionDuration.toFixed(2)} ms`
  )

  console.log(
    'Durée totale :',
    `${totalDuration.toFixed(2)} ms`
  )

  console.log(
    '=== FIN DU DIAGNOSTIC RETRIEVAL ===\n'
  )
}

// ==========================================
// RECHERCHE DOCUMENTAIRE HYBRIDE
// ==========================================

export async function searchDocuments(
  question,
  limit = CONFIG.DEFAULT_LIMIT,
  options = {}
) {
  const startedAt = performance.now()

  validateParameters(question, limit)

  const cleanQuestion = question.trim()

  // Utiliser la même extraction lexicale
  // que le service SQLite.
  //
  // Évite deux listes de mots d'arrêt
  // et deux méthodes contradictoires.

  const {
    terms,
    phrases
  } = buildFTSQueries(cleanQuestion)

  // ========================================
  // 1. RECHERCHES INDÉPENDANTES
  // ========================================

  const vectorPromise =
    executeVectorSearch(
      cleanQuestion,
      limit
    )

  const lexicalPromise =
    Promise.resolve().then(() =>
      executeLexicalSearch(
        cleanQuestion,
        limit
      )
    )

  const [
    vectorOutcome,
    lexicalOutcome
  ] = await Promise.allSettled([
    vectorPromise,
    lexicalPromise
  ])

  const vectorResult =
    vectorOutcome.status === 'fulfilled'
      ? vectorOutcome.value
      : null

  const lexicalResult =
    lexicalOutcome.status === 'fulfilled'
      ? lexicalOutcome.value
      : null

  const vectorError =
    vectorOutcome.status === 'rejected'
      ? vectorOutcome.reason
      : null

  const lexicalError =
    lexicalOutcome.status === 'rejected'
      ? lexicalOutcome.reason
      : null

  // ========================================
  // 2. GESTION DES ERREURS
  // ========================================

  if (vectorError) {
    console.warn(
      '[Retrieval] Recherche vectorielle indisponible :',

      vectorError.message ||
      String(vectorError)
    )
  }

  if (lexicalError) {
    console.warn(
      '[Retrieval] Recherche lexicale indisponible :',

      lexicalError.message ||
      String(lexicalError)
    )
  }

  // Si les deux recherches échouent,
  // il s'agit d'une erreur technique,
  // et non d'une absence d'information.

  if (!vectorResult && !lexicalResult) {
    throw new AggregateError(
      [
        vectorError,
        lexicalError
      ],

      'Les deux recherches documentaires ont échoué.'
    )
  }

  const vectorCandidates =
    vectorResult?.candidates || []

  const lexicalCandidates =
    lexicalResult?.candidates || []

  const candidateCount =
    vectorCandidates.length +
    lexicalCandidates.length

  // Si une recherche échoue et que
  // l'autre ne retourne aucun passage,
  // ne pas confondre panne et absence
  // d'information.

  if (
    candidateCount === 0 &&
    (vectorError || lexicalError)
  ) {
    throw new Error(
      'Recherche documentaire incomplète : aucun passage disponible.'
    )
  }

  // ========================================
  // 3. FUSION ET DÉDUPLICATION
  // ========================================

  const rankingStartedAt =
    performance.now()

  const uniqueCandidates =
    mergeCandidates(
      vectorCandidates,
      lexicalCandidates
    )

  // ========================================
  // 4. CLASSEMENT HYBRIDE
  // ========================================

  const ranked = rankDocuments(
    uniqueCandidates,

    terms,

    phrases,

    vectorCandidates.length > 0,

    lexicalCandidates.length > 0
  )

  const rankingDuration =
    performance.now() - rankingStartedAt

  // ========================================
  // 5. COMPATIBILITÉ DOCUMENTAIRE
  // ========================================

  const compatibilityStartedAt =
    performance.now()

  const requestCategories =
    normalizeRequestCategories(
      options.requestCategories || {}
    )

  const hasRequestCategories =
    Object.values(requestCategories)
      .some(values => values.length > 0)

  const compatibilityStats = {
    compatible: 0,
    incompatible: 0,
    unknown: 0
  }

  const excludedDocuments = []

  const compatibleCandidates = hasRequestCategories
    ? ranked.filter(doc => {

        const confirmation =
          confirmDocumentCategories(doc)

        const compatibility =
          evaluateDocumentCompatibility(
            requestCategories,
            confirmation.categories
          )

        compatibilityStats[compatibility.status]++

        if (compatibility.status === 'incompatible') {

          excludedDocuments.push({
            source: doc.metadata?.source,
            url: doc.metadata?.url,
            conflicts: compatibility.conflicts
          })

          return false
        }

        // Conserver les documents compatibles
        // ainsi que ceux dont la compatibilité
        // reste inconnue.

        return true
      })
    : ranked

  if (
    process.env.DEBUG_RETRIEVAL === '1' ||
    process.env.DEBUG_RETRIEVAL === '2'
  ) {

    console.log(
      '\n=== COMPATIBILITÉ DOCUMENTAIRE ==='
    )

    console.log(
      'Catégories demandées :',
      requestCategories
    )

    console.log(
      'Filtrage actif :',
      hasRequestCategories
    )

    console.log(
      'Candidats avant filtrage :',
      ranked.length
    )

    console.log(
      'Candidats après filtrage :',
      compatibleCandidates.length
    )

    console.log(
      'Résultats de compatibilité :',
      compatibilityStats
    )

    console.log(
      'Documents exclus :',
      excludedDocuments.length
    )

    if (process.env.DEBUG_RETRIEVAL === '2') {

      console.log(
        'Détails des exclusions :',
        JSON.stringify(excludedDocuments, null, 2)
      )
    }

    console.log(
      'Durée de vérification :',
      `${(
        performance.now() - compatibilityStartedAt
      ).toFixed(2)} ms`
    )
  }

  // ========================================
  // 6. SÉLECTION DOCUMENTAIRE
  // ========================================

  const selectionStartedAt =
    performance.now()

  const selectedDocuments =
    selectDocuments(
      compatibleCandidates,
      limit
    )

  const selectionDuration =
    performance.now() - selectionStartedAt

  // ========================================
  // 7. DIAGNOSTIC
  // ========================================

  printDiagnostics({
    question: cleanQuestion,

    limit,

    terms,

    phrases,

    vectorResult,

    lexicalResult,

    vectorError,

    lexicalError,

    candidateCount,

    uniqueCandidates,

    ranked,

    selectedDocuments,

    rankingDuration,

    selectionDuration,

    totalDuration:
      performance.now() - startedAt
  })

  // ========================================
  // 8. RETOUR DES DOCUMENTS
  // ========================================

  // Format inchangé pour server.js
  // et postRagClarificationService.js.

  return selectedDocuments.map(doc => ({
    content: doc.content,

    metadata: doc.metadata,

    distance: doc.distance
  }))
}