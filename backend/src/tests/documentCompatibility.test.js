import test from 'node:test'
import assert from 'node:assert/strict'

import {
  normalizeText,
  extractDocumentHints,
  extractRequestHints,
  evaluateDocumentCompatibility,
  analyzeDocumentCompatibility,
  collectAvailableCategories,
  confirmDocumentCategories,
  extractContextualDocumentEvidence
} from '../services/documentCompatibilityService.js'

// ==========================================
// FONCTIONS UTILITAIRES
// ==========================================

function createDocument(
  source,
  content,
  compatibilityCategories = {}
) {
  return {
    content,
    metadata: {
      source,
      compatibilityCategories
    }
  }
}

function createOfficialDocument(
  source,
  content,
  path,
  compatibilityCategories = {}
) {
  return {
    content,
    metadata: {
      source,
      url: `https://www.uottawa.ca${path}`,
      compatibilityCategories
    }
  }
}

function assertNoConfirmedCategories(result) {
  assert.deepEqual(result.categories, {
    studyLevel: [],
    tuitionStatus: [],
    secondaryProvince: [],
    documentScope: []
  })
}

// ==========================================
// 1. NORMALISATION
// ==========================================

test('01 - Normalisation des accents', () => {
  assert.equal(
    normalizeText('Études supérieures au Québec'),
    'etudes superieures au quebec'
  )
})

test('02 - Normalisation des apostrophes', () => {
  assert.equal(
    normalizeText('Conditions d’admission'),
    'conditions d admission'
  )
})

test('03 - Normalisation de la ponctuation', () => {
  assert.equal(
    normalizeText('  Génie logiciel !  '),
    'genie logiciel'
  )
})

test('04 - Normalisation des valeurs invalides', () => {
  assert.equal(normalizeText(null), '')
  assert.equal(normalizeText(undefined), '')
  assert.equal(normalizeText(123), '')
})

// ==========================================
// 2. EXTRACTION DES INDICES DE LA DEMANDE
// ==========================================

test('05 - Détection du premier cycle en français', () => {
  const result = extractRequestHints(
    'Quels sont les frais au premier cycle ?'
  )

  assert.deepEqual(result.studyLevel, ['undergraduate'])
})

test('06 - Détection du premier cycle en anglais', () => {
  const result = extractRequestHints(
    'How much is undergraduate tuition?'
  )

  assert.deepEqual(result.studyLevel, ['undergraduate'])
})

test('07 - Détection du statut international', () => {
  const result = extractRequestHints(
    'Quels sont les frais pour un étudiant international ?'
  )

  assert.deepEqual(result.tuitionStatus, ['international'])
})

test('08 - Détection du statut canadien en anglais', () => {
  const result = extractRequestHints(
    'Tuition fees for domestic students'
  )

  assert.deepEqual(result.tuitionStatus, ['domestic'])
})

test('09 - Détection du Québec', () => {
  const result = extractRequestHints(
    'Mes études secondaires ont été effectuées au Québec.'
  )

  assert.deepEqual(result.secondaryProvince, ['quebec'])
})

test('10 - Détection de plusieurs provinces', () => {
  const result = extractRequestHints(
    'Conditions pour le Québec et l’Ontario'
  )

  assert.deepEqual(
    result.secondaryProvince,
    ['quebec', 'ontario']
  )
})

test('11 - Détection du report d’admission', () => {
  const result = extractRequestHints(
    'Comment demander un report d’admission ?'
  )

  assert.deepEqual(
    result.documentScope,
    ['admissionDeferral']
  )
})

test('12 - Détection de l’admission initiale', () => {
  const result = extractRequestHints(
    'Quelles sont les conditions d’admission ?'
  )

  assert.deepEqual(
    result.documentScope,
    ['initialAdmission']
  )
})

test('13 - Absence de catégories identifiables', () => {
  const result = extractRequestHints(
    'Où se trouve le bâtiment SITE ?'
  )

  assert.deepEqual(result, {
    studyLevel: [],
    tuitionStatus: [],
    secondaryProvince: [],
    documentScope: []
  })
})

// ==========================================
// 3. EXTRACTION DES INDICES DOCUMENTAIRES
// ==========================================

test('14 - Détection des catégories dans le titre', () => {
  const document = createDocument(
    'Frais internationaux au premier cycle',
    'Informations sur les frais annuels.'
  )

  const result = extractDocumentHints(document)

  assert.deepEqual(
    result.titleHints.studyLevel,
    ['undergraduate']
  )

  assert.deepEqual(
    result.titleHints.tuitionStatus,
    ['international']
  )
})

test('15 - Détection des catégories dans le contenu', () => {
  const document = createDocument(
    'Frais de scolarité',
    'Les étudiants canadiens paient des frais annuels.'
  )

  const result = extractDocumentHints(document)

  assert.deepEqual(
    result.contentHints.tuitionStatus,
    ['domestic']
  )
})

test('16 - Séparation des indices du titre et du contenu', () => {
  const document = createDocument(
    'Frais internationaux',
    'Comparaison avec les frais canadiens.'
  )

  const result = extractDocumentHints(document)

  assert.deepEqual(
    result.titleHints.tuitionStatus,
    ['international']
  )

  assert.deepEqual(
    result.contentHints.tuitionStatus,
    ['domestic']
  )
})

test('17 - Document contenant plusieurs catégories', () => {
  const document = createDocument(
    'Frais de scolarité',
    'Les étudiants canadiens et les étudiants internationaux paient des montants différents.'
  )

  const result = extractDocumentHints(document)

  assert.deepEqual(
    result.contentHints.tuitionStatus,
    ['domestic', 'international']
  )
})

// ==========================================
// 4. COMPATIBILITÉ DES CATÉGORIES
// ==========================================

test('18 - Statut international compatible', () => {
  const result = evaluateDocumentCompatibility(
    { tuitionStatus: 'international' },
    { tuitionStatus: 'international' }
  )

  assert.equal(result.status, 'compatible')

  assert.deepEqual(
    result.matches,
    ['tuitionStatus']
  )
})

test('19 - Statut canadien incompatible', () => {
  const result = evaluateDocumentCompatibility(
    { tuitionStatus: 'international' },
    { tuitionStatus: 'domestic' }
  )

  assert.equal(result.status, 'incompatible')

  assert.deepEqual(
    result.conflicts,
    ['tuitionStatus']
  )
})

test('20 - Québec compatible', () => {
  const result = evaluateDocumentCompatibility(
    { secondaryProvince: 'quebec' },
    { secondaryProvince: 'quebec' }
  )

  assert.equal(result.status, 'compatible')
})

test('21 - Ontario incompatible avec le Québec', () => {
  const result = evaluateDocumentCompatibility(
    { secondaryProvince: 'quebec' },
    { secondaryProvince: 'ontario' }
  )

  assert.equal(result.status, 'incompatible')
})

test('22 - Premier cycle incompatible avec les études supérieures', () => {
  const result = evaluateDocumentCompatibility(
    { studyLevel: 'undergraduate' },
    { studyLevel: 'graduate' }
  )

  assert.equal(result.status, 'incompatible')
})

test('23 - Maîtrise compatible avec les études supérieures', () => {
  const result = evaluateDocumentCompatibility(
    { studyLevel: 'masters' },
    { studyLevel: 'graduate' }
  )

  assert.equal(result.status, 'compatible')
})

test('24 - Doctorat compatible avec les études supérieures', () => {
  const result = evaluateDocumentCompatibility(
    { studyLevel: 'doctorate' },
    { studyLevel: 'graduate' }
  )

  assert.equal(result.status, 'compatible')
})

test('25 - Maîtrise incompatible avec le doctorat', () => {
  const result = evaluateDocumentCompatibility(
    { studyLevel: 'masters' },
    { studyLevel: 'doctorate' }
  )

  assert.equal(result.status, 'incompatible')
})

test('26 - Report incompatible avec admission initiale', () => {
  const result = evaluateDocumentCompatibility(
    { documentScope: 'initialAdmission' },
    { documentScope: 'admissionDeferral' }
  )

  assert.equal(result.status, 'incompatible')
})

test('27 - Stage incompatible avec admission initiale', () => {
  const result = evaluateDocumentCompatibility(
    { documentScope: 'initialAdmission' },
    { documentScope: 'internship' }
  )

  assert.equal(result.status, 'incompatible')
})

test('28 - Document couvrant plusieurs statuts', () => {
  const result = evaluateDocumentCompatibility(
    { tuitionStatus: 'international' },
    {
      tuitionStatus: [
        'domestic',
        'international'
      ]
    }
  )

  assert.equal(result.status, 'compatible')
})

test('29 - Catégorie inconnue dans la demande', () => {
  const result = evaluateDocumentCompatibility(
    {},
    { tuitionStatus: 'domestic' }
  )

  assert.equal(result.status, 'unknown')
})

test('30 - Catégorie inconnue dans le document', () => {
  const result = evaluateDocumentCompatibility(
    { tuitionStatus: 'international' },
    {}
  )

  assert.equal(result.status, 'unknown')
})

test('31 - Plusieurs dimensions compatibles', () => {
  const result = evaluateDocumentCompatibility(
    {
      studyLevel: 'undergraduate',
      tuitionStatus: 'international'
    },
    {
      studyLevel: 'undergraduate',
      tuitionStatus: 'international'
    }
  )

  assert.equal(result.status, 'compatible')

  assert.deepEqual(result.matches, [
    'studyLevel',
    'tuitionStatus'
  ])
})

test('32 - Une incompatibilité malgré une dimension compatible', () => {
  const result = evaluateDocumentCompatibility(
    {
      studyLevel: 'undergraduate',
      tuitionStatus: 'international'
    },
    {
      studyLevel: 'undergraduate',
      tuitionStatus: 'domestic'
    }
  )

  assert.equal(result.status, 'incompatible')

  assert.deepEqual(
    result.matches,
    ['studyLevel']
  )

  assert.deepEqual(
    result.conflicts,
    ['tuitionStatus']
  )
})

test('33 - Catégories invalides ignorées', () => {
  const result = evaluateDocumentCompatibility(
    { tuitionStatus: 'invalid' },
    { tuitionStatus: 'domestic' }
  )

  assert.equal(result.status, 'unknown')
})

// ==========================================
// 5. FILTRAGE DOCUMENTAIRE
// ==========================================

test('34 - Exclusion d’un document incompatible confirmé', () => {
  const domestic = createDocument(
    'Frais canadiens',
    'Montant annuel canadien.',
    { tuitionStatus: 'domestic' }
  )

  const international = createDocument(
    'Frais internationaux',
    'Montant annuel international.',
    { tuitionStatus: 'international' }
  )

  const result = analyzeDocumentCompatibility(
    'Quels sont les frais internationaux ?',
    [domestic, international],
    {
      requestCategories: {
        tuitionStatus: 'international'
      }
    }
  )

  assert.deepEqual(
    result.retainedDocuments,
    [international]
  )

  assert.deepEqual(
    result.excludedDocuments,
    [domestic]
  )
})

test('35 - Conservation des documents inconnus', () => {
  const document = createDocument(
    'Frais universitaires',
    'Informations générales sur les frais.'
  )

  const result = analyzeDocumentCompatibility(
    'Quels sont les frais internationaux ?',
    [document],
    {
      requestCategories: {
        tuitionStatus: 'international'
      }
    }
  )

  assert.equal(result.unknown.length, 1)

  assert.deepEqual(
    result.retainedDocuments,
    [document]
  )

  assert.equal(
    result.excludedDocuments.length,
    0
  )
})

test('36 - Les indices textuels seuls ne provoquent aucune exclusion', () => {
  const document = createDocument(
    'Frais canadiens',
    'Les étudiants canadiens paient des frais annuels.'
  )

  const result = analyzeDocumentCompatibility(
    'Quels sont les frais pour un étudiant international ?',
    [document]
  )

  assert.deepEqual(
    result.requestHints.tuitionStatus,
    ['international']
  )

  assert.deepEqual(
    result.results[0].hints.titleHints.tuitionStatus,
    ['domestic']
  )

  assert.equal(
    result.results[0].status,
    'unknown'
  )

  assert.equal(
    result.excludedDocuments.length,
    0
  )
})

test('37 - Une catégorie documentaire confirmée ne suffit pas sans précision confirmée', () => {
  const document = createDocument(
    'Frais canadiens',
    'Montant annuel.',
    { tuitionStatus: 'domestic' }
  )

  const result = analyzeDocumentCompatibility(
    'Quels sont les frais internationaux ?',
    [document]
  )

  assert.equal(
    result.results[0].status,
    'unknown'
  )

  assert.equal(
    result.retainedDocuments.length,
    1
  )
})

test('38 - Conservation de l’ordre documentaire initial', () => {
  const first = createDocument(
    'Document général',
    'Informations générales.'
  )

  const second = createDocument(
    'Ontario',
    'Conditions Ontario.',
    { secondaryProvince: 'ontario' }
  )

  const third = createDocument(
    'Québec',
    'Conditions Québec.',
    { secondaryProvince: 'quebec' }
  )

  const result = analyzeDocumentCompatibility(
    'Conditions d’admission au Québec',
    [first, second, third],
    {
      requestCategories: {
        secondaryProvince: 'quebec'
      }
    }
  )

  assert.deepEqual(
    result.retainedDocuments,
    [first, third]
  )

  assert.deepEqual(
    result.excludedDocuments,
    [second]
  )
})

test('39 - Conservation des différentes possibilités lorsque le statut est inconnu', () => {
  const domestic = createDocument(
    'Frais canadiens',
    'Montant canadien.',
    { tuitionStatus: 'domestic' }
  )

  const international = createDocument(
    'Frais internationaux',
    'Montant international.',
    { tuitionStatus: 'international' }
  )

  const result = analyzeDocumentCompatibility(
    'Combien coûtent mes études ?',
    [domestic, international]
  )

  assert.equal(result.unknown.length, 2)

  assert.deepEqual(
    result.retainedDocuments,
    [domestic, international]
  )
})

test('40 - Aucun document disponible', () => {
  const result = analyzeDocumentCompatibility(
    'Conditions d’admission',
    []
  )

  assert.deepEqual(result.results, [])
  assert.deepEqual(result.retainedDocuments, [])
  assert.deepEqual(result.excludedDocuments, [])
})

test('41 - Requête documentaire invalide', () => {
  assert.throws(
    () => analyzeDocumentCompatibility('', []),
    /Requête documentaire invalide/
  )
})

test('42 - Liste documentaire invalide', () => {
  assert.throws(
    () => analyzeDocumentCompatibility(
      'Conditions d’admission',
      null
    ),
    /Les documents doivent être un tableau/
  )
})

// ==========================================
// 6. CATÉGORIES DOCUMENTAIRES DISPONIBLES
// ==========================================

test('43 - Collecte des différents statuts disponibles', () => {
  const documents = [
    createDocument(
      'Frais canadiens',
      'Montant canadien.',
      { tuitionStatus: 'domestic' }
    ),
    createDocument(
      'Frais internationaux',
      'Montant international.',
      { tuitionStatus: 'international' }
    )
  ]

  const result = collectAvailableCategories(documents)

  assert.deepEqual(
    result.tuitionStatus,
    ['domestic', 'international']
  )
})

test('44 - Suppression des catégories dupliquées', () => {
  const documents = [
    createDocument(
      'Document 1',
      'Informations.',
      { studyLevel: 'undergraduate' }
    ),
    createDocument(
      'Document 2',
      'Informations.',
      { studyLevel: 'undergraduate' }
    )
  ]

  const result = collectAvailableCategories(documents)

  assert.deepEqual(
    result.studyLevel,
    ['undergraduate']
  )
})

test('45 - Les indices non confirmés ne sont pas collectés', () => {
  const documents = [
    createDocument(
      'Frais internationaux',
      'Les étudiants internationaux paient des frais.'
    )
  ]

  const result = collectAvailableCategories(documents)

  assert.deepEqual(result.tuitionStatus, [])
})

test('46 - Collecte sans document', () => {
  const result = collectAvailableCategories([])

  assert.deepEqual(result, {
    studyLevel: [],
    tuitionStatus: [],
    secondaryProvince: [],
    documentScope: []
  })
})

// ==========================================
// V2 - CONFIRMATION DES CATÉGORIES
// ==========================================

// ==========================================
// 7. CONFIRMATION PAR URL
// ==========================================

test('47 - Confirmation du report d’admission par URL', () => {
  const document = createOfficialDocument(
    'Informations universitaires',
    'You must meet the final admission conditions.',
    '/study/undergraduate-studies/applied/deferrals'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['admissionDeferral']
  )

  assert.deepEqual(result.ambiguousDimensions, [])

  assert.ok(
    result.evidence.documentScope.some(
      item =>
        item.source === 'url' &&
        item.rule === 'admission-deferral-url-en'
    )
  )
})

test('48 - Confirmation du formulaire de report', () => {
  const document = createOfficialDocument(
    'Request form',
    'Complete the following form.',
    '/en/utilities/multiform/recruitment-international/deferral-request-form'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['admissionDeferral']
  )
})

test('49 - Confirmation de l’admission initiale par URL', () => {
  const document = createOfficialDocument(
    'Program prerequisites',
    'Information about admission requirements.',
    '/study/undergraduate-studies/program-prerequisites'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['initialAdmission']
  )

  assert.deepEqual(
    result.categories.studyLevel,
    ['undergraduate']
  )
})

test('50 - Confirmation des frais canadiens sans confirmer la province', () => {
  const document = createOfficialDocument(
    'University fees',
    'Tuition fees for Canadian citizens residing outside Ontario.',
    '/study/fees-financial-support/university-fees/tuition-canadians-outside-ontario'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.tuitionStatus,
    ['domestic']
  )

  assert.deepEqual(
    result.categories.secondaryProvince,
    []
  )

  assert.ok(
    result.hints.contentHints.secondaryProvince.includes(
      'ontario'
    )
  )
})

test('51 - Normalisation des paramètres et fragments URL', () => {
  const document = createOfficialDocument(
    'Informations',
    'Information about your application.',
    '/study/undergraduate-studies/applied/deferrals/?utm_source=test#conditions'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['admissionDeferral']
  )
})

// ==========================================
// 8. CONFIRMATION PAR TITRE
// ==========================================

test('52 - Confirmation du report d’admission en français', () => {
  const document = createOfficialDocument(
    'Report d’admission | Études',
    'Informations sur les démarches.',
    '/test/report'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['admissionDeferral']
  )
})

test('53 - Confirmation du report d’admission en anglais', () => {
  const document = createOfficialDocument(
    'Deferrals | Study',
    'Information about your application.',
    '/test/deferrals'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['admissionDeferral']
  )
})

test('54 - Confirmation du changement de programme en français', () => {
  const document = createOfficialDocument(
    'Changement de programme | Études',
    'Informations sur la procédure.',
    '/test/changement'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['programChange']
  )
})

test('55 - Confirmation du changement de programme en anglais', () => {
  const document = createOfficialDocument(
    'Change of program | Study',
    'Information about changing your program.',
    '/test/program-change'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['programChange']
  )
})

test('56 - Confirmation des bourses de premier cycle en français', () => {
  const document = createOfficialDocument(
    'Bourses de premier cycle | Études',
    'Informations sur les bourses.',
    '/test/bourses'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.studyLevel,
    ['undergraduate']
  )
})

test('57 - Confirmation des bourses de premier cycle en anglais', () => {
  const document = createOfficialDocument(
    'Undergraduate scholarships and bursaries | Study',
    'Information about financial support.',
    '/test/scholarships'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.studyLevel,
    ['undergraduate']
  )
})

test('58 - Confirmation des bourses des études supérieures dans les deux langues', () => {
  const documents = [
    createOfficialDocument(
      'Bourses aux études supérieures | Études',
      'Informations sur les bourses.',
      '/test/bourses-superieures'
    ),
    createOfficialDocument(
      'Graduate scholarships and awards | Study',
      'Information about scholarships.',
      '/test/graduate-scholarships'
    )
  ]

  for (const document of documents) {
    const result = confirmDocumentCategories(document)

    assert.deepEqual(
      result.categories.studyLevel,
      ['graduate']
    )
  }
})

test('59 - Confirmation des frais internationaux dans les deux langues', () => {
  const documents = [
    createOfficialDocument(
      'Droits de scolarité des étudiants internationaux | Études',
      'Informations sur les droits de scolarité.',
      '/test/frais-internationaux'
    ),
    createOfficialDocument(
      'Tuition fees for international students | Study',
      'Information about tuition fees.',
      '/test/international-tuition'
    )
  ]

  for (const document of documents) {
    const result = confirmDocumentCategories(document)

    assert.deepEqual(
      result.categories.tuitionStatus,
      ['international']
    )
  }
})

// ==========================================
// 9. MÉTADONNÉES STRUCTURÉES
// ==========================================

test('60 - Conservation des catégories structurées', () => {
  const document = createDocument(
    'Informations universitaires',
    'Informations générales.',
    {
      studyLevel: 'undergraduate',
      tuitionStatus: 'international',
      secondaryProvince: 'quebec',
      documentScope: 'initialAdmission'
    }
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(result.categories, {
    studyLevel: ['undergraduate'],
    tuitionStatus: ['international'],
    secondaryProvince: ['quebec'],
    documentScope: ['initialAdmission']
  })

  assert.deepEqual(result.ambiguousDimensions, [])
})

test('61 - Conservation de plusieurs catégories structurées', () => {
  const document = createDocument(
    'Frais universitaires',
    'Comparaison des différents frais.',
    {
      tuitionStatus: [
        'domestic',
        'international',
        'domestic'
      ]
    }
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.tuitionStatus,
    ['domestic', 'international']
  )

  assert.deepEqual(result.ambiguousDimensions, [])
})

test('62 - Ignorer les catégories structurées invalides', () => {
  const document = createDocument(
    'Informations',
    'Informations générales.',
    {
      studyLevel: ['invalid', 'masters'],
      tuitionStatus: 'invalid',
      secondaryProvince: 'invalid',
      documentScope: 'invalid'
    }
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(result.categories, {
    studyLevel: ['masters'],
    tuitionStatus: [],
    secondaryProvince: [],
    documentScope: []
  })
})

// ==========================================
// 10. PRÉVENTION DES FAUX POSITIFS
// ==========================================

test('63 - Une adresse postale au Québec ne confirme pas les études secondaires', () => {
  const document = createOfficialDocument(
    'Coordonnées | Études',
    'Notre adresse postale se trouve à Gatineau, Québec.',
    '/test/contact'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.hints.contentHints.secondaryProvince,
    ['quebec']
  )

  assertNoConfirmedCategories(result)
})

test('64 - Une mention de l’Ontario ne confirme pas la province des études secondaires', () => {
  const document = createOfficialDocument(
    'Informations administratives',
    'Vous devez présenter votre demande au Centre de demande d’admission aux universités de l’Ontario.',
    '/test/application'
  )

  const result = confirmDocumentCategories(document)

  assert.ok(
    result.hints.contentHints.secondaryProvince.includes(
      'ontario'
    )
  )

  assert.deepEqual(
    result.categories.secondaryProvince,
    []
  )
})

test('65 - Une assurance pour étudiants internationaux ne confirme pas le statut applicable aux frais', () => {
  const document = createOfficialDocument(
    'Assurance maladie',
    'Les étudiants internationaux doivent vérifier leur couverture médicale.',
    '/test/insurance'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.hints.contentHints.tuitionStatus,
    ['international']
  )

  assert.deepEqual(
    result.categories.tuitionStatus,
    []
  )
})

test('66 - Une mention des études supérieures ne modifie pas le cycle confirmé', () => {
  const document = createOfficialDocument(
    'Undergraduate scholarships | Study',
    'These scholarships encourage undergraduate students to pursue graduate studies.',
    '/test/undergraduate-scholarships'
  )

  const result = confirmDocumentCategories(document)

  assert.ok(
    result.hints.contentHints.studyLevel.includes(
      'undergraduate'
    )
  )

  assert.ok(
    result.hints.contentHints.studyLevel.includes(
      'graduate'
    )
  )

  assert.deepEqual(
    result.categories.studyLevel,
    ['undergraduate']
  )
})

test('67 - Les conditions d’admission mentionnées dans un report ne changent pas sa portée', () => {
  const document = createOfficialDocument(
    'Deferrals | Study',
    'You must satisfy the admission requirements before requesting an admission deferral.',
    '/study/undergraduate-studies/applied/deferrals'
  )

  const result = confirmDocumentCategories(document)

  assert.ok(
    result.hints.contentHints.documentScope.includes(
      'initialAdmission'
    )
  )

  assert.deepEqual(
    result.categories.documentScope,
    ['admissionDeferral']
  )
})

// ==========================================
// 11. CONTRADICTIONS DOCUMENTAIRES
// ==========================================

test('68 - Contradiction entre les métadonnées et le titre', () => {
  const document = createOfficialDocument(
    'Undergraduate scholarships | Study',
    'Information about scholarships.',
    '/test/scholarships',
    {
      studyLevel: 'graduate'
    }
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.studyLevel,
    []
  )

  assert.ok(
    result.ambiguousDimensions.includes('studyLevel')
  )
})

test('69 - Contradiction entre le titre et l’URL', () => {
  const document = createOfficialDocument(
    'Change of program | Study',
    'Information about your application.',
    '/study/undergraduate-studies/applied/deferrals'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    []
  )

  assert.ok(
    result.ambiguousDimensions.includes('documentScope')
  )
})

test('70 - Contradiction partielle entre plusieurs preuves automatiques et une catégorie structurée', () => {
  const document = createOfficialDocument(
    'Change of program | Study',
    'Information about your application.',
    '/study/undergraduate-studies/applied/deferrals',
    {
      documentScope: 'admissionDeferral'
    }
  )

  const result = confirmDocumentCategories(document)

  // L’URL confirme un report.
  // Le titre confirme un changement de programme.
  // La métadonnée correspond uniquement à l’URL.
  //
  // La dimension doit rester ambiguë malgré
  // la correspondance partielle.

  assert.deepEqual(
    result.categories.documentScope,
    []
  )

  assert.ok(
    result.ambiguousDimensions.includes('documentScope')
  )
})

test('71 - Accord entre les métadonnées et les preuves automatiques', () => {
  const document = createOfficialDocument(
    'Deferrals | Study',
    'Information about deferring your admission.',
    '/study/undergraduate-studies/applied/deferrals',
    {
      documentScope: 'admissionDeferral'
    }
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.categories.documentScope,
    ['admissionDeferral']
  )

  assert.deepEqual(result.ambiguousDimensions, [])

  assert.equal(
    result.evidence.documentScope.length,
    3
  )
})

// ==========================================
// 12. VALIDATION DES URL ET DOMAINES
// ==========================================

test('72 - Refus des confirmations automatiques sur un domaine externe', () => {
  const document = {
    content: 'Information about admission deferral.',
    metadata: {
      source: 'Deferrals | Study',
      url: 'https://example.com/study/undergraduate-studies/applied/deferrals'
    }
  }

  const result = confirmDocumentCategories(document)

  assertNoConfirmedCategories(result)
})

test('73 - Refus d’un domaine imitant le domaine universitaire', () => {
  const urls = [
    'https://uottawa.ca.example.com/study/undergraduate-studies/applied/deferrals',
    'https://fakeuottawa.ca/study/undergraduate-studies/applied/deferrals'
  ]

  for (const url of urls) {
    const document = {
      content: 'Information about admission deferral.',
      metadata: {
        source: 'Deferrals | Study',
        url
      }
    }

    const result = confirmDocumentCategories(document)

    assertNoConfirmedCategories(result)
  }
})

test('74 - Refus des URL invalides et des protocoles non autorisés', () => {
  const urls = [
    '',
    'not-a-url',
    '/study/undergraduate-studies/applied/deferrals',
    'ftp://www.uottawa.ca/study/undergraduate-studies/applied/deferrals',
    'javascript:void(0)'
  ]

  for (const url of urls) {
    const document = {
      content: 'Information about admission deferral.',
      metadata: {
        source: 'Deferrals | Study',
        url
      }
    }

    const result = confirmDocumentCategories(document)

    assertNoConfirmedCategories(result)
  }
})

// ==========================================
// 13. ROBUSTESSE ET PREUVES
// ==========================================

test('75 - Robustesse face aux documents incomplets', () => {
  const documents = [
    undefined,
    null,
    {},
    { content: '' },
    { metadata: null },
    { metadata: {} },
    { content: 'Informations générales.' }
  ]

  for (const document of documents) {
    const result = confirmDocumentCategories(document)

    assertNoConfirmedCategories(result)

    assert.deepEqual(
      result.ambiguousDimensions,
      []
    )
  }
})

test('76 - Conservation des preuves et absence de modification du document', () => {
  const document = createOfficialDocument(
    'Deferrals | Study',
    'Information about admission deferral.',
    '/study/undergraduate-studies/applied/deferrals',
    {
      documentScope: 'admissionDeferral'
    }
  )

  const originalDocument = structuredClone(document)

  Object.freeze(document.metadata.compatibilityCategories)
  Object.freeze(document.metadata)
  Object.freeze(document)

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    document,
    originalDocument
  )

  assert.deepEqual(
    result.categories.documentScope,
    ['admissionDeferral']
  )

  const evidence = result.evidence.documentScope

  assert.equal(evidence.length, 3)

  assert.deepEqual(
    new Set(evidence.map(item => item.source)),
    new Set(['metadata', 'url', 'title'])
  )

  for (const item of evidence) {
    assert.equal(item.dimension, 'documentScope')
    assert.equal(item.category, 'admissionDeferral')

    assert.equal(typeof item.rule, 'string')
    assert.ok(item.rule.length > 0)

    assert.equal(typeof item.value, 'string')
    assert.ok(item.value.length > 0)
  }

  assert.deepEqual(result.ambiguousDimensions, [])
})
// ==========================================
// V2.2 - CONFIRMATION CONTEXTUALISÉE
// ==========================================


// ==========================================
// FONCTIONS UTILITAIRES V2.2
// ==========================================

function createAdmissionDocument(
  content,
  source = 'Conditions d’admission | Études'
) {

  return createOfficialDocument(
    source,
    content,
    '/test/contextual-admission'
  )

}


function assertContextualProvinces(
  content,
  expected,
  source = 'Conditions d’admission | Études'
) {

  const document = createAdmissionDocument(
    content,
    source
  )

  const result =
    extractContextualDocumentEvidence(document)

  assert.deepEqual(
    [...result.categories.secondaryProvince].sort(),
    [...expected].sort()
  )

}


function assertConcreteAdmission(
  content,
  expected,
  source = 'Conditions d’admission | Études'
) {

  const document = createAdmissionDocument(
    content,
    source
  )

  const result =
    extractContextualDocumentEvidence(document)

  assert.equal(
    result.hasConcreteAdmissionRequirements,
    expected
  )

  assert.deepEqual(
    result.categories.documentScope,
    expected ? ['initialAdmission'] : []
  )

}


function assertNoContextualCategories(result) {

  assert.deepEqual(result.categories, {
    studyLevel: [],
    tuitionStatus: [],
    secondaryProvince: [],
    documentScope: []
  })

  assert.deepEqual(result.evidence, {
    studyLevel: [],
    tuitionStatus: [],
    secondaryProvince: [],
    documentScope: []
  })

  assert.equal(
    result.hasConcreteAdmissionRequirements,
    false
  )

}


// ==========================================
// 14. PROVINCES - FRANÇAIS
// ==========================================

test('77 - Études secondaires effectuées au Québec', () => {

  assertContextualProvinces(
    'Études secondaires effectuées au Québec.',
    ['quebec']
  )

})


test('78 - Études secondaires terminées en Ontario', () => {

  assertContextualProvinces(
    'Études secondaires terminées en Ontario.',
    ['ontario']
  )

})


test('79 - Écoles secondaires du Québec', () => {

  assertContextualProvinces(
    'Les élèves des écoles secondaires du Québec doivent satisfaire aux exigences du programme.',
    ['quebec']
  )

})


test('80 - Études secondaires dans une formulation grammaticale inversée', () => {

  assertContextualProvinces(
    'Les candidats ayant effectué leurs études secondaires au Québec doivent satisfaire aux exigences du programme.',
    ['quebec']
  )

})


test('81 - Conditions d’admission pour les élèves du secondaire de l’Ontario', () => {

  assertContextualProvinces(
    'Conditions d’admission pour les élèves du secondaire de l’Ontario.',
    ['ontario'],
    'Informations universitaires'
  )

})


// ==========================================
// 15. PROVINCES - ANGLAIS
// ==========================================

test('82 - Secondary education completed in Quebec', () => {

  assertContextualProvinces(
    'Secondary education completed in Quebec.',
    ['quebec'],
    'Admission requirements | Study'
  )

})


test('83 - High school education completed in Ontario', () => {

  assertContextualProvinces(
    'High school education completed in Ontario.',
    ['ontario'],
    'Admission requirements | Study'
  )

})


test('84 - Admission requirements for Ontario high school students', () => {

  assertContextualProvinces(
    'Admission requirements for Ontario high school students.',
    ['ontario'],
    'University information'
  )

})


test('85 - Students from secondary schools in Quebec', () => {

  assertContextualProvinces(
    'Students from secondary schools in Quebec must meet the program requirements.',
    ['quebec'],
    'Admission requirements | Study'
  )

})


test('86 - Ontario high school students avec contexte dans le titre', () => {

  assertContextualProvinces(
    'Ontario high school students must meet the following requirements.',
    ['ontario'],
    'Admission requirements | Study'
  )

})


// ==========================================
// 16. COUVERTURE DES PROVINCES ET TERRITOIRES
// ==========================================

test('87 - Provinces de l’Ouest canadien en français', () => {

  const cases = [
    ['en Alberta', 'alberta'],
    ['en Colombie-Britannique', 'britishColumbia'],
    ['au Manitoba', 'manitoba'],
    ['en Saskatchewan', 'saskatchewan']
  ]

  for (const [location, category] of cases) {

    assertContextualProvinces(
      `Études secondaires effectuées ${location}.`,
      [category]
    )

  }

})


test('88 - Provinces de l’Atlantique en français', () => {

  const cases = [
    ['au Nouveau-Brunswick', 'newBrunswick'],
    ['en Nouvelle-Écosse', 'novaScotia'],
    ['à l’Île-du-Prince-Édouard', 'princeEdwardIsland'],
    ['à Terre-Neuve-et-Labrador', 'newfoundlandAndLabrador']
  ]

  for (const [location, category] of cases) {

    assertContextualProvinces(
      `Études secondaires effectuées ${location}.`,
      [category]
    )

  }

})


test('89 - Territoires canadiens en français', () => {

  const cases = [
    ['au Yukon', 'yukon'],
    ['dans les Territoires du Nord-Ouest', 'northwestTerritories'],
    ['au Nunavut', 'nunavut']
  ]

  for (const [location, category] of cases) {

    assertContextualProvinces(
      `Études secondaires effectuées ${location}.`,
      [category]
    )

  }

})


test('90 - Les 13 provinces et territoires en anglais', () => {

  const cases = [
    ['Quebec', 'quebec'],
    ['Ontario', 'ontario'],
    ['Alberta', 'alberta'],
    ['British Columbia', 'britishColumbia'],
    ['Manitoba', 'manitoba'],
    ['Saskatchewan', 'saskatchewan'],
    ['New Brunswick', 'newBrunswick'],
    ['Nova Scotia', 'novaScotia'],
    ['Prince Edward Island', 'princeEdwardIsland'],
    ['Newfoundland and Labrador', 'newfoundlandAndLabrador'],
    ['Yukon', 'yukon'],
    ['Northwest Territories', 'northwestTerritories'],
    ['Nunavut', 'nunavut']
  ]

  for (const [location, category] of cases) {

    assertContextualProvinces(
      `Secondary education completed in ${location}.`,
      [category],
      'Admission requirements | Study'
    )

  }

})


// ==========================================
// 17. DOCUMENTS MULTIPROVINCES
// ==========================================

test('91 - Québec et Ontario dans une même expression française', () => {

  assertContextualProvinces(
    'Études secondaires effectuées au Québec et en Ontario.',
    ['quebec', 'ontario']
  )

})


test('92 - Quebec and Ontario dans une même expression anglaise', () => {

  assertContextualProvinces(
    'Admission requirements for Quebec and Ontario high school students.',
    ['quebec', 'ontario'],
    'Admission requirements | Study'
  )

})


test('93 - Plusieurs provinces dans des phrases distinctes', () => {

  assertContextualProvinces(
    'Études secondaires effectuées au Québec. Études secondaires effectuées en Ontario.',
    ['quebec', 'ontario']
  )

})


test('94 - Énumération de trois provinces avec ponctuation', () => {

  assertContextualProvinces(
    'Secondary education completed in Quebec, Ontario and Alberta.',
    ['quebec', 'ontario', 'alberta'],
    'Admission requirements | Study'
  )

})


// ==========================================
// 18. CONDITIONS CONCRÈTES D’ADMISSION
// ==========================================

test('95 - Moyenne minimale d’admission en français', () => {

  assertConcreteAdmission(
    'Moyenne minimale d’admission de 85 %.',
    true
  )

})


test('96 - Moyenne minimale avec verbe intermédiaire', () => {

  assertConcreteAdmission(
    'La moyenne minimale d’admission est de 85 %.',
    true
  )

})


test('97 - Minimum admission average en anglais', () => {

  assertConcreteAdmission(
    'Minimum admission average of 85%.',
    true,
    'Admission requirements | Study'
  )

})


test('98 - Diplôme d’études secondaires obligatoire', () => {

  assertConcreteAdmission(
    'Vous devez avoir obtenu un diplôme d’études secondaires.',
    true
  )

})


test('99 - High school diploma required', () => {

  assertConcreteAdmission(
    'Applicants must hold a high school diploma.',
    true,
    'Admission requirements | Study'
  )

})


test('100 - Cours préalables dans les deux langues', () => {

  assertConcreteAdmission(
    'Cours préalables pour l’admission.',
    true
  )

  assertConcreteAdmission(
    'Required courses for admission.',
    true,
    'Admission requirements | Study'
  )

})


// ==========================================
// 19. PRÉVENTION DES FAUX POSITIFS
// ==========================================

test('101 - Adresse postale dans un document d’admission', () => {

  assertContextualProvinces(
    'Notre adresse postale se trouve à Gatineau, Québec.',
    []
  )

})


test('102 - Résidence en Ontario sans information scolaire', () => {

  assertContextualProvinces(
    'Les étudiants résidant en Ontario peuvent communiquer avec notre service.',
    []
  )

})


test('103 - École secondaire mentionnée sans contexte d’admission', () => {

  assertContextualProvinces(
    'Notre équipe organise des visites dans les écoles secondaires du Québec.',
    [],
    'Activités communautaires'
  )

})


test('104 - Description de programme sans condition concrète', () => {

  assertConcreteAdmission(
    'Le programme de génie logiciel permet de développer des compétences en programmation et en conception.',
    false,
    'Génie logiciel | Études'
  )

})


test('105 - Conditions concrètes mentionnées dans une page de report', () => {

  const document = createOfficialDocument(
    'Deferrals | Study',
    'Admission requirements include a minimum admission average of 85%.',
    '/study/undergraduate-studies/applied/deferrals'
  )

  const result =
    extractContextualDocumentEvidence(document)

  assertNoContextualCategories(result)

})


test('106 - Conditions d’admission à un stage', () => {

  const document = createOfficialDocument(
    'Conditions d’admission à un stage',
    'La moyenne minimale d’admission de 80 % est exigée pour participer au stage.',
    '/test/stage'
  )

  const result =
    extractContextualDocumentEvidence(document)

  assertNoContextualCategories(result)

})


// ==========================================
// 20. NÉGATIONS ET EXCEPTIONS
// ==========================================

test('107 - Condition non applicable aux élèves du Québec', () => {

  assertContextualProvinces(
    'Cette condition ne s’applique pas aux élèves des écoles secondaires du Québec.',
    []
  )

})


test('108 - Exception concernant les élèves de l’Ontario', () => {

  assertContextualProvinces(
    'Tous les candidats sont concernés sauf les élèves des écoles secondaires de l’Ontario.',
    []
  )

})


test('109 - Négation anglaise explicite', () => {

  assertContextualProvinces(
    'These admission requirements do not apply to students from high schools in Quebec.',
    [],
    'Admission requirements | Study'
  )

})


test('110 - Une moyenne non exigée ne constitue pas une condition concrète', () => {

  assertConcreteAdmission(
    'A minimum admission average of 85% is not required.',
    false,
    'Admission requirements | Study'
  )

})


// ==========================================
// 21. SÉPARATION DES NIVEAUX DE PREUVE
// ==========================================

test('111 - Une province contextuelle ne devient pas une catégorie confirmée', () => {

  const document = createAdmissionDocument(
    'Études secondaires effectuées au Québec.'
  )

  const result = confirmDocumentCategories(document)

  assert.deepEqual(
    result.contextualEvidence.categories.secondaryProvince,
    ['quebec']
  )

  assert.deepEqual(
    result.categories.secondaryProvince,
    []
  )

  assert.deepEqual(
    result.evidence.secondaryProvince,
    []
  )

})


test('112 - Une preuve contextuelle reste non exclusive', () => {

  const document = createAdmissionDocument(
    'Études secondaires effectuées au Québec.'
  )

  const result =
    extractContextualDocumentEvidence(document)

  const evidence = result.evidence.secondaryProvince

  assert.ok(evidence.length > 0)

  for (const item of evidence) {

    assert.equal(item.source, 'content')

    assert.equal(item.confidence, 'contextual')

    assert.equal(item.exclusive, false)

  }

})


test('113 - Une preuve contextuelle seule ne provoque aucune exclusion', () => {

  const document = createAdmissionDocument(
    'Études secondaires effectuées en Ontario.'
  )

  const confirmation =
    confirmDocumentCategories(document)

  assert.deepEqual(
    confirmation.contextualEvidence.categories.secondaryProvince,
    ['ontario']
  )

  const result = analyzeDocumentCompatibility(
    'Conditions d’admission pour le Québec',
    [document],
    {
      requestCategories: {
        secondaryProvince: 'quebec'
      }
    }
  )

  assert.deepEqual(
    result.retainedDocuments,
    [document]
  )

  assert.deepEqual(
    result.excludedDocuments,
    []
  )

})


// ==========================================
// 22. ROBUSTESSE ET CONSERVATION DES PREUVES
// ==========================================

test('114 - Robustesse des preuves contextuelles et validation des URL', () => {

  const documents = [
    undefined,
    null,
    {},
    { content: null },
    { content: 123 },
    { metadata: null },
    {
      content: 'Études secondaires effectuées au Québec.',
      metadata: {
        source: 'Conditions d’admission',
        url: 'https://example.com/admission'
      }
    },
    {
      content: 'Études secondaires effectuées au Québec.',
      metadata: {
        source: 'Conditions d’admission',
        url: 'https://uottawa.ca.example.com/admission'
      }
    },
    {
      content: 'Études secondaires effectuées au Québec.',
      metadata: {
        source: 'Conditions d’admission',
        url: 'ftp://www.uottawa.ca/admission'
      }
    }
  ]

  for (const document of documents) {

    const result =
      extractContextualDocumentEvidence(document)

    assertNoContextualCategories(result)

  }

})


test('115 - Conservation du document et déduplication des preuves contextuelles', () => {

  const document = createAdmissionDocument(
    'Études secondaires effectuées au Québec. Études secondaires effectuées au Québec.'
  )

  const originalDocument = structuredClone(document)

  Object.freeze(document.metadata.compatibilityCategories)
  Object.freeze(document.metadata)
  Object.freeze(document)

  const result =
    extractContextualDocumentEvidence(document)

  assert.deepEqual(
    document,
    originalDocument
  )

  assert.deepEqual(
    result.categories.secondaryProvince,
    ['quebec']
  )

  const evidence = result.evidence.secondaryProvince

  assert.equal(evidence.length, 1)

  for (const item of evidence) {

    assert.equal(
      item.dimension,
      'secondaryProvince'
    )

    assert.equal(item.category, 'quebec')

    assert.equal(item.source, 'content')

    assert.equal(item.confidence, 'contextual')

    assert.equal(item.exclusive, false)

    assert.equal(typeof item.rule, 'string')

    assert.ok(item.rule.length > 0)

    assert.equal(typeof item.value, 'string')

    assert.ok(item.value.length > 0)

  }

  assert.deepEqual(
    extractContextualDocumentEvidence(document),
    result
  )

})


test('116 - Détection préservée lorsque le texte contient des sauts de ligne', () => {

  assertContextualProvinces(
    'Études secondaires\n effectuées au Québec.',
    ['quebec']
  )

  assertContextualProvinces(
    'Secondary education\n completed in Ontario.',
    ['ontario'],
    'Admission requirements | Study'
  )

})