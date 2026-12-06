// ==========================================
// DOCUMENT COMPATIBILITY SERVICE — V2.3
// ==========================================


// ==========================================
// DIMENSIONS DOCUMENTAIRES
// ==========================================

const DIMENSIONS = [
  'studyLevel',
  'tuitionStatus',
  'secondaryProvince',
  'documentScope'
]


// ==========================================
// NORMALISATION
// ==========================================

export function normalizeText(value) {
  if (typeof value !== 'string') {
    return ''
  }

  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}


// ==========================================
// RÈGLES BILINGUES
// ==========================================

const CATEGORY_RULES = {

  studyLevel: {

    undergraduate: [
      /\bpremier cycle\b/,
      /\b1er cycle\b/,
      /\bundergraduate\b/,
      /\bbachelor s degree\b/
    ],

    graduate: [
      /\betudes superieures\b/,
      /\bcycles superieurs\b/,
      /\bgraduate studies\b/,
      /\bgraduate students?\b/,
      /\bgraduate programs?\b/
    ],

    masters: [
      /\bmaitrise\b/,
      /\bmaster s degree\b/,
      /\bmaster s program\b/
    ],

    doctorate: [
      /\bdoctorat\b/,
      /\bdoctoral\b/,
      /\bphd\b/
    ]

  },

  tuitionStatus: {

    domestic: [
      /\betudiants? canadiens?\b/,
      /\betudiantes? canadiennes?\b/,
      /\bfrais canadiens\b/,
      /\bdomestic students?\b/,
      /\bdomestic tuition\b/,
      /\bcanadian students?\b/
    ],

    international: [
      /\betudiants? internationaux?\b/,
      /\betudiantes? internationales?\b/,
      /\betudiant international\b/,
      /\bfrais internationaux\b/,
      /\binternational students?\b/,
      /\binternational tuition\b/
    ]

  },

  secondaryProvince: {

    quebec: [
      /\bquebec\b/
    ],

    ontario: [
      /\bontario\b/
    ],

    alberta: [
      /\balberta\b/
    ],

    britishColumbia: [
      /\bcolombie britannique\b/,
      /\bbritish columbia\b/
    ],

    manitoba: [
      /\bmanitoba\b/
    ],

    saskatchewan: [
      /\bsaskatchewan\b/
    ],

    newBrunswick: [
      /\bnouveau brunswick\b/,
      /\bnew brunswick\b/
    ],

    novaScotia: [
      /\bnouvelle ecosse\b/,
      /\bnova scotia\b/
    ],

    princeEdwardIsland: [
      /\bile du prince edouard\b/,
      /\bprince edward island\b/
    ],

    newfoundlandAndLabrador: [
      /\bterre neuve et labrador\b/,
      /\bnewfoundland and labrador\b/
    ],

    yukon: [
      /\byukon\b/
    ],

    northwestTerritories: [
      /\bterritoires du nord ouest\b/,
      /\bnorthwest territories\b/
    ],

    nunavut: [
      /\bnunavut\b/
    ]

  },

  documentScope: {

    initialAdmission: [
      /\bconditions? d admission\b/,
      /\bexigences? d admission\b/,
      /\badmission requirements?\b/
    ],

    admissionDeferral: [
      /\breport d admission\b/,
      /\breport de l admission\b/,
      /\badmission deferral\b/,
      /\bdefer your admission\b/,
      /\bdeferral of admission\b/
    ],

    programChange: [
      /\bchangement de programme\b/,
      /\bchange of program\b/,
      /\bprogram change\b/
    ],

    internship: [
      /\bparticipation aux stages\b/,
      /\bparticipation a un stage\b/,
      /\binternship participation\b/,
      /\bfield research\b/,
      /\brecherche sur le terrain\b/
    ]

  }

}


// ==========================================
// DÉTECTION DES CATÉGORIES
// ==========================================

function detectCategories(text, dimension) {
  const normalized = normalizeText(text)

  const rules = CATEGORY_RULES[dimension]

  if (!rules || !normalized) {
    return []
  }

  return Object.entries(rules)
    .filter(([, patterns]) =>
      patterns.some(pattern =>
        pattern.test(normalized)
      )
    )
    .map(([category]) => category)
}


// ==========================================
// NORMALISATION DES CATÉGORIES STRUCTURÉES
// ==========================================

function normalizeCategories(categories = {}) {
  const result = {}

  for (const dimension of DIMENSIONS) {

    const value = categories?.[dimension]

    const values = Array.isArray(value)
      ? value
      : [value]

    const allowedCategories = Object.keys(
      CATEGORY_RULES[dimension]
    )

    result[dimension] = [
      ...new Set(
        values.filter(value =>
          allowedCategories.includes(value)
        )
      )
    ]

  }

  return result
}


// ==========================================
// COMPATIBILITÉ ENTRE CYCLES D'ÉTUDES
// ==========================================

function studyLevelsOverlap(first, second) {

  if (first === second) {
    return true
  }

  const graduateLevels = [
    'masters',
    'doctorate'
  ]

  if (
    first === 'graduate' &&
    graduateLevels.includes(second)
  ) {
    return true
  }

  if (
    second === 'graduate' &&
    graduateLevels.includes(first)
  ) {
    return true
  }

  return false
}


// ==========================================
// COMPARAISON DES CATÉGORIES
// ==========================================

function categoriesOverlap(
  dimension,
  requestedCategories,
  documentCategories
) {

  return requestedCategories.some(requested =>
    documentCategories.some(document => {

      if (dimension === 'studyLevel') {
        return studyLevelsOverlap(
          requested,
          document
        )
      }

      return requested === document

    })
  )

}


// ==========================================
// EXTRACTION DES INDICES DOCUMENTAIRES
// ==========================================

export function extractDocumentHints(
  document = {}
) {

  const source =
    document.metadata?.source ||
    document.metadata?.title ||
    document.source ||
    document.title ||
    ''

  const content =
    typeof document.content === 'string'
      ? document.content
      : ''

  const titleHints = {}
  const contentHints = {}

  for (const dimension of DIMENSIONS) {

    titleHints[dimension] =
      detectCategories(source, dimension)

    contentHints[dimension] =
      detectCategories(content, dimension)

  }

  return {
    titleHints,
    contentHints
  }

}


// ==========================================
// EXTRACTION DES INDICES DE LA DEMANDE
// ==========================================

export function extractRequestHints(searchQuery) {

  const hints = {}

  for (const dimension of DIMENSIONS) {

    hints[dimension] = detectCategories(
      searchQuery,
      dimension
    )

  }

  return hints

}


// ==========================================
// ANALYSE D'UNE DIMENSION
// ==========================================

function evaluateDimension(
  dimension,
  requestedCategories,
  documentCategories
) {

  if (
    requestedCategories.length === 0 ||
    documentCategories.length === 0
  ) {
    return 'unknown'
  }

  if (
    categoriesOverlap(
      dimension,
      requestedCategories,
      documentCategories
    )
  ) {
    return 'compatible'
  }

  return 'incompatible'

}


// ==========================================
// ANALYSE DE COMPATIBILITÉ
// ==========================================

export function evaluateDocumentCompatibility(
  requestCategories,
  documentCategories
) {

  const request = normalizeCategories(
    requestCategories
  )

  const document = normalizeCategories(
    documentCategories
  )

  const dimensions = {}

  const conflicts = []
  const matches = []

  for (const dimension of DIMENSIONS) {

    const status = evaluateDimension(
      dimension,
      request[dimension],
      document[dimension]
    )

    dimensions[dimension] = {

      status,

      requested:
        request[dimension],

      documented:
        document[dimension]

    }

    if (status === 'incompatible') {
      conflicts.push(dimension)
    }

    if (status === 'compatible') {
      matches.push(dimension)
    }

  }

  let status = 'unknown'

  if (conflicts.length > 0) {

    status = 'incompatible'

  } else if (matches.length > 0) {

    status = 'compatible'

  }

  return {
    status,
    dimensions,
    conflicts,
    matches
  }

}


// ==========================================
// ANALYSE DE PLUSIEURS DOCUMENTS
// ==========================================

export function analyzeDocumentCompatibility(
  searchQuery,
  documents = [],
  options = {}
) {

  if (
    typeof searchQuery !== 'string' ||
    !searchQuery.trim()
  ) {
    throw new Error(
      'Requête documentaire invalide.'
    )
  }

  if (!Array.isArray(documents)) {
    throw new Error(
      'Les documents doivent être un tableau.'
    )
  }

  // Les catégories confirmées sont distinctes
  // des simples indices textuels.

  const requestCategories =
    normalizeCategories(
      options.requestCategories
    )

  const requestHints =
    extractRequestHints(searchQuery)

  const results = documents.map(
    (document, index) => {

      const documentCategories =
        normalizeCategories(
          document.metadata?.compatibilityCategories
        )

      const hints =
        extractDocumentHints(document)

      const compatibility =
        evaluateDocumentCompatibility(
          requestCategories,
          documentCategories
        )

      return {
        index,
        document,
        categories: documentCategories,
        hints,
        ...compatibility
      }

    }
  )

  const compatible = results.filter(
    result => result.status === 'compatible'
  )

  const incompatible = results.filter(
    result => result.status === 'incompatible'
  )

  const unknown = results.filter(
    result => result.status === 'unknown'
  )

  // Conserver l'ordre documentaire initial.
  // Ne retirer que les incompatibilités établies
  // à partir des catégories structurées.

  const retainedDocuments = results
    .filter(result =>
      result.status !== 'incompatible'
    )
    .map(result => result.document)

  const excludedDocuments = incompatible
    .map(result => result.document)

  return {
    requestCategories,
    requestHints,
    results,
    compatible,
    incompatible,
    unknown,
    retainedDocuments,
    excludedDocuments
  }

}


// ==========================================
// IDENTIFICATION DES CATÉGORIES DISPONIBLES
// ==========================================

export function collectAvailableCategories(
  documents = []
) {

  if (!Array.isArray(documents)) {
    throw new Error(
      'Les documents doivent être un tableau.'
    )
  }

  const categories = {}

  for (const dimension of DIMENSIONS) {
    categories[dimension] = new Set()
  }

  for (const document of documents) {

    const confirmedCategories =
      normalizeCategories(
        document.metadata?.compatibilityCategories
      )

    for (const dimension of DIMENSIONS) {

      for (
        const category of
        confirmedCategories[dimension]
      ) {

        categories[dimension].add(category)

      }

    }

  }

  return Object.fromEntries(
    DIMENSIONS.map(dimension => [
      dimension,
      [...categories[dimension]]
    ])
  )

}


// ==========================================
// V2 - CONFIRMATION DES CATÉGORIES
// ==========================================

const DOCUMENT_CONFIRMATION_RULES = [

  // ========================================
  // REPORT D'ADMISSION
  // ========================================

  {
    id: 'admission-deferral-url-en',
    dimension: 'documentScope',
    category: 'admissionDeferral',
    source: 'url',
    pattern: /^\/study\/undergraduate-studies\/applied\/deferrals\/?$/
  },

  {
    id: 'admission-deferral-form',
    dimension: 'documentScope',
    category: 'admissionDeferral',
    source: 'url',
    pattern: /^\/en\/utilities\/multiform\/recruitment-international\/deferral-request-form\/?$/
  },

  {
    id: 'admission-deferral-title-fr',
    dimension: 'documentScope',
    category: 'admissionDeferral',
    source: 'title',
    pattern: /^report (d admission|de l admission|de votre admission)$/
  },

  {
    id: 'admission-deferral-title-en',
    dimension: 'documentScope',
    category: 'admissionDeferral',
    source: 'title',
    pattern: /^(deferrals|admission deferral|deferral request form|deferring your offer of admission)$/
  },


  // ========================================
  // CHANGEMENT DE PROGRAMME
  // ========================================

  {
    id: 'program-change-title-fr',
    dimension: 'documentScope',
    category: 'programChange',
    source: 'title',
    pattern: /^changement de programme$/
  },

  {
    id: 'program-change-title-en',
    dimension: 'documentScope',
    category: 'programChange',
    source: 'title',
    pattern: /^(program change|change of program)$/
  },


  // ========================================
  // ADMISSION INITIALE
  // ========================================

  {
    id: 'undergraduate-prerequisites-url',
    dimension: 'documentScope',
    category: 'initialAdmission',
    source: 'url',
    pattern: /^\/study\/undergraduate-studies\/program-prerequisites\/?$/
  },

  {
    id: 'undergraduate-prerequisites-level',
    dimension: 'studyLevel',
    category: 'undergraduate',
    source: 'url',
    pattern: /^\/study\/undergraduate-studies\/program-prerequisites\/?$/
  },


  // ========================================
  // BOURSES DE PREMIER CYCLE
  // ========================================

  {
    id: 'undergraduate-scholarships-title-fr',
    dimension: 'studyLevel',
    category: 'undergraduate',
    source: 'title',
    pattern: /^bourses( d etudes)? (du|de) premier cycle$/
  },

  {
    id: 'undergraduate-scholarships-title-en',
    dimension: 'studyLevel',
    category: 'undergraduate',
    source: 'title',
    pattern: /^undergraduate scholarships( and bursaries)?( prior years)?$/
  },


  // ========================================
  // BOURSES DES ÉTUDES SUPÉRIEURES
  // ========================================

  {
    id: 'graduate-scholarships-title-fr',
    dimension: 'studyLevel',
    category: 'graduate',
    source: 'title',
    pattern: /^bourses( d etudes)? (aux|des|pour les) etudes superieures$/
  },

  {
    id: 'graduate-scholarships-title-en',
    dimension: 'studyLevel',
    category: 'graduate',
    source: 'title',
    pattern: /^graduate scholarships( and awards)?$/
  },


  // ========================================
  // DROITS DE SCOLARITÉ
  // ========================================

  {
    id: 'domestic-tuition-outside-ontario',
    dimension: 'tuitionStatus',
    category: 'domestic',
    source: 'url',
    pattern: /^\/study\/fees-financial-support\/university-fees\/tuition-canadians-outside-ontario\/?$/
  },

  {
    id: 'domestic-tuition-title-en',
    dimension: 'tuitionStatus',
    category: 'domestic',
    source: 'title',
    pattern: /^tuition fees canadian citizens residing (in|outside) ontario$/
  },

  {
    id: 'international-tuition-title-en',
    dimension: 'tuitionStatus',
    category: 'international',
    source: 'title',
    pattern: /^tuition fees( for)? international students$/
  },

  {
    id: 'international-tuition-title-fr',
    dimension: 'tuitionStatus',
    category: 'international',
    source: 'title',
    pattern: /^(droits|frais) de scolarite (des|pour les) etudiants internationaux$/
  }

]


// ==========================================
// NORMALISATION DU TITRE DOCUMENTAIRE
// ==========================================

function normalizeConfirmationTitle(value) {

  if (typeof value !== 'string') {
    return ''
  }

  // Retirer le suffixe du site universitaire.
  // Exemple : Deferrals | Study

  const title = value.split('|')[0]

  return normalizeText(title)

}


// ==========================================
// EXTRACTION DU CHEMIN URL OFFICIEL
// ==========================================

function extractOfficialDocumentPath(value) {

  if (
    typeof value !== 'string' ||
    !value.trim()
  ) {
    return ''
  }

  try {

    const url = new URL(value)

    if (
      !['https:', 'http:'].includes(url.protocol)
    ) {
      return ''
    }

    const hostname = url.hostname.toLowerCase()

    const officialDomain =
      hostname === 'uottawa.ca' ||
      hostname.endsWith('.uottawa.ca')

    if (!officialDomain) {
      return ''
    }

    return decodeURIComponent(url.pathname)
      .toLowerCase()
      .replace(/\/+/g, '/')
      .replace(/\/+$/, '')

  } catch {

    return ''

  }

}


// ==========================================
// CRÉATION DES PREUVES DOCUMENTAIRES
// ==========================================

function createDocumentEvidence(
  dimension,
  category,
  source,
  rule,
  value
) {

  return {
    dimension,
    category,
    source,
    rule,
    value
  }

}


// ==========================================
// CONFIRMATION DES CATÉGORIES
// ==========================================

export function confirmDocumentCategories(
  document = {}
) {

  const metadata = document?.metadata || {}

  const title = normalizeConfirmationTitle(
    metadata.source ||
    metadata.title ||
    document?.source ||
    document?.title ||
    ''
  )

  const url = extractOfficialDocumentPath(
    metadata.url ||
    document?.url ||
    ''
  )

  const hints = extractDocumentHints(
    document || {}
  )

  const declaredCategories = normalizeCategories(
    metadata.compatibilityCategories || {}
  )

  const categories = {}
  const evidence = {}
  const ambiguousDimensions = []

  // Initialiser toutes les dimensions.

  for (const dimension of DIMENSIONS) {

    categories[dimension] = []
    evidence[dimension] = []

  }


  // ========================================
  // MÉTADONNÉES STRUCTURÉES
  // ========================================

  for (const dimension of DIMENSIONS) {

    for (
      const category of
      declaredCategories[dimension]
    ) {

      evidence[dimension].push(
        createDocumentEvidence(
          dimension,
          category,
          'metadata',
          'structured-category',
          category
        )
      )

    }

  }


  // ========================================
  // APPLICATION DES RÈGLES
  // ========================================

  // Les règles automatiques nécessitent
  // une URL provenant du domaine universitaire.

  if (url) {

    for (const rule of DOCUMENT_CONFIRMATION_RULES) {

      const value =
        rule.source === 'url'
          ? url
          : title

      if (
        !value ||
        !rule.pattern.test(value)
      ) {
        continue
      }

      evidence[rule.dimension].push(
        createDocumentEvidence(
          rule.dimension,
          rule.category,
          rule.source,
          rule.id,
          value
        )
      )

    }

  }


  // ========================================
  // VALIDATION DES PREUVES — V2.1
  // ========================================

  for (const dimension of DIMENSIONS) {

    const declared =
      declaredCategories[dimension]

    const inferred = [
      ...new Set(
        evidence[dimension]
          .filter(item =>
            item.source !== 'metadata'
          )
          .map(item =>
            item.category
          )
      )
    ]


    // ======================================
    // 1. CONTRADICTIONS AUTOMATIQUES
    // ======================================

    // Plusieurs catégories automatiques
    // distinctes rendent la dimension ambiguë.
    //
    // Une métadonnée correspondante ne doit pas
    // masquer une contradiction entre les preuves.

    if (inferred.length > 1) {

      ambiguousDimensions.push(dimension)

      continue

    }


    // ======================================
    // 2. COHÉRENCE AVEC LES MÉTADONNÉES
    // ======================================

    if (
      declared.length > 0 &&
      inferred.length > 0
    ) {

      const allInferredCategoriesCompatible =
        inferred.every(category => {

          const comparison =
            evaluateDocumentCompatibility(
              { [dimension]: declared },
              { [dimension]: [category] }
            )

          return (
            comparison.dimensions[dimension].status ===
            'compatible'
          )

        })

      if (!allInferredCategoriesCompatible) {

        ambiguousDimensions.push(dimension)

        continue

      }

    }


    // ======================================
    // 3. CONSERVATION DES MÉTADONNÉES
    // ======================================

    // Plusieurs catégories explicitement
    // déclarées peuvent être légitimes.

    if (declared.length > 0) {

      categories[dimension] = [...declared]

      continue

    }


    // ======================================
    // 4. CONSERVATION DES CATÉGORIES
    // AUTOMATIQUES
    // ======================================

    categories[dimension] = inferred

  }


  // ========================================
  // RÉSULTAT FINAL
  // ========================================

  return {

    categories,

    evidence,

    hints,

    ambiguousDimensions,

    contextualEvidence:
      extractContextualDocumentEvidence(document)

  }

}


// ==========================================
// V2.3 - CONFIRMATION CONTEXTUALISÉE
// ==========================================

const CONTEXTUAL_PROVINCES = {

  quebec: ['quebec'],

  ontario: ['ontario'],

  alberta: ['alberta'],

  britishColumbia: [
    'colombie britannique',
    'british columbia'
  ],

  manitoba: ['manitoba'],

  saskatchewan: ['saskatchewan'],

  newBrunswick: [
    'nouveau brunswick',
    'new brunswick'
  ],

  novaScotia: [
    'nouvelle ecosse',
    'nova scotia'
  ],

  princeEdwardIsland: [
    'ile du prince edouard',
    'prince edward island'
  ],

  newfoundlandAndLabrador: [
    'terre neuve et labrador',
    'newfoundland and labrador'
  ],

  yukon: ['yukon'],

  northwestTerritories: [
    'territoires du nord ouest',
    'northwest territories'
  ],

  nunavut: ['nunavut']

}


// ==========================================
// CONSTRUCTION DES EXPRESSIONS PROVINCIALES
// ==========================================

const PROVINCE_ALTERNATIVES = Object.values(
  CONTEXTUAL_PROVINCES
)
  .flat()
  .sort((a, b) => b.length - a.length)
  .join('|')

const PROVINCE_EXPRESSION =
  `(?:${PROVINCE_ALTERNATIVES})`

// V2.3 : nouvelles prépositions françaises
// et anglaises.

const PROVINCE_PREPOSITION =
  `(?:dans la province de|dans la province du|` +
  `dans les|dans le|de la|de l|a l|` +
  `au|aux|en|a|du|des|de|from|in|within)`

// V2.3 : prise en charge des énumérations
// dont les virgules sont supprimées pendant
// la normalisation.

const PROVINCE_LIST =
  `${PROVINCE_EXPRESSION}` +
  `(?:(?: et | and | ou | or | )` +
  `(?:${PROVINCE_PREPOSITION} )?` +
  `${PROVINCE_EXPRESSION})*`


// ==========================================
// RÈGLES CONTEXTUELLES BILINGUES
// ==========================================

const SECONDARY_PROVINCE_RULES = [

  // ========================================
  // FRANÇAIS
  // ========================================

  {
    id: 'secondary-education-location-fr',

    pattern: new RegExp(
      `\\b(?:etudes secondaires|scolarite secondaire) ` +
      `(?:effectuees?|terminees?|completees?|suivies?) ` +
      `${PROVINCE_PREPOSITION} ` +
      `(${PROVINCE_LIST})\\b`,
      'g'
    )
  },

  // V2.3 : formulation grammaticale inversée.
  //
  // Exemple :
  // Candidats ayant effectué leurs études
  // secondaires au Québec.

  {
    id: 'secondary-education-completed-fr',

    pattern: new RegExp(
      `\\b(?:effectue|termine|complete|suivi) ` +
      `(?:leurs?|ses|vos|mes|nos|les|des) ` +
      `(?:etudes secondaires|scolarite secondaire) ` +
      `${PROVINCE_PREPOSITION} ` +
      `(${PROVINCE_LIST})\\b`,
      'g'
    )
  },

  {
    id: 'secondary-school-location-fr',

    pattern: new RegExp(
      `\\b(?:ecoles? secondaires?|etablissements? secondaires?) ` +
      `${PROVINCE_PREPOSITION} ` +
      `(${PROVINCE_LIST})\\b`,
      'g'
    )
  },

  {
    id: 'admission-secondary-students-fr',

    pattern: new RegExp(
      `\\b(?:conditions|exigences|criteres) d admission ` +
      `(?:pour|des) ` +
      `(?:les )?` +
      `(?:eleves|diplomes|candidats) ` +
      `(?:du secondaire|des ecoles secondaires) ` +
      `${PROVINCE_PREPOSITION} ` +
      `(${PROVINCE_LIST})\\b`,
      'g'
    )
  },


  // ========================================
  // ANGLAIS
  // ========================================

  {
    id: 'secondary-education-location-en',

    pattern: new RegExp(
      `\\b(?:secondary education|high school education|secondary studies) ` +
      `(?:completed|undertaken|obtained) ` +
      `(?:in|within) ` +
      `(${PROVINCE_LIST})\\b`,
      'g'
    )
  },

  {
    id: 'secondary-school-location-en',

    pattern: new RegExp(
      `\\b(?:high schools?|secondary schools?) ` +
      `(?:in|from) ` +
      `(${PROVINCE_LIST})\\b`,
      'g'
    )
  },

  // V2.3 : le contexte d'admission peut
  // provenir du titre ou du passage.
  //
  // Exemple :
  // Ontario high school students.

  {
    id: 'admission-secondary-students-en',

    pattern: new RegExp(
      `\\b(${PROVINCE_LIST}) ` +
      `(?:high school|secondary school) ` +
      `(?:students?|graduates?|applicants?)\\b`,
      'g'
    )
  }

]


// ==========================================
// CONTEXTE D'ADMISSION
// ==========================================

const ADMISSION_CONTEXT_RULES = [

  /\bconditions? d admission\b/,

  /\bexigences? d admission\b/,

  /\bcriteres? d admission\b/,

  /\badmission requirements?\b/,

  /\badmission criteria\b/,

  /\bprerequis\b/,

  /\bprerequisites?\b/

]


// ==========================================
// CONDITIONS CONCRÈTES D'ADMISSION
// ==========================================

const ADMISSION_REQUIREMENT_RULES = [

  // V2.3 : accepter les verbes intermédiaires.
  //
  // Exemple :
  // La moyenne minimale d'admission est de 85 %.

  {
    id: 'minimum-admission-average-fr',

    pattern:
      /\bmoyenne (?:minimale|minimum) (?:d admission )?(?:(?:est|sera|doit etre) )?(?:de )?\d{1,3}\b/
  },

  {
    id: 'minimum-admission-average-en',

    pattern:
      /\bminimum (?:admission )?average (?:(?:is|must be|of) )?\d{1,3}\b/
  },

  {
    id: 'required-secondary-diploma-fr',

    pattern:
      /\b(?:devez|doivent) (?:avoir obtenu|obtenir|detenir) (?:un|le) diplome d etudes secondaires\b/
  },

  {
    id: 'required-secondary-diploma-en',

    pattern:
      /\bmust (?:have|hold|obtain) (?:a|the) (?:high school|secondary school) diploma\b/
  },

  {
    id: 'required-courses-fr',

    pattern:
      /\bcours (?:prealables|prerequis|obligatoires) (?:pour|a) l admission\b/
  },

  {
    id: 'required-courses-en',

    pattern:
      /\b(?:required|prerequisite) courses for admission\b/
  }

]


// ==========================================
// CONTEXTES PARTICULIERS
// ==========================================

const SPECIAL_ADMISSION_CONTEXT_RULES = [

  // ========================================
  // REPORT D'ADMISSION
  // ========================================

  /\breport (?:d admission|de l admission|de votre admission)\b/,

  /\badmission deferrals?\b/,

  /\bdeferring your admission\b/,

  /\bdefer your admission\b/,

  /\bdeferring your offer of admission\b/,

  /\bdeferral request\b/,


  // ========================================
  // CHANGEMENT DE PROGRAMME
  // ========================================

  /\bchangement de programme\b/,

  /\bchange of program\b/,

  /\bprogram change\b/,


  // ========================================
  // STAGES
  // ========================================

  /\bparticipation aux stages\b/,

  /\bparticipation a un stage\b/,

  // V2.3 : distinguer l'admission à un stage
  // de l'admission initiale à l'université.

  /\badmission (?:a un|au|aux|dans un|pour un) stages?\b/,

  /\bparticiper (?:a un|au|aux) stages?\b/,

  /\badmission (?:requirements? )?(?:for|to) (?:an? |the )?internships?\b/,

  /\binternships?\b/,


  // ========================================
  // RECHERCHE SUR LE TERRAIN
  // ========================================

  /\bfield research\b/,

  /\brecherche sur le terrain\b/

]


// ==========================================
// CONTEXTES NÉGATIFS OU INCERTAINS
// ==========================================

const UNCERTAIN_CONTEXT_RULES = [

  // ========================================
  // FRANÇAIS
  // ========================================

  /\bne s appliqu(?:e|ent) pas\b/,

  /\bne sont pas admissibles\b/,

  /\bnon admissibles?\b/,

  /\bnon applicables?\b/,

  /\bne concerne(?:nt)? pas\b/,

  /\bn est pas exigee?\b/,

  /\bne sont pas exigees?\b/,

  /\bnon exigees?\b/,

  /\ba l exception\b/,

  /\bsauf\b/,

  /\bexcluant\b/,


  // ========================================
  // ANGLAIS
  // ========================================

  // V2.3 : accepter les négations au pluriel
  // et certaines contractions.

  /\b(?:does|do|did) not apply\b/,

  /\b(?:doesn|don|didn) t apply\b/,

  /\bnot applicable\b/,

  /\bnot eligible\b/,

  /\bnot required\b/,

  /\bnot necessary\b/,

  /\bexcept\b/,

  /\bexcluding\b/,

  /\bunlike\b/

]


// ==========================================
// EXTRACTION DES PROVINCES D'UNE EXPRESSION
// ==========================================

function extractContextualProvinces(value) {

  const normalized = normalizeText(value)

  const provinces = []

  for (
    const [category, names] of
    Object.entries(CONTEXTUAL_PROVINCES)
  ) {

    const matched = names.some(name => {

      const pattern = new RegExp(
        `\\b${name}\\b`
      )

      return pattern.test(normalized)

    })

    if (matched) {

      provinces.push(category)

    }

  }

  return provinces

}


// ==========================================
// DÉCOUPAGE DU CONTENU — V2.3
// ==========================================

function splitContextualPassages(content) {

  if (typeof content !== 'string') {
    return []
  }

  return content

    // Uniformiser les fins de ligne.

    .replace(/\r\n?/g, '\n')

    // Préserver les séparations entre paragraphes
    // et les limites de phrases.

    .split(/\n[ \t]*\n+|[.!?;]+(?=\s|$)/u)

    // Les sauts de ligne simples à l'intérieur
    // d'une phrase deviennent des espaces.

    .map(passage =>
      passage.replace(/\s+/g, ' ')
    )

    // Normalisation linguistique.

    .map(normalizeText)

    // Éliminer les passages vides.

    .filter(Boolean)

}


// ==========================================
// VÉRIFICATION DU CONTEXTE
// ==========================================

function hasAdmissionContext(value) {

  return ADMISSION_CONTEXT_RULES.some(
    pattern => pattern.test(value)
  )

}


function hasSpecialAdmissionContext(value) {

  return SPECIAL_ADMISSION_CONTEXT_RULES.some(
    pattern => pattern.test(value)
  )

}


function hasUncertainContext(value) {

  return UNCERTAIN_CONTEXT_RULES.some(
    pattern => pattern.test(value)
  )

}


// ==========================================
// ANALYSE CONTEXTUALISÉE
// ==========================================

export function extractContextualDocumentEvidence(
  document = {}
) {

  const categories = normalizeCategories({})

  const evidence = Object.fromEntries(
    DIMENSIONS.map(dimension => [
      dimension,
      []
    ])
  )

  const metadata = document?.metadata || {}

  const title = normalizeConfirmationTitle(
    metadata.source ||
    metadata.title ||
    document?.source ||
    document?.title ||
    ''
  )

  const url = extractOfficialDocumentPath(
    metadata.url ||
    document?.url ||
    ''
  )

  const passages = splitContextualPassages(
    document?.content
  )

  const result = {

    categories,

    evidence,

    hasConcreteAdmissionRequirements: false

  }


  // ========================================
  // VALIDATION DU DOCUMENT
  // ========================================

  // Les preuves contextuelles automatiques
  // nécessitent une URL universitaire.

  if (
    !url ||
    passages.length === 0
  ) {

    return result

  }


  // ========================================
  // CONSERVATION DES PREUVES
  // ========================================

  const seenEvidence = new Set()

  function addEvidence(
    dimension,
    category,
    rule,
    value
  ) {

    const key = JSON.stringify([
      dimension,
      category,
      rule,
      value
    ])

    if (seenEvidence.has(key)) {

      return

    }

    seenEvidence.add(key)

    if (
      !categories[dimension].includes(category)
    ) {

      categories[dimension].push(category)

    }

    evidence[dimension].push({

      ...createDocumentEvidence(
        dimension,
        category,
        'content',
        rule,
        value
      ),

      confidence: 'contextual',

      // Une catégorie applicable n'est pas
      // nécessairement une catégorie exclusive.
      //
      // Une preuve contextuelle ne doit pas
      // entraîner automatiquement l'exclusion
      // d'un document.

      exclusive: false

    })

  }


  // ========================================
  // CONTEXTE DOCUMENTAIRE
  // ========================================

  const titleHasAdmissionContext =
    hasAdmissionContext(title)

  const specialDocument =
    hasSpecialAdmissionContext(title) ||

    DOCUMENT_CONFIRMATION_RULES.some(rule => {

      if (
        rule.dimension !== 'documentScope' ||
        rule.category === 'initialAdmission'
      ) {

        return false

      }

      const value =
        rule.source === 'url'
          ? url
          : title

      return rule.pattern.test(value)

    })


  // ========================================
  // ANALYSE DES PASSAGES
  // ========================================

  for (const passage of passages) {

    // Éviter les phrases négatives,
    // les exceptions et les comparaisons
    // explicitement identifiées.

    if (hasUncertainContext(passage)) {

      continue

    }

    const admissionContext =
      titleHasAdmissionContext ||
      hasAdmissionContext(passage)

    if (!admissionContext) {

      continue

    }

    if (
      specialDocument ||
      hasSpecialAdmissionContext(passage)
    ) {

      continue

    }


    // ======================================
    // PROVINCES DES ÉTUDES SECONDAIRES
    // ======================================

    for (const rule of SECONDARY_PROVINCE_RULES) {

      const matches = passage.matchAll(
        new RegExp(
          rule.pattern.source,
          rule.pattern.flags
        )
      )

      for (const match of matches) {

        const provinces =
          extractContextualProvinces(match[1])

        for (const province of provinces) {

          addEvidence(
            'secondaryProvince',
            province,
            rule.id,
            match[0]
          )

        }

      }

    }


    // ======================================
    // CONDITIONS CONCRÈTES D'ADMISSION
    // ======================================

    for (const rule of ADMISSION_REQUIREMENT_RULES) {

      const match = passage.match(rule.pattern)

      if (!match) {

        continue

      }

      result.hasConcreteAdmissionRequirements = true

      addEvidence(
        'documentScope',
        'initialAdmission',
        rule.id,
        match[0]
      )

    }

  }

  return result

}