
import { indoorRoutes, outdoorRoutes } from '../data/indoorRoutes.js'
import { buildingAccess } from '../data/buildingAccess.js'
import { buildings } from '../data/buildings.js'

const nodeId = (code, level) => `${code}:${String(level)}`
const zoneNodeId = (code, level, zone) => `${code}:ZONE:${zone}:${String(level)}`
const zoneIsAllowed = (code, level, zone) => zone == null || (
  isAllowedLevel(code, level) && buildingAccess[code]?.zones?.[zone]?.includes(String(level))
)
const weights = { acces: 0.2, corridor: 1, rampe: 1.5, passerelle: 2, tunnel: 2, escalier: 3, ascenseur: 2, garage: 2 }
const translations = {
  STM: ['STEM', 'STEM Complex'], MRN: ['Marion', 'Marion Hall'], CBY: ['Colonel By', 'Colonel By Hall'],
  STE: ['SITE', 'SITE Building'], MRT: ['Morisset', 'Morisset Library'], UCU: ['Centre universitaire Jock-Turcot', 'University Centre'],
  PRZ: ['Pérez', 'Perez Hall'], MNT: ['Montpetit', 'Montpetit Hall'], LMX: ['Lamoureux', 'Lamoureux Hall'],
  CRX: ['Carrefour des apprentissages', 'Learning Crossroads'], VNR: ['Vanier', 'Vanier Hall'],
  FSS: ['Sciences sociales', 'Social Sciences Building'], SMD: ['Simard', 'Simard Hall'], MHN: ['Hamelin', 'Hamelin Hall'],
  FTX: ['Fauteux', 'Fauteux Hall'], THN: ['Thompson', 'Thompson Residence'],
  BRS: ['Brooks', 'Brooks Residence'], LBC: ['Leblanc', 'Leblanc Residence'], HGN: ['Hagen', 'Hagen Hall'],
  MNO: ['Complexe sportif Minto', 'Minto Sports Complex'], DMS: ['Desmarais', 'Desmarais Hall'],
  TBT: ['Tabaret', 'Tabaret Hall']
}

function getBuildingName(code, language = 'fr') {
  const translated = translations[code]
  if (translated) return translated[language === 'en' ? 1 : 0]
  const item = buildings.find(b => b.code === code)
  return item?.names?.[0] ?? code
}
export function isAllowedLevel(code, level) {
  const building = buildingAccess[code]
  return !!building && building.levels.includes(String(level)) && !building.restrictedLevels?.includes(String(level))
}

function buildGraph({ accessible = false, includeOutdoor = true } = {}) {
  const graph = new Map()
  function add(from, to, type, data = {}, weight = weights[type] ?? 2) {
    if (!graph.has(from) || !graph.has(to)) return
    graph.get(from).push({ node: to, type, weight, ...data })
    const reverse = { ...data, fromCorridor: data.toCorridor, toCorridor: data.fromCorridor }
    graph.get(to).push({ node: from, type, weight, ...reverse })
  }
  for (const [code, access] of Object.entries(buildingAccess)) {
    for (const level of access.levels) if (isAllowedLevel(code, level)) graph.set(nodeId(code, level), [])
    for (const [zone, levels] of Object.entries(access.zones || {})) {
      for (const level of levels) if (isAllowedLevel(code, level)) graph.set(zoneNodeId(code, level, zone), [])
    }
  }
  for (const [code, access] of Object.entries(buildingAccess)) {
    for (const [index, entrance] of access.entrances.entries()) {
      if (entrance.public !== true || !isAllowedLevel(code, entrance.level)) continue
      if (accessible && entrance.accessible !== true) continue
      const e = `${code}:ENTREE:${index}`
      graph.set(e, [])
      add(e, nodeId(code, entrance.level), 'acces', { entranceName: entrance.name })
    }
    for (const link of access.zoneConnections || []) {
      if (link.public !== true || (accessible && link.accessible !== true)) continue
      if (!zoneIsAllowed(code, link.level, link.fromZone) || !zoneIsAllowed(code, link.level, link.toZone)) continue
      const from = link.fromZone ? zoneNodeId(code, link.level, link.fromZone) : nodeId(code, link.level)
      const to = link.toZone ? zoneNodeId(code, link.level, link.toZone) : nodeId(code, link.level)
      add(from, to, link.type, { corridor: link.corridor ?? null, verification: link.verification ?? null, source: link.source ?? null })
    }
    for (const link of access.verticalConnections || []) {
      if (link.public !== true) continue
      if (accessible && (link.accessible !== true || link.type === 'escalier')) continue
      if (!isAllowedLevel(code, link.fromLevel) || !isAllowedLevel(code, link.toLevel)) continue
      if (!zoneIsAllowed(code, link.fromLevel, link.fromZone) || !zoneIsAllowed(code, link.toLevel, link.toZone)) continue
      const from = link.fromZone ? zoneNodeId(code, link.fromLevel, link.fromZone) : nodeId(code, link.fromLevel)
      const to = link.toZone ? zoneNodeId(code, link.toLevel, link.toZone) : nodeId(code, link.toLevel)
      add(from, to, link.type, {
        corridor: link.corridor ?? null, elevatorName: link.elevatorName ?? null,
        stairwell: link.stairwell ?? null, fromRoom: link.fromRoom ?? null, toRoom: link.toRoom ?? null,
        verification: link.verification ?? null,
        source: link.source ?? null
      })
    }
  }
  for (const route of indoorRoutes) {
    if (route.public === false || (accessible && route.accessible !== true)) continue
    if (!isAllowedLevel(route.from, route.fromLevel) || !isAllowedLevel(route.to, route.toLevel)) continue
    add(nodeId(route.from, route.fromLevel), nodeId(route.to, route.toLevel), route.type, {
      fromCorridor: route.fromCorridor ?? null, toCorridor: route.toCorridor ?? null,
      rampId: route.rampId ?? null, viaDetail: route.via ?? null, source: route.source ?? null
    })
  }
  if (includeOutdoor) for (const route of outdoorRoutes) {
    // Aucun trajet extérieur ne devient une instruction réelle tant qu'il n'est pas vérifié.
    // Une distance estimée n'est jamais une preuve de passage.
    if (route.estimated === true || route.verified !== true || route.public === false) continue
    if (accessible && route.accessible !== true) continue
    if (!isAllowedLevel(route.from, route.fromLevel) || !isAllowedLevel(route.to, route.toLevel)) continue
    const from = route.fromEntrance != null ? `${route.from}:ENTREE:${route.fromEntrance}` : nodeId(route.from, route.fromLevel)
    const to = route.toEntrance != null ? `${route.to}:ENTREE:${route.toEntrance}` : nodeId(route.to, route.toLevel)
    if (!graph.has(from) || !graph.has(to)) continue
    add(from, to, 'extérieur', { distanceMeters: route.distanceMeters ?? null }, 20 + (route.distanceMeters ?? 100) / 10)
  }
  return graph
}
function parseNode(id, via = null, edge = {}) {
  const [building, part, index, zoneLevel] = id.split(':')
  const zone = part === 'ZONE' ? index : null
  const entranceIndex = part === 'ENTREE' ? Number(index) : null
  const entrance = entranceIndex === null ? null : buildingAccess[building]?.entrances?.[entranceIndex]
  return {
    building, level: entrance ? String(entrance.level) : zone ? zoneLevel : part, zone,
    entranceName: entrance?.name ?? null, entranceIndex, via,
    distanceMeters: edge.distanceMeters ?? null, fromCorridor: edge.fromCorridor ?? null,
    toCorridor: edge.toCorridor ?? null, rampId: edge.rampId ?? null,
    viaDetail: edge.viaDetail ?? null, corridor: edge.corridor ?? null,
    elevatorName: edge.elevatorName ?? null, stairwell: edge.stairwell ?? null, fromRoom: edge.fromRoom ?? null, toRoom: edge.toRoom ?? null,
    verification: edge.verification ?? null, source: edge.source ?? null
  }
}

/**
 * Recherche un itinéraire. Les paliers restreints ne sont jamais des nœuds de routage.
 * options.accessible=true : chaque liaison utilisée doit porter accessible:true explicitement.
 * Les liaisons issues des plans portent verification:'plan_only' :
 * elles sont disponibles uniquement en mode piéton et signalées par getIndoorRouteResult().
 * Les passages non représentés par un escalier sur les plans restent pending.
 */
export function findIndoorRoute(origin, destination, options = {}) {
  if (!origin || !destination || !buildingAccess[origin] || !buildingAccess[destination]) return null
  const startLevel = options.startLevel ?? options.originLevel ?? buildingAccess[origin].groundLevel
  const endLevel = options.destinationLevel ?? buildingAccess[destination].groundLevel
  if (startLevel == null || endLevel == null) return null
  if (!isAllowedLevel(origin, startLevel) || !isAllowedLevel(destination, endLevel)) return null
  if (!zoneIsAllowed(origin, startLevel, options.startZone) || !zoneIsAllowed(destination, endLevel, options.destinationZone)) return null
  // Ces options indiquent que la personne se trouve réellement à l'extérieur.
  // Sans elles, un utilisateur peut déjà être à l'intérieur, même si le bâtiment
  // ne possède pas d'entrée extérieure accessible au niveau sélectionné.
  const hasEntry = (code, level) => (buildingAccess[code].entrances || []).some(e =>
    e.public === true && String(e.level) === String(level) &&
    (options.accessible !== true || (e.accessible === true && e.hasSteps !== true)))
  if (options.startFromOutside === true && !hasEntry(origin, startLevel)) return null
  if (options.destinationToOutside === true && !hasEntry(destination, endLevel)) return null
  const graph = buildGraph({ accessible: options.accessible === true,
    includeOutdoor: options.indoorOnly ? false : options.includeOutdoor !== false })
  const start = options.startZone ? zoneNodeId(origin, startLevel, options.startZone) : nodeId(origin, startLevel)
  const end = options.destinationZone ? zoneNodeId(destination, endLevel, options.destinationZone) : nodeId(destination, endLevel)
  if (!graph.has(start) || !graph.has(end)) return null
  if (start === end) return [parseNode(start)]
  const distances = new Map([...graph.keys()].map(node => [node, Infinity]))
  const previous = new Map()
  const unvisited = new Set(graph.keys())
  distances.set(start, 0)
  while (unvisited.size) {
    let current = null, best = Infinity
    for (const node of unvisited) {
      const d = distances.get(node)
      if (d < best) { best = d; current = node }
    }
    if (!current) break
    if (current === end) {
      const path = []
      let cursor = current
      while (cursor !== null) {
        const prev = previous.get(cursor)
        path.unshift(parseNode(cursor, prev?.edge?.type ?? null, prev?.edge ?? {}))
        cursor = prev?.node ?? null
      }
      return path
    }
    unvisited.delete(current)
    for (const edge of graph.get(current) || []) {
      if (!unvisited.has(edge.node)) continue
      const candidate = best + edge.weight
      if (candidate < distances.get(edge.node)) {
        distances.set(edge.node, candidate)
        previous.set(edge.node, { node: current, edge })
      }
    }
  }
  return null
}

function placeLevel(code, level, en) {
  const special = buildingAccess[code]?.specialLevels?.[String(level)]
  if (special) return special[en ? 'en' : 'fr']
  return en ? `level ${level}` : `niveau ${level}`
}
function fullPlace(code, level, en, zone = null) {
  const zoneLabel = zone ? (en ? ` (wing ${zone})` : ` (aile ${zone})`) : ''
  const special = buildingAccess[code]?.specialLevels?.[String(level)]
  if (special) return special[en ? 'en' : 'fr'] + zoneLabel
  return en ? `${getBuildingName(code, 'en')}, level ${level}${zoneLabel}` : `${getBuildingName(code, 'fr')}, niveau ${level}${zoneLabel}`
}
export function formatIndoorInstructions(route, language = 'fr') {
  if (!route?.length) return null
  const en = language === 'en'
  const start = route[0]
  const first = start.building === 'PRZ' && start.level === 'GARAGE'
    ? (en ? 'Start in Pérez garage.' : 'Commencez dans le garage Pérez.')
    : (en ? `Start at ${fullPlace(start.building, start.level, true)}.` : `Commencez à ${fullPlace(start.building, start.level, false)}.`)
  const instructions = [first]
  for (let i = 1; i < route.length; i++) {
    const step = route[i], prev = route[i - 1]
    if (step.via === 'acces') continue
    // Favoriser le repère d'arrivée, mais ne pas perdre celui du départ.
    const corridorId = step.toCorridor ?? step.fromCorridor ?? null
    const corridor = corridorId ? (en ? ` via corridor ${corridorId}` : ` par le corridor ${corridorId}`) : ''
    const target = fullPlace(step.building, step.level, en, step.zone)
    if (step.via === 'escalier') {
      const stairs = step.stairwell === 'central'
        ? (en ? 'the central stairwell' : 'l’escalier central')
        : step.stairwell
          ? (en ? `stairwell ${step.stairwell}` : `l’escalier ${step.stairwell}`)
          : (en ? 'the stairs' : 'les escaliers')
      const markers = step.fromRoom && step.toRoom
        ? (en ? ` (markers ${step.fromRoom}/${step.toRoom})` : ` (repères ${step.fromRoom}/${step.toRoom})`)
        : ''
      instructions.push(en
        ? `Take ${stairs}${markers} from ${placeLevel(prev.building, prev.level, true)} to ${placeLevel(step.building, step.level, true)}.`
        : `Prenez ${stairs}${markers} du ${placeLevel(prev.building, prev.level, false)} au ${placeLevel(step.building, step.level, false)}.`)
    } else if (step.via === 'ascenseur') {
      const name = step.elevatorName ? ` ${step.elevatorName}` : ''
      instructions.push(en
        ? `Take the${name} elevator to ${placeLevel(step.building, step.level, true)}.`
        : `Prenez l’ascenseur${name} jusqu’au ${placeLevel(step.building, step.level, false)}.`)
    } else if (step.via === 'garage') {
      // L'instruction doit respecter le sens du déplacement et ne pas décrire
      // un départ du garage lorsque l'utilisateur quitte Simard.
      const goingToGarage = step.building === 'PRZ' && step.level === 'GARAGE'
      instructions.push(goingToGarage
        ? (en ? 'Take Simard stairwell C to Pérez garage.' : 'Empruntez l’escalier C de Simard pour rejoindre le garage Pérez.')
        : (en ? `From Pérez garage, take Simard stairwell C to ${target}.` : `Depuis le garage Pérez, empruntez l’escalier C de Simard pour rejoindre ${target}.`))
    } else if (step.via === 'extérieur') {
      const distance = step.distanceMeters == null ? '' : en ? ` (approximately ${step.distanceMeters} m)` : ` (environ ${step.distanceMeters} m)`
      instructions.push(en ? `Go outside to ${target}${distance}.` : `Passez à l’extérieur vers ${target}${distance}.`)
    } else {
      const frNames = { passerelle: 'passerelle', tunnel: 'tunnel', corridor: 'corridor intérieur', rampe: 'rampe' }
      const enNames = { passerelle: 'skybridge', tunnel: 'tunnel', corridor: 'indoor corridor', rampe: 'ramp' }
      const type = step.via ?? 'corridor'
      const label = en ? (enNames[type] || 'passage') : (frNames[type] || 'passage')
      const ramp = step.rampId ? en ? ` (ramp ${step.rampId})` : ` (rampe ${step.rampId})` : ''
      const article = label === 'passerelle' || label === 'rampe' ? 'la' : 'le'
      instructions.push(en
        ? `Take the ${label}${corridor}${ramp} to ${target}.`
        : `Empruntez ${article} ${label}${corridor}${ramp} vers ${target}.`)
    }
  }
  return instructions
}

/**
 * API de diagnostic pour l'interface/chatbot. Elle ne convertit jamais une
 * liaison candidate en trajet et ne conclut jamais à une impossibilité physique.
 * API précédente findIndoorRoute() préservée (route | null).
 */
export function getIndoorRouteResult(origin, destination, options = {}) {
  const message = (fr, en) => ({ fr, en })
  const unavailable = (status, fr, en) => ({
    status, route: null, instructions: null, message: message(fr, en)
  })
  if (!buildingAccess[origin] || !buildingAccess[destination]) {
    return unavailable('unknown_building',
      'Bâtiment absent des données de navigation intérieure.',
      'Building not included in the indoor navigation data.')
  }
  const startLevel = options.startLevel ?? options.originLevel ?? buildingAccess[origin].groundLevel
  const destinationLevel = options.destinationLevel ?? buildingAccess[destination].groundLevel
  if (startLevel == null || destinationLevel == null) {
    return unavailable('level_required',
      'Précisez les niveaux de départ et de destination : aucun niveau par défaut n’est vérifié pour ce bâtiment.',
      'Specify the starting and destination levels: no verified default level is available for this building.')
  }
  if (!isAllowedLevel(origin, startLevel) || !isAllowedLevel(destination, destinationLevel)) {
    return unavailable('level_unavailable',
      'Le niveau demandé est inconnu ou ne fait pas partie des zones autorisées dans ces données.',
      'The requested level is unknown or not part of the authorized areas in this dataset.')
  }
  if (!zoneIsAllowed(origin, startLevel, options.startZone) || !zoneIsAllowed(destination, destinationLevel, options.destinationZone)) {
    return unavailable('zone_unavailable',
      'Cette zone n’est pas encore modélisée comme accessible depuis ce niveau.',
      'This area has not yet been modeled as reachable from this level.')
  }
  const hasEntry = (code, level) => (buildingAccess[code].entrances || []).some(e =>
    e.public === true && String(e.level) === String(level) &&
    (options.accessible !== true || (e.accessible === true && e.hasSteps !== true)))
  if ((options.startFromOutside && !hasEntry(origin, startLevel)) ||
      (options.destinationToOutside && !hasEntry(destination, destinationLevel))) {
    return unavailable('entrance_not_verified',
      'Aucune entrée extérieure adaptée à ces critères n’est vérifiée au niveau demandé.',
      'No exterior entrance meeting these criteria is verified at the requested level.')
  }
  
  let route = findIndoorRoute(origin, destination, options)
  let alternativeLevelsUsed = false

  // Rechercher d'autres niveaux seulement pour un trajet
  // entre deux bâtiments différents.
  if (!route && origin !== destination) {
    const startLevelExplicit =
      options.startLevel != null ||
      options.originLevel != null

    const destinationLevelExplicit =
      options.destinationLevel != null

    // Ne jamais contourner une contrainte d'entrée extérieure
    // ni une zone précise demandée.
    const canSearchAlternatives =
      !options.startFromOutside &&
      !options.destinationToOutside &&
      !options.startZone &&
      !options.destinationZone &&
      (!startLevelExplicit || !destinationLevelExplicit)

    if (canSearchAlternatives) {
      const originLevels = startLevelExplicit
        ? [String(startLevel)]
        : buildingAccess[origin].levels.filter(level =>
            isAllowedLevel(origin, level)
          )

      const destinationLevels = destinationLevelExplicit
        ? [String(destinationLevel)]
        : buildingAccess[destination].levels.filter(level =>
            isAllowedLevel(destination, level)
          )

      let bestRoute = null
      let bestScore = Infinity

      for (const fromLevel of originLevels) {
        for (const toLevel of destinationLevels) {
          const candidate = findIndoorRoute(
            origin,
            destination,
            {
              ...options,
              startLevel: fromLevel,
              destinationLevel: toLevel
            }
          )

          if (!candidate) continue

          // Préférer les parcours simples et, en cas
          // d'égalité, les niveaux par défaut.
          const score =
            candidate.length * 100 +
            (String(fromLevel) === String(startLevel) ? 0 : 1) +
            (String(toLevel) === String(destinationLevel) ? 0 : 1)

          if (score < bestScore) {
            bestScore = score
            bestRoute = candidate
          }
        }
      }

      if (bestRoute) {
        route = bestRoute
        alternativeLevelsUsed = true
      }
    }
  }

  if (!route) {
    return unavailable(
      'no_verified_route',
      'Aucun itinéraire intérieur vérifié n’est disponible dans notre réseau pour cette demande. Cela ne prouve pas qu’aucun passage physique existe.',
      'No verified indoor route is available in our network for this request. This does not mean that no physical connection exists.'
    )
  }

  const requiresFieldCheck = route.some(step => step.verification === 'plan_only')
  return {
  status: 'ok',
  route,
  verifiedOnSite: false,
  requiresFieldCheck,
  alternativeLevelsUsed,
  suggestedStartLevel: route[0]?.level ?? null,
  suggestedDestinationLevel: route.at(-1)?.level ?? null,
    instructions: { fr: formatIndoorInstructions(route, 'fr'), en: formatIndoorInstructions(route, 'en') },
    warning: requiresFieldCheck ? message(
      'Parcours piéton déduit de plans officiels : libre accès aux escaliers et portes non confirmé sur place. Vérifiez la signalisation avant de l’emprunter.',
      'Walking route inferred from official floor plans: unrestricted access to stairwells and doors has not been confirmed on site. Check posted signs before proceeding.'
    ) : null,
    message: message('Itinéraire calculé avec les liaisons activées dans le réseau; vérifiez l’accès réel.', 'Route calculated using enabled connections in the network; check actual access conditions.')
  }
}

// Analyse statique de cohérence pour les scripts de tests.
export function validateIndoorData() {
  const problems = []
  for (const [code, data] of Object.entries(buildingAccess)) {
    if (new Set(data.levels).size !== data.levels.length) problems.push(`niveaux dupliqués : ${code}`)
    for (const level of data.restrictedLevels || []) {
      if (!data.levels.includes(String(level))) problems.push(`niveau restreint inconnu : ${code}:${level}`)
    }
    for (const e of data.entrances || []) {
      if (!isAllowedLevel(code, e.level) && e.public === true) problems.push(`entrée publique non autorisée : ${code}:${e.level}`)
      if (e.accessible === true && e.hasSteps === true) problems.push(`entrée accessible avec marches : ${code}:${e.level}`)
    }
    if (data.groundLevel != null && !isAllowedLevel(code, data.groundLevel)) problems.push(`groundLevel invalide : ${code}`)
    for (const [zone, levels] of Object.entries(data.zones || {})) {
      for (const level of levels) if (!isAllowedLevel(code, level)) problems.push(`zone invalide : ${code}:${zone}:${level}`)
    }
    for (const link of data.zoneConnections || []) {
      if (!zoneIsAllowed(code, link.level, link.fromZone) || !zoneIsAllowed(code, link.level, link.toZone))
        problems.push(`liaison de zone invalide : ${code}:${link.level}`)
    }
    for (const link of data.verticalConnections || []) {
      if (!isAllowedLevel(code, link.fromLevel) || !isAllowedLevel(code, link.toLevel))
        problems.push(`liaison verticale interdite ou inconnue : ${code}:${link.fromLevel}-${link.toLevel}`)
      if (!zoneIsAllowed(code, link.fromLevel, link.fromZone) || !zoneIsAllowed(code, link.toLevel, link.toZone))
        problems.push(`liaison verticale de zone invalide : ${code}:${link.fromLevel}-${link.toLevel}`)
    }
  }
  for (const link of indoorRoutes) {
    if (!isAllowedLevel(link.from, link.fromLevel) || !isAllowedLevel(link.to, link.toLevel))
      problems.push(`liaison entre bâtiments interdite ou inconnue : ${link.from}:${link.fromLevel}-${link.to}:${link.toLevel}`)
  }
  return problems
}

