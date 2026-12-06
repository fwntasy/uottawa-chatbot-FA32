
const SRC = {
  walks: 'https://www.uottawa.ca/vie-campus/sante-mieux-etre/reunions-en-mouvement',
  fss: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-des-sciences-sociales',
  vanier: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-vanier',
  simard: 'https://www.uottawa.ca/about-us/sites/g/files/bhrskd336/files/2026-02/Elevator%20Closure%20in%20Simard.pdf',
  mnt: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-montpetit-mnt',
  crx: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/carrefour-des-apprentissages'
}

export const indoorRoutes = [
  { from: 'MRT', to: 'UCU', type: 'passerelle', fromLevel: '0', toLevel: '0', fromCorridor: '013', toCorridor: '022B' },
  { from: 'MRT', to: 'UCU', type: 'passerelle', fromLevel: '2', toLevel: '2', fromCorridor: '202C', toCorridor: '221' },
  { from: 'MRT', to: 'PRZ', type: 'passerelle', fromLevel: '2', toLevel: '3', toCorridor: '323' },

  { from: 'UCU', to: 'MNT', type: 'corridor', fromLevel: '2', toLevel: '2', fromCorridor: '201', source: SRC.mnt },

  { from: 'MNT', to: 'LMX', type: 'corridor', fromLevel: '2', toLevel: '2', fromCorridor: '200G', source: SRC.mnt },
  { from: 'MNT', to: 'LMX', type: 'corridor', fromLevel: '3', toLevel: '3', fromCorridor: '300H', source: SRC.mnt },
  { from: 'MNT', to: 'LMX', type: 'corridor', fromLevel: '4', toLevel: '4', fromCorridor: 'C400L', source: SRC.mnt },

  { from: 'LMX', to: 'CRX', type: 'corridor', fromLevel: '1', toLevel: '1', fromCorridor: '101F', toCorridor: 'C100A' },
  { from: 'LMX', to: 'CRX', type: 'corridor', fromLevel: '2', toLevel: '2', fromCorridor: '200H', toCorridor: 'C200A' },
  { from: 'LMX', to: 'CRX', type: 'corridor', fromLevel: '3', toLevel: '3', fromCorridor: '300D', toCorridor: 'C300A' },
  { from: 'LMX', to: 'CRX', type: 'corridor', fromLevel: '4', toLevel: '4', fromCorridor: 'C458', toCorridor: 'C400A' },

  { from: 'LMX', to: 'VNR', type: 'passerelle', fromLevel: '2', toLevel: '2', source: SRC.vanier },

  { from: 'VNR', to: 'FSS', type: 'rampe', fromLevel: '1', toLevel: '1', fromCorridor: '1000B', rampId: '1000E', accessible: true, source: SRC.fss },
  { from: 'VNR', to: 'FSS', type: 'corridor', fromLevel: '2', toLevel: '2', fromCorridor: '2000C', toCorridor: '2000Q / 2000R', accessible: true, source: SRC.fss },
  { from: 'VNR', to: 'FSS', type: 'corridor', fromLevel: '3', toLevel: '3', fromCorridor: '3000B', toCorridor: '3000P / 3000Q', accessible: true, source: SRC.fss },
  { from: 'VNR', to: 'FSS', type: 'corridor', fromLevel: '4', toLevel: '4', fromCorridor: '4000C', toCorridor: '4000M', accessible: true, source: SRC.fss },
  { from: 'VNR', to: 'FSS', type: 'corridor', fromLevel: '5', toLevel: '5', fromCorridor: '5000B', toCorridor: '5000J', accessible: true, source: SRC.fss },

  // Escalier C de Simard : non accessible en fauteuil roulant.
  { from: 'PRZ', to: 'SMD', type: 'garage', fromLevel: 'GARAGE', toLevel: '00', accessible: false, via: 'Escalier C de Simard', source: SRC.simard },

  // Itinéraire de contournement accessible décrit par l'université.
  { from: 'PRZ', to: 'MHN', type: 'corridor', fromLevel: 'GARAGE', toLevel: '00', accessible: true, source: SRC.simard },
  { from: 'SMD', to: 'MHN', type: 'passerelle', fromLevel: '2', toLevel: '2', toCorridor: '256', accessible: true, source: SRC.simard },

  { from: 'FTX', to: 'THN', type: 'passerelle', fromLevel: '3', toLevel: '2', toCorridor: '230', source: SRC.walks },
  { from: 'UCU', to: 'THN', type: 'corridor', fromLevel: '2', toLevel: '2', fromCorridor: '224B', source: 'https://www.uottawa.ca/about-us/sites/g/files/bhrskd336/files/2024-08/ucu_-_niveau_level_2_0.pdf' },
  { from: 'FTX', to: 'BRS', type: 'passerelle', fromLevel: '3', toLevel: '2' },
  { from: 'FTX', to: 'LBC', type: 'passerelle', fromLevel: '3', toLevel: '3' },

  { from: 'MNT', to: 'CRX', type: 'corridor', fromLevel: '2', toLevel: '2', fromCorridor: '200G', source: SRC.crx },
  { from: 'MNT', to: 'CRX', type: 'corridor', fromLevel: '3', toLevel: '3', fromCorridor: '300H', source: SRC.crx },

  { from: 'CBY', to: 'STE', type: 'passerelle', fromLevel: '1', toLevel: '1', fromCorridor: '153', toCorridor: '1053' },
  { from: 'CBY', to: 'STM', type: 'tunnel', fromLevel: '0', toLevel: '00', fromCorridor: 'B014', toCorridor: '00F', source: SRC.walks },
  { from: 'STM', to: 'MRN', type: 'tunnel', fromLevel: '0', toLevel: '00', source: SRC.walks }
]

export const pendingIndoorRoutes = [
  {
    from: 'MRT',
    to: 'THN',
    type: 'corridor',
    fromLevel: '2',
    toLevel: '2',
    reason: 'Le circuit passe par Déjà-Vu; vérifier si l’arête directe doit exister.'
  },
  {
    from: 'PRZ',
    to: 'MNT',
    type: 'corridor',
    fromLevel: '3',
    toLevel: '2',
    reason: 'Fiche Pérez ambiguë; la passerelle 323 mène à Morisset selon le plan.'
  },
  {
    from: 'TBT',
    to: 'DMS',
    type: 'corridor',
    reason: 'Pas de liaison intérieure documentée : ne pas activer.'
  }
]

export const outdoorRoutes = [
  {
    from: 'MRN',
    to: 'VNR',
    fromLevel: '1',
    toLevel: '1',
    distanceMeters: 150,
    type: 'extérieur',
    estimated: true,
    verified: false
  }
]
