import {
  searchLexical,
  getSearchIndexInfo,
  closeLexicalSearch
} from '../services/lexicalSearch.js'

import {
  confirmDocumentCategories
} from '../services/documentCompatibilityService.js'


// ==========================================
// CONFIGURATION
// ==========================================

const CONFIG = Object.freeze({

  RESULTS_PER_QUERY: 20,

  MAX_DOCUMENTS_PER_QUERY: 5,

  MAX_DOCUMENTS_PER_PAGE: 2

})

const DIMENSIONS = [

  'studyLevel',

  'tuitionStatus',

  'secondaryProvince',

  'documentScope'

]


// ==========================================
// REQUÊTES DE DIAGNOSTIC
// ==========================================

const DIAGNOSTIC_GROUPS = [

  {
    category: 'initialAdmission',
    queries: [
      "Conditions générales d'admission",
      "General admission requirements"
    ]
  },

  {
    category: 'admissionDeferral',
    queries: [
      "Report d'admission",
      "Admission deferral"
    ]
  },

  {
    category: 'programAdmission',
    queries: [
      "Conditions d'admission génie logiciel",
      "Software engineering admission requirements"
    ]
  },

  {
    category: 'secondaryProvinceQuebec',
    queries: [
      "Conditions d'admission candidats du Québec",
      "Admission requirements Quebec secondary school"
    ]
  },

  {
    category: 'secondaryProvinceOntario',
    queries: [
      "Conditions d'admission élèves de l'Ontario",
      "Admission requirements Ontario high school"
    ]
  },

  {
    category: 'domesticTuition',
    queries: [
      "Droits de scolarité étudiants canadiens",
      "Domestic student tuition fees"
    ]
  },

  {
    category: 'internationalTuition',
    queries: [
      "Droits de scolarité étudiants internationaux",
      "International student tuition fees"
    ]
  },

  {
    category: 'undergraduateScholarships',
    queries: [
      "Bourses études de premier cycle",
      "Undergraduate scholarships"
    ]
  },

  {
    category: 'graduateScholarships',
    queries: [
      "Bourses études supérieures",
      "Graduate studies scholarships"
    ]
  },

  {
    category: 'internship',
    queries: [
      "Conditions participation aux stages",
      "Internship participation requirements"
    ]
  },

  {
    category: 'programChange',
    queries: [
      "Conditions changement de programme",
      "Program change requirements"
    ]
  },

  {
    category: 'insurance',
    queries: [
      "Assurance maladie étudiants internationaux",
      "International student health insurance"
    ]
  }

]


// ==========================================
// NORMALISATION DES CONTENUS
// ==========================================

function normalizeContent(content = '') {

  return String(content)
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .trim()

}


// ==========================================
// SÉLECTION DES DOCUMENTS
// ==========================================

function selectDocuments(documents) {

  const selected = []

  const seenContents = new Set()

  const pageCounts = new Map()

  for (const document of documents) {

    const content = normalizeContent(
      document.content
    )

    if (!content || seenContents.has(content)) {

      continue

    }

    const pageKey =
      document.canonicalUrl ||
      document.metadata?.url ||
      document.id

    const pageCount =
      pageCounts.get(pageKey) || 0

    if (
      pageCount >= CONFIG.MAX_DOCUMENTS_PER_PAGE
    ) {

      continue

    }

    selected.push(document)

    seenContents.add(content)

    pageCounts.set(
      pageKey,
      pageCount + 1
    )

    if (
      selected.length >=
      CONFIG.MAX_DOCUMENTS_PER_QUERY
    ) {

      break

    }

  }

  return selected

}


// ==========================================
// CRÉATION DES STATISTIQUES
// ==========================================

function createDimensionCounters() {

  return Object.fromEntries(

    DIMENSIONS.map(dimension => [

      dimension,

      {}

    ])

  )

}


function createStatistics() {

  return {

    queryCount: 0,

    successfulQueries: 0,

    failedQueries: 0,

    emptyQueries: 0,

    retrievedDocuments: 0,

    displayedDocuments: 0,

    uniqueDocumentIds: new Set(),

    uniquePages: new Set(),

    searchDuration: 0,

    analysisDuration: 0,

    analysisCount: 0,

    analysisErrors: 0,


    // ======================================
    // INDICES DOCUMENTAIRES
    // ======================================

    hints: Object.fromEntries(

      DIMENSIONS.map(dimension => [

        dimension,

        {
          title: {},
          content: {}
        }

      ])

    ),


    // ======================================
    // CATÉGORIES CONFIRMÉES
    // ======================================

    confirmedCategories:
      createDimensionCounters(),

    contextualCategories:
      createDimensionCounters(),

    ambiguousDimensions:
      createDimensionCounters(),


    // ======================================
    // SOURCES DES PREUVES
    // ======================================

    evidenceSources: {},

    confirmationRules: {},

    contextualRules: {},


    // ======================================
    // COUVERTURE DOCUMENTAIRE
    // ======================================

    documentsWithHints: 0,

    documentsWithConfirmedCategories: 0,

    documentsWithContextualCategories: 0,

    documentsWithAnyEvidence: 0,

    documentsWithHintsOnly: 0,

    documentsWithoutHintsOrEvidence: 0,

    documentsWithAmbiguity: 0,

    documentsWithConcreteAdmissionRequirements: 0,


    // ======================================
    // RÉSULTATS PAR GROUPE
    // ======================================

    groups: {},


    // ======================================
    // CACHE DU DIAGNOSTIC
    // ======================================

    analysisCache: new Map()

  }

}


// ==========================================
// OUTILS DE COMPTAGE
// ==========================================

function incrementCounter(counter, key) {

  counter[key] =
    (counter[key] || 0) + 1

}


function hasCategories(categories = {}) {

  return DIMENSIONS.some(dimension =>

    Array.isArray(categories[dimension]) &&

    categories[dimension].length > 0

  )

}


function hasHints(hints = {}) {

  return (

    hasCategories(hints.titleHints) ||

    hasCategories(hints.contentHints)

  )

}


function countCategories(counter, categories = {}) {

  for (const dimension of DIMENSIONS) {

    const values =
      categories[dimension] || []

    for (const category of new Set(values)) {

      incrementCounter(

        counter[dimension],

        category

      )

    }

  }

}


// ==========================================
// COMPTAGE DES INDICES
// ==========================================

function countHints(statistics, hints) {

  for (const dimension of DIMENSIONS) {

    const titleCategories =
      hints.titleHints?.[dimension] || []

    const contentCategories =
      hints.contentHints?.[dimension] || []

    for (const category of titleCategories) {

      incrementCounter(

        statistics.hints[dimension].title,

        category

      )

    }

    for (const category of contentCategories) {

      incrementCounter(

        statistics.hints[dimension].content,

        category

      )

    }

  }

}


// ==========================================
// COMPTAGE DES PREUVES
// ==========================================

function countEvidence(
  statistics,
  evidence,
  contextual = false
) {

  for (const dimension of DIMENSIONS) {

    const items =
      evidence?.[dimension] || []

    for (const item of items) {

      incrementCounter(

        statistics.evidenceSources,

        item.source || 'unknown'

      )

      const rulesCounter = contextual

        ? statistics.contextualRules

        : statistics.confirmationRules

      incrementCounter(

        rulesCounter,

        item.rule || 'unknown'

      )

    }

  }

}


// ==========================================
// ANALYSE DES DIFFÉRENCES ENTRE LES NIVEAUX
// ==========================================

function compareEvidenceLevels(analysis) {

  const comparison = {}

  for (const dimension of DIMENSIONS) {

    const titleHints =
      analysis.hints.titleHints?.[dimension] || []

    const contentHints =
      analysis.hints.contentHints?.[dimension] || []

    const allHints = [

      ...new Set([

        ...titleHints,

        ...contentHints

      ])

    ]

    const confirmed =
      analysis.categories[dimension] || []

    const contextual =
      analysis.contextualEvidence
        .categories[dimension] || []

    comparison[dimension] = {

      hintsOnly: allHints.filter(category =>

        !confirmed.includes(category) &&

        !contextual.includes(category)

      ),

      confirmed,

      contextual,

      confirmedWithoutHints:
        confirmed.filter(category =>

          !allHints.includes(category)

        ),

      contextualWithoutHints:
        contextual.filter(category =>

          !allHints.includes(category)

        ),

      ambiguous:
        analysis.ambiguousDimensions
          .includes(dimension)

    }

  }

  return comparison

}


// ==========================================
// STATISTIQUES D'UN DOCUMENT UNIQUE
// ==========================================

function countDocumentAnalysis(
  statistics,
  analysis
) {

  const hintsPresent =
    hasHints(analysis.hints)

  const confirmedPresent =
    hasCategories(analysis.categories)

  const contextualPresent =
    hasCategories(
      analysis.contextualEvidence.categories
    )

  const ambiguityPresent =
    analysis.ambiguousDimensions.length > 0

  const anyEvidence =

    confirmedPresent ||

    contextualPresent ||

    DIMENSIONS.some(dimension =>

      (analysis.evidence[dimension] || [])
        .length > 0

    )


  // ========================================
  // INDICES
  // ========================================

  countHints(

    statistics,

    analysis.hints

  )

  if (hintsPresent) {

    statistics.documentsWithHints++

  }


  // ========================================
  // CATÉGORIES CONFIRMÉES
  // ========================================

  countCategories(

    statistics.confirmedCategories,

    analysis.categories

  )

  if (confirmedPresent) {

    statistics.documentsWithConfirmedCategories++

  }


  // ========================================
  // CATÉGORIES CONTEXTUELLES
  // ========================================

  countCategories(

    statistics.contextualCategories,

    analysis.contextualEvidence.categories

  )

  if (contextualPresent) {

    statistics.documentsWithContextualCategories++

  }


  // ========================================
  // COUVERTURE DES PREUVES
  // ========================================

  if (anyEvidence) {

    statistics.documentsWithAnyEvidence++

  }

  if (hintsPresent && !anyEvidence) {

    statistics.documentsWithHintsOnly++

  }

  if (!hintsPresent && !anyEvidence) {

    statistics.documentsWithoutHintsOrEvidence++

  }


  // ========================================
  // AMBIGUÏTÉS
  // ========================================

  if (ambiguityPresent) {

    statistics.documentsWithAmbiguity++

  }

  for (
    const dimension of
    analysis.ambiguousDimensions
  ) {

    incrementCounter(

      statistics.ambiguousDimensions[dimension],

      'ambiguous'

    )

  }


  // ========================================
  // CONDITIONS CONCRÈTES D'ADMISSION
  // ========================================

  if (
    analysis.contextualEvidence
      .hasConcreteAdmissionRequirements
  ) {

    statistics
      .documentsWithConcreteAdmissionRequirements++

  }


  // ========================================
  // PREUVES ET RÈGLES
  // ========================================

  countEvidence(

    statistics,

    analysis.evidence,

    false

  )

  countEvidence(

    statistics,

    analysis.contextualEvidence.evidence,

    true

  )

}


// ==========================================
// STATISTIQUES PAR GROUPE
// ==========================================

function getGroupStatistics(
  statistics,
  category
) {

  if (!statistics.groups[category]) {

    statistics.groups[category] = {

      queries: 0,

      retrievedDocuments: 0,

      displayedDocuments: 0,

      analyzedDocuments: 0,

      analysisErrors: 0,

      withConfirmedCategories: 0,

      withContextualCategories: 0,

      withAmbiguity: 0,

      withConcreteAdmissionRequirements: 0,

      confirmedCategories:
        createDimensionCounters(),

      contextualCategories:
        createDimensionCounters()

    }

  }

  return statistics.groups[category]

}


function countGroupAnalysis(
  groupStatistics,
  analysis
) {

  groupStatistics.analyzedDocuments++

  if (hasCategories(analysis.categories)) {

    groupStatistics.withConfirmedCategories++

  }

  if (
    hasCategories(
      analysis.contextualEvidence.categories
    )
  ) {

    groupStatistics.withContextualCategories++

  }

  if (
    analysis.ambiguousDimensions.length > 0
  ) {

    groupStatistics.withAmbiguity++

  }

  if (
    analysis.contextualEvidence
      .hasConcreteAdmissionRequirements
  ) {

    groupStatistics
      .withConcreteAdmissionRequirements++

  }

  countCategories(

    groupStatistics.confirmedCategories,

    analysis.categories

  )

  countCategories(

    groupStatistics.contextualCategories,

    analysis.contextualEvidence.categories

  )

}


// ==========================================
// IDENTIFICATION D'UN DOCUMENT
// ==========================================

function getDocumentKey(document) {

  if (
    document.id !== undefined &&
    document.id !== null &&
    document.id !== ''
  ) {

    return String(document.id)

  }

  return JSON.stringify([

    document.canonicalUrl ||

    document.metadata?.url ||

    '',

    normalizeContent(document.content)

  ])

}


// ==========================================
// ANALYSE DOCUMENTAIRE AVEC CACHE
// ==========================================

function analyzeDocument(
  document,
  statistics
) {

  const documentKey =
    getDocumentKey(document)

  if (
    statistics.analysisCache.has(documentKey)
  ) {

    return {

      analysis:
        statistics.analysisCache.get(documentKey),

      duration: 0,

      cached: true

    }

  }

  const startedAt = performance.now()

  let analysis

  try {

    analysis =
      confirmDocumentCategories(document)

  } finally {

    statistics.analysisDuration +=

      performance.now() - startedAt

    statistics.analysisCount++

  }

  const duration =
    performance.now() - startedAt

  statistics.analysisCache.set(

    documentKey,

    analysis

  )

  statistics.uniqueDocumentIds.add(
    documentKey
  )

  countDocumentAnalysis(

    statistics,

    analysis

  )

  return {

    analysis,

    duration,

    cached: false

  }

}


// ==========================================
// AFFICHAGE D'UN DOCUMENT
// ==========================================

function printDocument(
  document,
  position,
  statistics,
  groupStatistics
) {

  console.log(

    `\n--- DOCUMENT ${position} ---`

  )

  const pageKey =

    document.canonicalUrl ||

    document.metadata?.url

  if (pageKey) {

    statistics.uniquePages.add(pageKey)

  }

  let result

  try {

    result = analyzeDocument(

      document,

      statistics

    )

  } catch (error) {

    statistics.analysisErrors++

    groupStatistics.analysisErrors++

    console.error(

      'Erreur d’analyse documentaire :',

      error.message

    )

    console.log(

      JSON.stringify(

        {
          id: document.id,
          metadata: document.metadata,
          content: normalizeContent(
            document.content
          )
        },

        null,

        2

      )

    )

    return

  }

  const {

    analysis,

    duration,

    cached

  } = result

  countGroupAnalysis(

    groupStatistics,

    analysis

  )

  const evidenceComparison =
    compareEvidenceLevels(analysis)

  console.log(

    JSON.stringify(

      {

        id: document.id,

        lexicalRank:
          document.lexicalRank,

        lexicalScore:
          document.lexicalFusionScore,

        coverage:
          document.coverage,

        metadata:
          document.metadata,

        canonicalUrl:
          document.canonicalUrl,


        // ==================================
        // NIVEAU 1 - INDICES
        // ==================================

        titleHints:
          analysis.hints.titleHints,

        contentHints:
          analysis.hints.contentHints,


        // ==================================
        // NIVEAU 2 - PREUVES CONTEXTUELLES
        // ==================================

        contextualCategories:
          analysis.contextualEvidence.categories,

        contextualEvidence:
          analysis.contextualEvidence.evidence,

        hasConcreteAdmissionRequirements:
          analysis.contextualEvidence
            .hasConcreteAdmissionRequirements,


        // ==================================
        // NIVEAU 3 - CATÉGORIES CONFIRMÉES
        // ==================================

        confirmedCategories:
          analysis.categories,

        confirmationEvidence:
          analysis.evidence,

        ambiguousDimensions:
          analysis.ambiguousDimensions,


        // ==================================
        // COMPARAISON DES NIVEAUX
        // ==================================

        evidenceComparison,


        // ==================================
        // PERFORMANCES
        // ==================================

        analysisDurationMs:
          Number(duration.toFixed(3)),

        analysisCached:
          cached,


        // ==================================
        // CONTENU DOCUMENTAIRE
        // ==================================

        content:
          normalizeContent(document.content)

      },

      null,

      2

    )

  )

}


// ==========================================
// DIAGNOSTIC D'UNE REQUÊTE
// ==========================================

function diagnoseQuery(
  query,
  category,
  statistics
) {

  statistics.queryCount++

  const groupStatistics =
    getGroupStatistics(

      statistics,

      category

    )

  groupStatistics.queries++

  console.log(

    '\n=========================================='

  )

  console.log(

    'REQUÊTE :',

    query

  )

  console.log(

    '=========================================='

  )

  const startedAt = performance.now()

  let documents

  try {

    documents = searchLexical(

      query,

      CONFIG.RESULTS_PER_QUERY

    )

  } catch (error) {

    statistics.failedQueries++

    console.error(

      'Erreur de recherche :',

      error.message

    )

    return

  }

  const duration =
    performance.now() - startedAt

  statistics.successfulQueries++

  statistics.searchDuration += duration

  statistics.retrievedDocuments +=
    documents.length

  groupStatistics.retrievedDocuments +=
    documents.length

  console.log(

    'Documents récupérés :',

    documents.length

  )

  console.log(

    'Durée de recherche :',

    `${duration.toFixed(2)} ms`

  )

  if (documents.length === 0) {

    statistics.emptyQueries++

    console.log(

      'Aucun document trouvé.'

    )

    return

  }

  const selected =
    selectDocuments(documents)

  statistics.displayedDocuments +=
    selected.length

  groupStatistics.displayedDocuments +=
    selected.length

  console.log(

    'Documents examinés :',

    selected.length

  )

  for (
    let index = 0;
    index < selected.length;
    index++
  ) {

    printDocument(

      selected[index],

      index + 1,

      statistics,

      groupStatistics

    )

  }

}


// ==========================================
// CALCUL DES POURCENTAGES
// ==========================================

function percentage(value, total) {

  if (total === 0) {

    return '0.00 %'

  }

  return `${(

    value / total * 100

  ).toFixed(2)} %`

}


// ==========================================
// AFFICHAGE DES STATISTIQUES DOCUMENTAIRES
// ==========================================

function printCoverage(statistics) {

  const total =
    statistics.uniqueDocumentIds.size

  const counters = [

    [
      'Documents avec indices',
      statistics.documentsWithHints
    ],

    [
      'Documents avec catégories confirmées',
      statistics.documentsWithConfirmedCategories
    ],

    [
      'Documents avec catégories contextuelles',
      statistics.documentsWithContextualCategories
    ],

    [
      'Documents avec au moins une preuve',
      statistics.documentsWithAnyEvidence
    ],

    [
      'Documents avec indices uniquement',
      statistics.documentsWithHintsOnly
    ],

    [
      'Documents sans indice ni preuve',
      statistics.documentsWithoutHintsOrEvidence
    ],

    [
      'Documents avec ambiguïté',
      statistics.documentsWithAmbiguity
    ],

    [
      'Documents avec conditions concrètes d’admission',
      statistics
        .documentsWithConcreteAdmissionRequirements
    ]

  ]

  console.log(

    '\n=== COUVERTURE DOCUMENTAIRE ==='

  )

  for (const [label, value] of counters) {

    console.log(

      `${label} : ${value}/${total}`,

      `(${percentage(value, total)})`

    )

  }

}


// ==========================================
// AFFICHAGE DES RÉSULTATS PAR GROUPE
// ==========================================

function printGroupSummary(statistics) {

  console.log(

    '\n=== RÉSULTATS PAR GROUPE ==='

  )

  for (
    const [category, group] of
    Object.entries(statistics.groups)
  ) {

    console.log(

      `\n--- ${category} ---`

    )

    console.log(

      JSON.stringify(

        group,

        null,

        2

      )

    )

  }

}


// ==========================================
// AFFICHAGE DU RÉSUMÉ GLOBAL
// ==========================================

function printSummary(
  statistics,
  duration
) {

  console.log(

    '\n=========================================='

  )

  console.log(

    'RÉSUMÉ GLOBAL DU DIAGNOSTIC V2'

  )

  console.log(

    '=========================================='

  )

  console.log(

    'Requêtes exécutées :',

    statistics.queryCount

  )

  console.log(

    'Requêtes réussies :',

    statistics.successfulQueries

  )

  console.log(

    'Requêtes échouées :',

    statistics.failedQueries

  )

  console.log(

    'Requêtes sans résultat :',

    statistics.emptyQueries

  )

  console.log(

    'Documents récupérés :',

    statistics.retrievedDocuments

  )

  console.log(

    'Documents affichés :',

    statistics.displayedDocuments

  )

  console.log(

    'Documents uniques examinés :',

    statistics.uniqueDocumentIds.size

  )

  console.log(

    'Pages uniques examinées :',

    statistics.uniquePages.size

  )

  console.log(

    'Erreurs d’analyse documentaire :',

    statistics.analysisErrors

  )


  // ========================================
  // COUVERTURE DOCUMENTAIRE
  // ========================================

  printCoverage(statistics)


  // ========================================
  // INDICES
  // ========================================

  console.log(

    '\n=== INDICES DOCUMENTAIRES ==='

  )

  console.log(

    JSON.stringify(

      statistics.hints,

      null,

      2

    )

  )


  // ========================================
  // CATÉGORIES CONFIRMÉES
  // ========================================

  console.log(

    '\n=== CATÉGORIES CONFIRMÉES ==='

  )

  console.log(

    JSON.stringify(

      statistics.confirmedCategories,

      null,

      2

    )

  )


  // ========================================
  // CATÉGORIES CONTEXTUELLES
  // ========================================

  console.log(

    '\n=== CATÉGORIES CONTEXTUELLES ==='

  )

  console.log(

    JSON.stringify(

      statistics.contextualCategories,

      null,

      2

    )

  )


  // ========================================
  // AMBIGUÏTÉS
  // ========================================

  console.log(

    '\n=== DIMENSIONS AMBIGUËS ==='

  )

  console.log(

    JSON.stringify(

      statistics.ambiguousDimensions,

      null,

      2

    )

  )


  // ========================================
  // SOURCES DES PREUVES
  // ========================================

  console.log(

    '\n=== SOURCES DES PREUVES ==='

  )

  console.log(

    JSON.stringify(

      statistics.evidenceSources,

      null,

      2

    )

  )


  // ========================================
  // RÈGLES DE CONFIRMATION
  // ========================================

  console.log(

    '\n=== RÈGLES DE CONFIRMATION UTILISÉES ==='

  )

  console.log(

    JSON.stringify(

      statistics.confirmationRules,

      null,

      2

    )

  )


  // ========================================
  // RÈGLES CONTEXTUELLES
  // ========================================

  console.log(

    '\n=== RÈGLES CONTEXTUELLES UTILISÉES ==='

  )

  console.log(

    JSON.stringify(

      statistics.contextualRules,

      null,

      2

    )

  )


  // ========================================
  // RÉSULTATS PAR GROUPE
  // ========================================

  printGroupSummary(statistics)


  // ========================================
  // PERFORMANCES
  // ========================================

  console.log(

    '\n=== PERFORMANCES ==='

  )

  const averageSearchDuration =

    statistics.successfulQueries > 0

      ? statistics.searchDuration /
        statistics.successfulQueries

      : 0

  const averageAnalysisDuration =

    statistics.analysisCount > 0

      ? statistics.analysisDuration /
        statistics.analysisCount

      : 0

  console.log(

    'Durée cumulée des recherches :',

    `${statistics.searchDuration.toFixed(2)} ms`

  )

  console.log(

    'Durée moyenne par recherche :',

    `${averageSearchDuration.toFixed(2)} ms`

  )

  console.log(

    'Nombre d’analyses documentaires :',

    statistics.analysisCount

  )

  console.log(

    'Durée cumulée des analyses :',

    `${statistics.analysisDuration.toFixed(3)} ms`

  )

  console.log(

    'Durée moyenne par analyse :',

    `${averageAnalysisDuration.toFixed(3)} ms`

  )

  console.log(

    'Documents présents dans le cache :',

    statistics.analysisCache.size

  )

  console.log(

    'Durée totale :',

    `${duration.toFixed(2)} ms`

  )


  // ========================================
  // LIMITES DU DIAGNOSTIC
  // ========================================

  console.log(

    '\n=== LIMITES DU DIAGNOSTIC ==='

  )

  console.log(

    'Les statistiques globales sont calculées sur les documents uniques analysés avec succès.'

  )

  console.log(

    'Les statistiques par groupe comptent les occurrences des documents dans les résultats.'

  )

  console.log(

    'Les catégories confirmées et contextuelles peuvent se chevaucher.'

  )

  console.log(

    'Une catégorie détectée ne garantit pas la pertinence du document.'

  )

  console.log(

    'Une absence de preuve ne signifie pas une incompatibilité.'

  )

  console.log(

    'Les preuves contextuelles ne sont pas exclusives.'

  )

  console.log(

    'Les résultats nécessitent une validation qualitative des passages.'

  )

  console.log(

    '\n=== FIN DU DIAGNOSTIC ==='

  )

}


// ==========================================
// EXÉCUTION PRINCIPALE
// ==========================================

function main() {

  const startedAt = performance.now()

  const statistics = createStatistics()

  try {

    console.log(

      'Connexion à l’index documentaire SQLite...'

    )

    const indexInfo =
      getSearchIndexInfo()

    console.log(

      '\n=== INFORMATIONS SUR L’INDEX ==='

    )

    console.log(

      JSON.stringify(

        indexInfo,

        null,

        2

      )

    )

    for (const group of DIAGNOSTIC_GROUPS) {

      console.log(

        '\n##########################################'

      )

      console.log(

        'CATÉGORIE :',

        group.category

      )

      console.log(

        '##########################################'

      )

      for (const query of group.queries) {

        diagnoseQuery(

          query,

          group.category,

          statistics

        )

      }

    }

    printSummary(

      statistics,

      performance.now() - startedAt

    )

    if (

      statistics.failedQueries > 0 ||

      statistics.analysisErrors > 0

    ) {

      process.exitCode = 1

    }

  } catch (error) {

    console.error(

      '\nÉCHEC DU DIAGNOSTIC :',

      error

    )

    process.exitCode = 1

  } finally {

    closeLexicalSearch()

  }

}

main()