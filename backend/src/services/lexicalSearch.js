import Database from 'better-sqlite3'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import path from 'node:path'

// ==========================================
// CONFIGURATION
// ==========================================

const CONFIG = Object.freeze({
  DEFAULT_LIMIT: 30,
  MAX_LIMIT: 200,
  MAX_QUERY_TERMS: 32,

  MAX_PHRASES: 8,
  MAX_PHRASE_LENGTH: 3,
  MAX_QUERIES: 24,

  MIN_RESULTS_PER_QUERY: 20,
  MAX_RESULTS_PER_QUERY: 80,

  RRF_K: 30,

  TITLE_WEIGHT: 3,
  URL_WEIGHT: 1,
  CONTENT_WEIGHT: 1,

  FUSION_WEIGHT: 0.40,
  COVERAGE_WEIGHT: 0.35,
  TITLE_COVERAGE_WEIGHT: 0.15,
  PHRASE_COVERAGE_WEIGHT: 0.10,

  DEBUG_TOP_RESULTS: 5
})

const STRATEGY_WEIGHTS = Object.freeze({
  broad: 0.35,
  exact_phrase: 1.0,
  title: 1.1,
  title_and_term: 1.5,
  phrase_and_phrase: 1.6,
  phrase_and_term: 1.4,
  term_and_term: 1.0,
  all_terms: 1.6
})

const currentDirectory = path.dirname(
  fileURLToPath(import.meta.url)
)

const indexPath = path.resolve(
  currentDirectory,
  '../database/search-index.db'
)

let db = null
let searchStatement = null
let aliasStatement = null

// ==========================================
// MOTS VIDES FRANÇAIS ET ANGLAIS
// ==========================================

const STOP_WORDS = new Set([

  // Français

  'a', 'au', 'aux', 'avec', 'ce', 'ces',
  'cet', 'cette', 'chez', 'dans', 'de',
  'des', 'du', 'elle', 'elles', 'en',
  'est', 'et', 'etre', 'il', 'ils',
  'je', 'la', 'le', 'les', 'leur',
  'leurs', 'lui', 'mais', 'me', 'mes',
  'ma', 'moi', 'mon', 'ne', 'nos',
  'notre', 'nous', 'on', 'ou', 'par',
  'pas', 'pour', 'que', 'quel', 'quelle',
  'quels', 'quelles', 'qui', 'quoi',
  'sa', 'se', 'ses', 'son', 'sont',
  'sur', 'ta', 'te', 'tes', 'toi',
  'ton', 'tu', 'un', 'une', 'vos',
  'votre', 'vous',

  'comment', 'combien', 'peux',
  'peut', 'pouvez', 'pourriez',
  'voudrais', 'souhaite', 'veux',
  'savoir', 'connaitre', 'donner',
  'simplement', 'ayant', 'effectue',
  'puis', 'puisse', 'serait',
  'suis', 'sommes', 'etes',
  'ai', 'as', 'avons', 'avez',
  'ont', 'avait', 'avoir',
  'cela', 'ca', 'ceci',

  // English

  'a', 'an', 'and', 'are', 'as',
  'at', 'be', 'been', 'but', 'by',
  'can', 'could', 'did', 'do',
  'does', 'for', 'from', 'had',
  'has', 'have', 'he', 'her', 'his',
  'how', 'i', 'if', 'in', 'is',
  'it', 'its', 'me', 'my', 'of',
  'on', 'or', 'our', 'please',
  'she', 'should', 'so', 'that',
  'the', 'their', 'them', 'there',
  'these', 'they', 'this', 'those',
  'to', 'us', 'was', 'we', 'were',
  'what', 'when', 'where', 'which',
  'who', 'will', 'with', 'would',
  'you', 'your', 'am', 'being',
  'may', 'might', 'shall',
  'ours', 'yours', 'hers', 'theirs'
])

// ==========================================
// NORMALISATION
// ==========================================

function normalize(text = '') {
  return String(text)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
}

function normalizeContent(text = '') {
  return String(text)
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .trim()
}

// ==========================================
// VALIDATION
// ==========================================

function validateQuestion(question) {
  if (
    typeof question !== 'string' ||
    !question.trim()
  ) {
    throw new Error(
      'La question lexicale est invalide.'
    )
  }
}

function validateLimit(limit) {
  if (
    !Number.isInteger(limit) ||
    limit <= 0 ||
    limit > CONFIG.MAX_LIMIT
  ) {
    throw new Error(
      'La limite lexicale est invalide.'
    )
  }
}

// ==========================================
// TOKENISATION
// ==========================================

function tokenize(text) {
  return normalize(text)
    .match(/[\p{L}\p{N}]+/gu) || []
}

function isSignificantTerm(word) {
  return (
    word.length >= 2 &&
    !STOP_WORDS.has(word)
  )
}

function extractTerms(question) {
  return [...new Set(
    tokenize(question).filter(isSignificantTerm)
  )].slice(0, CONFIG.MAX_QUERY_TERMS)
}

// ==========================================
// EXTRACTION DES EXPRESSIONS
// ==========================================

function extractPhrases(question) {
  const words = tokenize(question)

  const candidates = []
  const seen = new Set()

  for (
    let length = 2;
    length <= CONFIG.MAX_PHRASE_LENGTH;
    length++
  ) {
    for (
      let start = 0;
      start <= words.length - length;
      start++
    ) {
      const segment = words.slice(
        start,
        start + length
      )

      if (
        !isSignificantTerm(segment[0]) ||
        !isSignificantTerm(segment[length - 1])
      ) {
        continue
      }

      const significantWords = [
        ...new Set(
          segment.filter(isSignificantTerm)
        )
      ]

      if (significantWords.length < 2) {
        continue
      }

      const phrase = segment.join(' ')

      if (seen.has(phrase)) {
        continue
      }

      seen.add(phrase)

      candidates.push({
        phrase,
        words: segment,
        significantWords,
        start,
        length,

        score:
          significantWords.length / length
      })
    }
  }

  // Prioriser les expressions contenant
  // une forte proportion de termes utiles.

  candidates.sort((a, b) =>
    b.score - a.score ||
    a.length - b.length ||
    a.start - b.start
  )

  // Favoriser les expressions couvrant
  // différentes parties de la question.

  const selected = []
  const coveredTerms = new Set()
  const remaining = [...candidates]

  while (
    remaining.length > 0 &&
    selected.length < CONFIG.MAX_PHRASES
  ) {
    remaining.sort((a, b) => {
      const newA = a.significantWords.filter(
        term => !coveredTerms.has(term)
      ).length

      const newB = b.significantWords.filter(
        term => !coveredTerms.has(term)
      ).length

      return (
        newB - newA ||
        b.score - a.score ||
        a.length - b.length ||
        a.start - b.start
      )
    })

    const phrase = remaining.shift()

    selected.push(phrase)

    for (const term of phrase.significantWords) {
      coveredTerms.add(term)
    }
  }

  return selected
}

// ==========================================
// PROTECTION DE LA SYNTAXE FTS5
// ==========================================

function quoteFTSTerm(term) {
  return `"${String(term).replace(/"/g, '""')}"`
}

// ==========================================
// REQUÊTE FTS5 CLASSIQUE
// ==========================================

// Fonction conservée pour la compatibilité
// avec les tests et services existants.

export function buildFTSQuery(question) {
  validateQuestion(question)

  const terms = extractTerms(question)

  return {
    terms,
    query: terms
      .map(quoteFTSTerm)
      .join(' OR ')
  }
}

// ==========================================
// SÉLECTION DES COMBINAISONS
// ==========================================

function selectCombinations(items, limit) {
  const remaining = [...items]
  const selected = []
  const termUsage = new Map()

  while (
    remaining.length > 0 &&
    selected.length < limit
  ) {
    function getScore(item) {
      const usage = item.terms.reduce(
        (total, term) =>
          total + (termUsage.get(term) || 0),
        0
      )

      return item.terms.length / (1 + usage)
    }

    remaining.sort((a, b) =>
      getScore(b) - getScore(a) ||
      b.terms.length - a.terms.length ||
      a.order - b.order
    )

    const item = remaining.shift()

    selected.push(item)

    for (const term of item.terms) {
      termUsage.set(
        term,
        (termUsage.get(term) || 0) + 1
      )
    }
  }

  return selected
}

// ==========================================
// CONSTRUCTION DES REQUÊTES MULTIPLES
// ==========================================

export function buildFTSQueries(question) {
  validateQuestion(question)

  const terms = extractTerms(question)
  const phrases = extractPhrases(question)

  const queries = []
  const seen = new Set()

  function addQuery(strategy, query) {
    if (
      !query ||
      seen.has(query) ||
      queries.length >= CONFIG.MAX_QUERIES
    ) {
      return
    }

    seen.add(query)

    queries.push({
      strategy,
      query
    })
  }

  if (terms.length === 0) {
    return {
      terms: [],
      phrases: [],
      queries: []
    }
  }

  // ========================================
  // STRATÉGIE 1 : TOUS LES TERMES
  // ========================================

  if (terms.length >= 2) {
    addQuery(
      'all_terms',
      terms.map(quoteFTSTerm).join(' AND ')
    )
  }

  // ========================================
  // STRATÉGIE 2 : EXPRESSIONS COMPLÉMENTAIRES
  // ========================================

  const phrasePairs = []

  for (let i = 0; i < phrases.length; i++) {
    for (
      let j = i + 1;
      j < phrases.length;
      j++
    ) {
      const first = phrases[i]
      const second = phrases[j]

      const overlap = first.significantWords.some(
        term => second.significantWords.includes(term)
      )

      if (overlap) {
        continue
      }

      phrasePairs.push({
        query:
          `${quoteFTSTerm(first.phrase)} AND ` +
          quoteFTSTerm(second.phrase),

        terms: [
          ...first.significantWords,
          ...second.significantWords
        ],

        order: phrasePairs.length
      })
    }
  }

  for (
    const item of selectCombinations(
      phrasePairs,
      3
    )
  ) {
    addQuery(
      'phrase_and_phrase',
      item.query
    )
  }

  // ========================================
  // STRATÉGIE 3 : TITRE ET TERME
  // ========================================

  const titleCombinations = []

  const titleExpressions = phrases.length > 0
    ? phrases
    : terms.map(term => ({
        phrase: term,
        words: [term],
        significantWords: [term]
      }))

  for (const expression of titleExpressions) {
    for (const term of terms) {
      if (expression.words.includes(term)) {
        continue
      }

      titleCombinations.push({
        query:
          `title : ${quoteFTSTerm(expression.phrase)}` +
          ` AND ${quoteFTSTerm(term)}`,

        terms: [
          ...expression.significantWords,
          term
        ],

        order: titleCombinations.length
      })
    }
  }

  for (
    const item of selectCombinations(
      titleCombinations,
      4
    )
  ) {
    addQuery(
      'title_and_term',
      item.query
    )
  }

  // ========================================
  // STRATÉGIE 4 : EXPRESSION ET TERME
  // ========================================

  const phraseCombinations = []

  for (const phrase of phrases) {
    for (const term of terms) {
      if (phrase.words.includes(term)) {
        continue
      }

      phraseCombinations.push({
        query:
          `${quoteFTSTerm(phrase.phrase)} AND ` +
          quoteFTSTerm(term),

        terms: [
          ...phrase.significantWords,
          term
        ],

        order: phraseCombinations.length
      })
    }
  }

  for (
    const item of selectCombinations(
      phraseCombinations,
      4
    )
  ) {
    addQuery(
      'phrase_and_term',
      item.query
    )
  }

  // ========================================
  // STRATÉGIE 5 : EXPRESSIONS EXACTES
  // ========================================

  for (const phrase of phrases.slice(0, 4)) {
    addQuery(
      'exact_phrase',
      quoteFTSTerm(phrase.phrase)
    )
  }

  // ========================================
  // STRATÉGIE 6 : RECHERCHE DANS LES TITRES
  // ========================================

  for (
    const expression of titleExpressions.slice(0, 3)
  ) {
    addQuery(
      'title',
      `title : ${quoteFTSTerm(expression.phrase)}`
    )
  }

  // ========================================
  // STRATÉGIE 7 : TERMES COMBINÉS
  // ========================================

  const termCombinations = []

  for (let i = 0; i < terms.length; i++) {
    for (let j = i + 1; j < terms.length; j++) {
      termCombinations.push({
        query:
          `${quoteFTSTerm(terms[i])} AND ` +
          quoteFTSTerm(terms[j]),

        terms: [
          terms[i],
          terms[j]
        ],

        order: termCombinations.length
      })
    }
  }

  // Réserver une place à la recherche large.

  const remainingSlots =
    CONFIG.MAX_QUERIES - queries.length - 1

  for (
    const item of selectCombinations(
      termCombinations,
      Math.max(0, remainingSlots)
    )
  ) {
    addQuery(
      'term_and_term',
      item.query
    )
  }

  // ========================================
  // STRATÉGIE 8 : RECHERCHE DE SECOURS
  // ========================================

  addQuery(
    'broad',
    terms.map(quoteFTSTerm).join(' OR ')
  )

  return {
    terms,

    phrases: phrases.map(
      item => item.phrase
    ),

    queries
  }
}

// ==========================================
// CONNEXION SQLITE
// ==========================================

function getDatabase() {
  if (db?.open) {
    return db
  }

  if (!existsSync(indexPath)) {
    throw new Error(
      'Index documentaire SQLite introuvable.\n' +
      `Chemin attendu : ${indexPath}\n` +
      'Reconstruisez l’index avec : ' +
      'node scripts/buildSearchIndex.js'
    )
  }

  const connection = new Database(indexPath, {
    readonly: true,
    fileMustExist: true
  })

  try {
    connection.pragma('query_only = ON')

    const schema = connection.prepare(`
      SELECT value
      FROM index_metadata
      WHERE key = 'schema_version'
    `).get()

    if (schema?.value !== '1') {
      throw new Error(
        'Version de l’index documentaire incompatible.'
      )
    }

    db = connection

    return db

  } catch (error) {
    connection.close()
    throw error
  }
}

// ==========================================
// PRÉPARATION DE LA RECHERCHE BM25
// ==========================================

function getSearchStatement() {
  if (searchStatement) {
    return searchStatement
  }

  const database = getDatabase()

  searchStatement = database.prepare(`
    SELECT
      documents.id AS document_id,
      documents.chroma_id,
      documents.title,
      documents.url,
      documents.canonical_url,
      documents.content,
      documents.metadata,

      bm25(
        documents_fts,
        ${CONFIG.TITLE_WEIGHT},
        ${CONFIG.URL_WEIGHT},
        ${CONFIG.CONTENT_WEIGHT}
      ) AS bm25_score

    FROM documents_fts

    JOIN documents
      ON documents.id = documents_fts.rowid

    WHERE documents_fts MATCH ?

    ORDER BY
      bm25_score ASC,
      documents.id ASC

    LIMIT ?
  `)

  return searchStatement
}

// ==========================================
// CONVERSION DES MÉTADONNÉES
// ==========================================

function parseMetadata(row) {
  let metadata = {}

  try {
    const parsed = JSON.parse(row.metadata)

    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      metadata = parsed
    }

  } catch {
    metadata = {}
  }

  return {
    ...metadata,

    source: metadata.source || row.title,

    url: metadata.url || row.url
  }
}

// ==========================================
// CALCUL DU SCORE RRF
// ==========================================

function calculateRRF(rank) {
  return 1 / (CONFIG.RRF_K + rank)
}

// ==========================================
// FUSION DES RÉSULTATS LEXICAUX
// ==========================================

function mergeLexicalResults(
  candidates,
  rows,
  queryDefinition
) {
  for (
    let index = 0;
    index < rows.length;
    index++
  ) {
    const row = rows[index]
    const rank = index + 1
    const documentId = row.document_id

    let candidate = candidates.get(documentId)

    if (!candidate) {
      candidate = {
        id: row.chroma_id,

        documentId,

        content: row.content,

        metadata: parseMetadata(row),

        canonicalUrl: row.canonical_url,

        lexicalRank: null,

        bm25Score: null,

        lexicalFusionScore: 0,

        vectorRank: null,

        distance: null,

        matchedQueries: [],

        strategyScores: new Map(),

        bestRank: rank
      }

      candidates.set(
        documentId,
        candidate
      )
    }

    const weight =
      STRATEGY_WEIGHTS[queryDefinition.strategy] || 1

    const rrfScore =
      weight * calculateRRF(rank)

    const previousStrategyScore =
      candidate.strategyScores.get(
        queryDefinition.strategy
      ) || 0

    // Un seul score maximal par stratégie.

    candidate.strategyScores.set(
      queryDefinition.strategy,

      Math.max(
        previousStrategyScore,
        rrfScore
      )
    )

    candidate.bestRank = Math.min(
      candidate.bestRank,
      rank
    )

    // Les scores BM25 de requêtes différentes
    // ne sont pas directement comparables.

    if (queryDefinition.strategy === 'broad') {
      candidate.bm25Score = row.bm25_score
    }

    candidate.matchedQueries.push({
      strategy: queryDefinition.strategy,

      query: queryDefinition.query,

      rank,

      bm25Score: row.bm25_score
    })
  }
}

// ==========================================
// COUVERTURE DES TERMES
// ==========================================

function matchesTerm(wordSet, term) {
  if (wordSet.has(term)) {
    return true
  }

  // Gestion simple du singulier et du pluriel.
  // Aucun modèle linguistique supplémentaire.

  if (term.length >= 4) {
    if (
      wordSet.has(`${term}s`) ||
      wordSet.has(`${term}x`)
    ) {
      return true
    }

    if (
      term.endsWith('s') ||
      term.endsWith('x')
    ) {
      return wordSet.has(
        term.slice(0, -1)
      )
    }
  }

  return false
}

function calculateCoverage(wordSet, terms) {
  if (terms.length === 0) {
    return 0
  }

  let matched = 0

  for (const term of terms) {
    if (matchesTerm(wordSet, term)) {
      matched++
    }
  }

  return matched / terms.length
}

function calculatePhraseCoverage(
  contentTokens,
  phrases
) {
  if (phrases.length === 0) {
    return 0
  }

  const normalizedContent =
    ` ${contentTokens.join(' ')} `

  let matched = 0

  for (const phrase of phrases) {
    if (
      normalizedContent.includes(
        ` ${phrase} `
      )
    ) {
      matched++
    }
  }

  return matched / phrases.length
}

// ==========================================
// ANALYSE DES CANDIDATS
// ==========================================

function analyzeCandidate(
  candidate,
  terms,
  phrases
) {
  const contentTokens = tokenize(
    candidate.content
  )

  const titleTokens = tokenize(
    candidate.metadata.source || ''
  )

  const contentWords = new Set(contentTokens)

  const titleWords = new Set(titleTokens)

  const combinedWords = new Set([
    ...contentWords,
    ...titleWords
  ])

  const contentCoverage = calculateCoverage(
    contentWords,
    terms
  )

  const titleCoverage = calculateCoverage(
    titleWords,
    terms
  )

  const combinedCoverage = calculateCoverage(
    combinedWords,
    terms
  )

  const phraseCoverage = calculatePhraseCoverage(
    contentTokens,
    phrases
  )

  return {
    contentCoverage,

    titleCoverage,

    combinedCoverage,

    phraseCoverage
  }
}

// ==========================================
// VÉRIFICATION DE LA COUVERTURE
// ==========================================

function hasSufficientCandidates(
  candidates,
  terms,
  limit
) {
  const uniqueContents = new Set()

  const minimumCoverage =
    terms.length <= 2 ? 1 : 0.75

  for (const candidate of candidates.values()) {
    const words = new Set([
      ...tokenize(candidate.content),

      ...tokenize(
        candidate.metadata.source || ''
      )
    ])

    const coverage = calculateCoverage(
      words,
      terms
    )

    if (coverage < minimumCoverage) {
      continue
    }

    uniqueContents.add(
      normalizeContent(candidate.content)
    )

    if (uniqueContents.size >= limit) {
      return true
    }
  }

  return false
}

// ==========================================
// CLASSEMENT DES CANDIDATS
// ==========================================

function rankCandidates(
  candidates,
  terms,
  phrases,
  executedStrategies
) {
  const results = [...candidates.values()]

  // Score RRF maximal théorique pour les
  // stratégies réellement exécutées.

  const maximumFusionScore =
    [...executedStrategies].reduce(
      (total, strategy) =>
        total +
        (
          (STRATEGY_WEIGHTS[strategy] || 1) *
          calculateRRF(1)
        ),
      0
    )

  for (const candidate of results) {
    const rawFusionScore =
      [...candidate.strategyScores.values()]
        .reduce(
          (total, score) => total + score,
          0
        )

    const normalizedFusionScore =
      maximumFusionScore > 0
        ? rawFusionScore / maximumFusionScore
        : 0

    const coverage = analyzeCandidate(
      candidate,
      terms,
      phrases
    )

    // Combiner la couverture du passage
    // et celle du passage avec son titre.

    const coverageScore =
      0.65 * coverage.contentCoverage +
      0.35 * coverage.combinedCoverage

    const phraseWeight =
      phrases.length > 0
        ? CONFIG.PHRASE_COVERAGE_WEIGHT
        : 0

    const totalWeight =
      CONFIG.FUSION_WEIGHT +
      CONFIG.COVERAGE_WEIGHT +
      CONFIG.TITLE_COVERAGE_WEIGHT +
      phraseWeight

    candidate.lexicalFusionScore =
      (
        CONFIG.FUSION_WEIGHT *
          normalizedFusionScore +

        CONFIG.COVERAGE_WEIGHT *
          coverageScore +

        CONFIG.TITLE_COVERAGE_WEIGHT *
          coverage.titleCoverage +

        phraseWeight *
          coverage.phraseCoverage
      ) / totalWeight

    candidate.coverage = coverage
  }

  results.sort((a, b) =>
    b.lexicalFusionScore -
      a.lexicalFusionScore ||

    b.coverage.combinedCoverage -
      a.coverage.combinedCoverage ||

    a.bestRank - b.bestRank ||

    a.documentId - b.documentId
  )

  return results
}

// ==========================================
// DÉDUPLICATION DES CONTENUS
// ==========================================

function deduplicateCandidates(candidates) {
  const unique = []
  const seen = new Set()

  // Les candidats sont déjà classés.
  // Conserver le meilleur représentant.

  for (const candidate of candidates) {
    const key = normalizeContent(
      candidate.content
    )

    if (seen.has(key)) {
      continue
    }

    seen.add(key)

    unique.push(candidate)
  }

  return unique
}

// ==========================================
// DIAGNOSTIC
// ==========================================

function printDiagnostics({
  question,
  terms,
  phrases,
  queryDiagnostics,
  candidateCount,
  duplicateCount,
  results,
  duration
}) {
  const debugMode = process.env.DEBUG_LEXICAL

  if (
    debugMode !== '1' &&
    debugMode !== '2'
  ) {
    return
  }

  console.log(
    '\n=== DIAGNOSTIC BM25 V3 ==='
  )

  console.log('Question :', question)

  console.log('Termes :', terms)

  console.log('Expressions :', phrases)

  console.log(
    'Requêtes exécutées :',
    queryDiagnostics.filter(
      item => !item.skipped
    ).length
  )

  console.log(
    'Candidats avant déduplication :',
    candidateCount
  )

  console.log(
    'Doublons supprimés :',
    duplicateCount
  )

  console.log(
    'Résultats sélectionnés :',
    results.length
  )

  // Mode 2 : diagnostic détaillé.

  if (debugMode === '2') {
    for (const item of queryDiagnostics) {
      console.log(
        `\n[${item.strategy}]`
      )

      console.log(
        'Requête :',
        item.query
      )

      if (item.skipped) {
        console.log(
          'Ignorée : couverture suffisante'
        )

        continue
      }

      console.log(
        'Résultats :',
        item.resultCount
      )

      console.log(
        'Durée :',
        `${item.duration.toFixed(2)} ms`
      )
    }
  }

  console.log(
    '\n=== MEILLEURS RÉSULTATS ==='
  )

  for (
    const result of results.slice(
      0,
      CONFIG.DEBUG_TOP_RESULTS
    )
  ) {
    console.log(
      `\nPosition ${result.lexicalRank}`
    )

    console.log(
      'Titre :',
      result.metadata.source
    )

    console.log(
      'URL :',
      result.metadata.url
    )

    console.log(
      'Score lexical :',
      result.lexicalFusionScore.toFixed(6)
    )

    console.log(
      'Couverture :',
      result.coverage
    )

    if (debugMode === '2') {
      console.log(
        'Requêtes correspondantes :',

        result.matchedQueries.map(item => ({
          strategy: item.strategy,

          query: item.query,

          rank: item.rank
        }))
      )
    }

    console.log(
      'Extrait :',

      result.content
        .replace(/\s+/gu, ' ')
        .slice(0, 350)
    )
  }

  console.log(
    '\nDurée totale :',
    `${duration.toFixed(2)} ms`
  )

  console.log(
    '=== FIN DU DIAGNOSTIC BM25 ===\n'
  )
}

// ==========================================
// RECHERCHE LEXICALE BM25
// ==========================================

export function searchLexical(
  question,
  limit = CONFIG.DEFAULT_LIMIT
) {
  const startedAt = performance.now()

  validateLimit(limit)

  const {
    terms,
    phrases,
    queries
  } = buildFTSQueries(question)

  if (queries.length === 0) {
    return []
  }

  const statement = getSearchStatement()

  const candidates = new Map()

  const queryDiagnostics = []

  const executedStrategies = new Set()

  const resultsPerQuery = Math.min(
    CONFIG.MAX_RESULTS_PER_QUERY,

    Math.max(
      CONFIG.MIN_RESULTS_PER_QUERY,
      limit
    )
  )

  // ========================================
  // EXÉCUTION DES REQUÊTES
  // ========================================

  for (const queryDefinition of queries) {

    // La recherche OR est exécutée seulement
    // si les autres stratégies n'ont pas
    // fourni assez de candidats distincts
    // couvrant suffisamment la question.

    if (
      queryDefinition.strategy === 'broad' &&
      hasSufficientCandidates(
        candidates,
        terms,
        limit
      )
    ) {
      queryDiagnostics.push({
        strategy: queryDefinition.strategy,

        query: queryDefinition.query,

        skipped: true
      })

      continue
    }

    const queryStartedAt = performance.now()

    const rows = statement.all(
      queryDefinition.query,
      resultsPerQuery
    )

    executedStrategies.add(
      queryDefinition.strategy
    )

    mergeLexicalResults(
      candidates,
      rows,
      queryDefinition
    )

    queryDiagnostics.push({
      strategy: queryDefinition.strategy,

      query: queryDefinition.query,

      resultCount: rows.length,

      duration:
        performance.now() - queryStartedAt
    })
  }

  // ========================================
  // CLASSEMENT
  // ========================================

  const rankedCandidates = rankCandidates(
    candidates,
    terms,
    phrases,
    executedStrategies
  )

  // ========================================
  // DÉDUPLICATION
  // ========================================

  const uniqueCandidates =
    deduplicateCandidates(
      rankedCandidates
    )

  const duplicateCount =
    rankedCandidates.length -
    uniqueCandidates.length

  // ========================================
  // SÉLECTION
  // ========================================

  const results = uniqueCandidates

    .slice(0, limit)

    .map((candidate, index) => ({
      id: candidate.id,

      documentId: candidate.documentId,

      content: candidate.content,

      metadata: candidate.metadata,

      canonicalUrl: candidate.canonicalUrl,

      lexicalRank: index + 1,

      bm25Score: candidate.bm25Score,

      lexicalFusionScore:
        candidate.lexicalFusionScore,

      matchedQueries:
        candidate.matchedQueries,

      coverage: candidate.coverage,

      vectorRank: null,

      distance: null
    }))

  printDiagnostics({
    question,

    terms,

    phrases,

    queryDiagnostics,

    candidateCount: candidates.size,

    duplicateCount,

    results,

    duration: performance.now() - startedAt
  })

  return results
}

// ==========================================
// RÉSOLUTION DES IDENTIFIANTS CHROMADB
// ==========================================

export function resolveChromaId(chromaId) {
  if (
    typeof chromaId !== 'string' ||
    !chromaId.trim()
  ) {
    return null
  }

  if (!aliasStatement) {
    aliasStatement = getDatabase().prepare(`
      SELECT
        documents.id AS document_id,
        documents.chroma_id,
        documents.canonical_url

      FROM document_aliases

      JOIN documents
        ON documents.id =
           document_aliases.document_id

      WHERE document_aliases.chroma_id = ?
    `)
  }

  const row = aliasStatement.get(chromaId)

  if (!row) {
    return null
  }

  return {
    documentId: row.document_id,

    chromaId: row.chroma_id,

    canonicalUrl: row.canonical_url
  }
}

// ==========================================
// INFORMATIONS SUR L'INDEX
// ==========================================

export function getSearchIndexInfo() {
  const database = getDatabase()

  const rows = database.prepare(`
    SELECT key, value
    FROM index_metadata
  `).all()

  return Object.fromEntries(
    rows.map(row => [
      row.key,
      row.value
    ])
  )
}

// ==========================================
// FERMETURE DE LA CONNEXION
// ==========================================

export function closeLexicalSearch() {
  searchStatement = null
  aliasStatement = null

  if (db?.open) {
    db.close()
  }

  db = null
}