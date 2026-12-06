
 // Données de travail v1.0 RC2 — campus uOttawa (14 novembre 2026).
 // Chaque liaison verticale doit être déclarée explicitement : jamais d'ascenseur implicite.
 // accessible:true = itinéraire explicitement documenté comme accessible ; null = à confirmer.
 const entry = (name, level, accessible = null, hasSteps = false) =>
   ({ name, level: String(level), public: true, accessible, hasSteps })
 const stair = (a, b, source, metadata = {}) => ({ fromLevel: String(a), toLevel: String(b), type: 'escalier', public: true, accessible: false, source, ...metadata })
 const elevator = (a, b, source, accessible = null, elevatorName = null) =>
   ({ fromLevel: String(a), toLevel: String(b), type: 'ascenseur', public: true, accessible, source, elevatorName })
 const elevatorChain = (levels, source, accessible = null, elevatorName = null) =>
   levels.slice(1).map((level, i) => elevator(levels[i], level, source, accessible, elevatorName))
 const range = (start, end) => Array.from({ length: end - start + 1 }, (_, i) => String(start + i))
 const building = (levels, entrances = [], verticalConnections = [], groundLevel = null, options = {}) => ({
   levels: levels.map(String), entrances, verticalConnections,
   groundLevel: groundLevel == null ? null : String(groundLevel),
   restrictedLevels: options.restrictedLevels || [],
   pendingVerticalConnections: options.pendingVerticalConnections || [],
   specialLevels: options.specialLevels || {},
   // Zones distinctes dans les bâtiments à ailes; aucune connexion implicite.
   zones: options.zones || {},
   zoneConnections: options.zoneConnections || [],
   notes: options.notes || null
 })
 const SOURCE = {
   walks: 'https://www.uottawa.ca/vie-campus/sante-mieux-etre/reunions-en-mouvement',
   fss: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-des-sciences-sociales',
   dms: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-desmarais',
   vnr: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-vanier',
   prz: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-perez',
   mnt: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-montpetit-mnt',
   przPlan: 'https://www.uottawa.ca/about-us/sites/g/files/bhrskd336/files/2026-03/University%20of%20Ottawa_Hazardous%20Materials%20Survey_%20012%20-%20Perez%20Hall%20%28PRZ%29%20-%2050%20University_%202025%20Reassessment.pdf',
   simard: 'https://www.uottawa.ca/about-us/sites/g/files/bhrskd336/files/2026-02/Elevator%20Closure%20in%20Simard.pdf',
   tabaret: 'https://www.uottawa.ca/notre-universite/administration-services/immeubles/cartes-campus/batiments/pavillon-tabaret',
   tabaretPlan: 'https://www.uottawa.ca/about-us/sites/g/files/bhrskd336/files/2026-04/uottawa_-_tabaret_hall_-_ceiling_space_plaster_investigation_report_0.pdf'
 }

 export const buildingAccess = {
   STM: building(['00', ...range(0, 6)], [entry('Entrée nord', '1'), entry('Entrée sud', '0')], [
     stair('0', '00', SOURCE.walks)
   ], '0'),
   MRN: building(['00', '0', '1', '2', '3'], [entry('Entrée latérale, porte 139', '1', true), entry('Entrée principale, 140 Louis-Pasteur', '1', false, true)], [
     stair('1', '0', SOURCE.walks), stair('0', '00', SOURCE.walks)
   ], '1', { notes: 'L’entrée principale n’est pas accessible; préférer la porte 139 pour une entrée accessible.' }),
   CBY: building(['0', '0.5', '1', '2', '3', '3.5', '4', '5', '6', '7'], [entry('Entrée nord-est', '1'), entry('Entrées ouest avec rampes', '1', true), entry('Entrée est', '0')], [
     stair('0', '1', SOURCE.walks)
   ], '1'),
   STE: building(range(0, 5), [entry('Entrée nord', '0', true), entry('Entrée extérieure niveau 1, côté O-Train', '1', true)], [
     // Les escaliers intérieurs sont visibles entre les niveaux 0 et 1 sur les plans accessibles officiels.
     // Une liaison par ascenseur demeure en attente tant que les arrêts autorisés ne sont pas certifiés.
     stair('0', '1', 'https://www.uottawa.ca/about-us/administration-services/facilities/campus-maps/building/site')
   ], '0', {
     pendingVerticalConnections: [{ fromLevel: '0', toLevel: '1', type: 'ascenseur', reason: 'Ascenseurs visibles aux deux niveaux; continuité d’une même cabine et accès sans restriction à confirmer', source: 'https://www.uottawa.ca/about-us/administration-services/facilities/campus-maps/building/site' }]
   }),
   MRT: building(['00', ...range(0, 7)], [entry('Entrée est', '1')], [
     stair('0', '2', SOURCE.walks)
   ], '1', { restrictedLevels: ['7'], notes: 'Niveau 7 restreint; les ascenseurs nécessitent une clé intelligente. Ne pas activer la desserte libre.' }),
   UCU: building(['00', '0', '0.5', '1', '2', '3'], [entry('Entrée nord', '1'), entry('Entrée Copernicus', '0')], [
     stair('0', '2', SOURCE.walks), elevator('0', '2', SOURCE.walks, null)
   ], '0'),
   PRZ: building(['1', '2', '3', '4', 'GARAGE'], [entry('Entrée sud-ouest, rue Université', '1', true)], [
     // Escalier principal 101 → 201 → 301 visible, avec portes côté hall sur les plans.
     // Liaison piétonne de PROTOTYPE : l'absence de contrôle d'accès sur les plans
     // ne prouve pas les conditions réelles; toute instruction porte un avertissement.
     stair('1', '2', SOURCE.przPlan, { stairwell: 'central', fromRoom: '101', toRoom: '201', verification: 'plan_only' }),
     stair('2', '3', SOURCE.przPlan, { stairwell: 'central', fromRoom: '201', toRoom: '301', verification: 'plan_only' }),
     elevator('3', 'GARAGE', SOURCE.prz, true, 'Pérez')
   ], '1', {
     specialLevels: { GARAGE: { fr: 'garage Pérez', en: 'Pérez garage' } },
     pendingVerticalConnections: [
       { fromLevel: '1', toLevel: '3', type: 'ascenseur', reason: 'Cabine 100B/200A/300A alignée; arrêts et accès à confirmer', source: SOURCE.przPlan },
       { fromLevel: '1', toLevel: '2', type: 'escalier', stairwell: 'est', fromRoom: '124', toRoom: '222', reason: 'Deuxième cage repérée sur les plans architecturaux; accès public non confirmé', source: SOURCE.przPlan },
       { fromLevel: '2', toLevel: '3', type: 'escalier', stairwell: 'est', fromRoom: '222', toRoom: '321', reason: 'Deuxième cage repérée sur les plans architecturaux; accès public non confirmé', source: SOURCE.przPlan }
     ]
   }),
   MNT: building(['00', ...range(0, 4)], [entry('Entrée sud avec rampe', '1', true)], [
     // Escalier à côté du noyau d'ascenseurs, présent aux deux niveaux sur les cartes
     // d'accessibilité du 27 juillet 2026. Liaison piétonne, non certifiée accessible.
     stair('1', '2', 'https://www.uottawa.ca/about-us/sites/g/files/bhrskd336/files/2026-09/Montpetit%20-%20Niveau_level%201.pdf', { verification: 'plan_only' }),
     stair('2', '3', SOURCE.walks)
   ], '1', {
     // La fiche officielle FR indique un contrôle d'accès par carte au niveau 00.
     // L'ascenseur du niveau 00 est décrit différemment sur les fiches FR/EN :
     // ne pas en déduire une liaison publique ou accessible.
     restrictedLevels: ['00'],
     notes: 'Sous-sol inférieur 00 à accès restreint. Liaison 1↔2 piétonne étayée par plans, à vérifier sur place. La desserte accessible des ascenseurs 134/135 et 200H/200J reste à confirmer.',
     pendingVerticalConnections: [
       { fromLevel: '1', toLevel: '2', type: 'ascenseur', reason: 'Les ascenseurs 134/135 et 200H/200J sont recensés aux deux niveaux; la desserte publique et la correspondance exacte restent à confirmer.', source: SOURCE.mnt }
     ]
   }),
   LMX: building(range(0, 4), [entry('Entrée ouest avec rampe', '1', true), entry('Entrée nord', '1')], [
     ...elevatorChain(['1', '2', '3', '4'], 'Plans d’accessibilité Lamoureux; groupe d’ascenseurs', null)
   ], '1'),
   CRX: building(range(0, 6), [entry('Entrée sud-est', '1'), entry('Entrée nord', '1')], [
     ...elevatorChain(['1', '2', '3', '4', '5', '6'], 'Fiche d’accessibilité Carrefour des apprentissages; cabines C100D/E/F à C600D/E/F', null)
   ], '1'),
   VNR: building(range(0, 6), [entry('Entrée rue Jean-Jacques-Lussier (avec marches)', '1', false, true), entry('Entrée face à la station O-Train (avec marches)', '1', false, true)], [
     stair('1', '2', 'Trajet piéton confirmé par utilisateur; plans des niveaux 1 et 2')
   ], '1', { restrictedLevels: ['0', '6'], notes: 'Aucune entrée extérieure accessible directement; utiliser FSS.' }),
   FSS: building(['00', '0', ...range(1, 15)], [entry('Entrée nord-est', '1', true), entry('Entrée sud', '1', true)], [
     ...elevatorChain(range(1, 15), SOURCE.fss, null)
   ], '1', { restrictedLevels: ['00', '0'], notes: 'Ascenseurs indiqués du niveau 1 au 15; accès aux locaux à vérifier au besoin.' }),
   SMD: building(['00', ...range(0, 6)], [entry('Entrée nord, côté cour', '0')], [
     elevator('00', '0', 'Plans Simard 00/0, noyau correspondant (validation de desserte à compléter)', null, 'Simard'),
     elevator('0', '2', SOURCE.simard, true, 'Simard')
   ], '0', { notes: 'L’accès au garage via escalier C et le détour accessible via Hamelin sont des trajets distincts.' }),
   MHN: building(['00', ...range(0, 5)], [entry('Entrée sud', '1')], [
     elevator('00', '2', SOURCE.simard, true, 'Hamelin'),
     ...elevatorChain(['0', '1', '2'], 'Plans Hamelin niveaux 0, 1, 2; desserte publique à vérifier', null, 'Hamelin')
   ], '1', { specialLevels: { '00': { fr: 'palier de l’ascenseur Hamelin, côté garage Pérez', en: 'Hamelin elevator landing at Pérez garage' } } }),
   FTX: building(range(0, 5), [entry('Entrée ouest, près de Copernicus', '1', true), entry('Entrée nord, derrière Leblanc', '1', true)], [
     ...elevatorChain(['1', '2', '3'], 'Fiche d’accessibilité de Fauteux : ascenseurs 100F, 200F et 300H', null)
   ], '1'),
   THN: building(range(0, 4), [], [], null),
   BRS: building(range(0, 3), [entry('Entrée rue Thomas More avec rampe', '1', true)], [], '1'),
   LBC: building(['3'], [], [], null),
   HGN: building(['1'], [entry('Entrée ouest avec rampe', '1', true)], [], '1'),
   MNO: building(['1', '2'], [entry('Entrée nord-est', '1', true), entry('Entrée sud', '1', true)], [], '1'),
   DMS: building(['00', ...range(0, 13)], [entry('Entrée nord', '1', true), entry('Entrée sud-est', '1', true), entry('Garage niveau 0', '0', true), entry('Garage niveau 00', '00', true)], [
     elevator('00', '1', SOURCE.dms, true, 'Desmarais'),
     elevator('0', '1', SOURCE.dms, true, 'Desmarais'),
     ...elevatorChain(range(1, 12), SOURCE.dms, null, 'Desmarais')
   ], '1', { restrictedLevels: ['13'], notes: '13e étage technique exclu (carte requise).' }),
   TBT: building(['00', ...range(0, 4)], [entry('Entrée sud-est', '0', true), entry('Entrées sud-ouest', '0', true), entry('Entrée de la cour intérieure', '0', true)], [
     // Le palier de l'escalier A de l'aile L est un nœud différent de la rotonde.
     // Il ne faut PAS raccorder implicitement les ailes M, N et W à cette cage.
     ...[['0','1'], ['1','2'], ['2','3']].map(([a,b]) =>
       stair(a, b, SOURCE.tabaretPlan, { fromZone: 'L', toZone: 'L', stairwell: 'A', verification: 'plan_only' }))
   ], '0', {
     zones: { L: ['0','1','2','3'] },
     zoneConnections: ['0','1','2','3'].map(level => ({
       level, fromZone: null, toZone: 'L', type: 'corridor', public: true,
       accessible: null, verification: 'plan_only', source: SOURCE.tabaretPlan,
       corridor: 'rotonde / aile L'
     })),
     notes: 'Itinéraire piéton de prototype par l’escalier A (aile L), d’après les plans. Accès public à vérifier sur place. Les autres ailes restent séparées et le niveau 4 n’a pas de liaison vérifiée.',
     pendingVerticalConnections: [
       { fromLevel: '3', toLevel: '4', type: 'escalier', zone: 'M / rotonde centrale', reason: 'Le niveau 4 a une implantation différente (aile M et rotonde); aucune connexion globale des ailes ne peut être induite.', source: SOURCE.tabaretPlan },
       ...['B'].flatMap(stairwell => [
         { fromLevel: '0', toLevel: '1', type: 'escalier', stairwell, reason: 'Escalier visible sur les plans, accès étudiant et circulation entre les ailes à confirmer', source: SOURCE.tabaretPlan },
         { fromLevel: '1', toLevel: '2', type: 'escalier', stairwell, reason: 'Escalier visible sur les plans, accès étudiant et circulation entre les ailes à confirmer', source: SOURCE.tabaretPlan },
         { fromLevel: '2', toLevel: '3', type: 'escalier', stairwell, reason: 'Escalier visible sur les plans, accès étudiant et circulation entre les ailes à confirmer', source: SOURCE.tabaretPlan }
       ])
     ]
   })
 }
