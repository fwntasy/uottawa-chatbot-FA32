
import { buildings } from '../data/buildings.js'
import { indoorRoutes } from '../data/indoorRoutes.js'

function normalizeText(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function findBuilding(text) {
  if (!text || typeof text !== 'string') return null

  const search = normalizeText(text)

  const matches = buildings.filter(building =>
    building.names.some(name => {
      const normalizedName = normalizeText(name)

      return search === normalizedName ||
        search.includes(normalizedName)
    })
  )

  return matches.length === 1 ? matches[0] : null
}



export function findBuildingsInText(text) {
  if (!text || typeof text !== 'string') return []

  const search = normalizeText(text)

  return buildings
    .map(building => {
      const searchTerms = [
        building.code,
        ...building.names
      ]

      const positions = searchTerms
        .map(term => {
          const normalizedTerm = normalizeText(term)
          const escapedTerm = normalizedTerm.replace(
            /[.*+?^${}()|[\]\\]/g,
            '\\$&'
          )

          const regex = new RegExp(
            `(^|[^a-z0-9])${escapedTerm}(?=$|[^a-z0-9])`,
            'g'
          )

          const match = regex.exec(search)
          return match ? match.index : -1
        })
        .filter(position => position >= 0)

      return {
        building,
        position: positions.length > 0 ? Math.min(...positions) : -1
      }
    })
    .filter(result => result.position >= 0)
    .sort((a, b) => a.position - b.position)
    .map(result => result.building)
}



export function generateGoogleMapsLink(
  origin,
  destination,
  mode = 'walking'
) {
  if (!origin || !destination) {
    throw new Error('Le départ et la destination sont obligatoires.')
  }

  const params = new URLSearchParams({
    api: '1',
    origin,
    destination,
    travelmode: mode
  })

  return `https://www.google.com/maps/dir/?${params.toString()}`
}

export function generateRoute(origin, destination) {
  if (!origin || !destination) {
    throw new Error('Le départ et la destination sont obligatoires.')
  }

  return {
    origin: origin.address,
    destination: destination.address,
    originName: origin.names[0],
    destinationName: destination.names[0],
    mode: 'walking',
    url: generateGoogleMapsLink(
      origin.address,
      destination.address,
      'walking'
    )
  }
}

export function wantsIndoorRoute(text) {
  if (!text || typeof text !== 'string') return false

  const normalized = normalizeText(text)

const indoorKeywords = [
  // Français
  'rester a l interieur',
  'restant a l interieur',
  'en restant a l interieur',
  'rester a interieur',
  'sans sortir dehors',
  'sans sortir',
  'par les tunnels',
  'par les passerelles',
  'chemin interieur',
  'trajet interieur',
  'a l interieur',
  'a interieur',
  'eviter le froid',
  'chemin le plus chaud',
  'par l interieur',
  'interieur',

  // Anglais
  'stay indoors',
  'staying indoors',
  'inside the buildings',
  'without going outside',
  'without going outdoors',
  'avoid going outside',
  'avoid the cold',
  'through the tunnels',
  'through the skybridges',
  'indoor route',
  'indoors',
  'inside'
]

  return indoorKeywords.some(keyword =>
    normalized.includes(keyword)
  )
}


export function wantsOutdoorRoute(text) {
  if (!text || typeof text !== 'string') return false

  const normalized = normalizeText(text)

  const outdoorKeywords = [
    // Français
    'a l exterieur',
    'a exterieur',
    'par l exterieur',
    'par exterieur',
    'trajet exterieur',
    'chemin exterieur',
    'itineraire exterieur',
    'dehors',
    'en passant dehors',
    'par la rue',
    'google maps',

    // Anglais
    'outdoor route',
    'outdoor path',
    'outdoor walking route',
    'outside',
    'outdoors',
    'via the street'
  ]

  return outdoorKeywords.some(keyword =>
    normalized.includes(keyword)
  )
}

export function wantsNavigation(text) {
  if (!text || typeof text !== 'string') return false

  const normalized = normalizeText(text)

  return [
    'comment aller',
    'comment me rendre',
    'comment se rendre',
    'comment rejoindre',
    'itineraire',
    'trajet',
    'chemin',
    'aller de',
    'aller du',
    'me rendre',
    'se rendre',
    'how to get',
    'how do i get',
    'directions',
    'route from',
    'get from',
    'go from'
  ].some(keyword => normalized.includes(keyword)) ||
    wantsIndoorRoute(text) ||
    wantsOutdoorRoute(text)
}

export function extractRouteLevels(text) {
  if (!text || typeof text !== 'string') {
    return { startLevel: null, destinationLevel: null }
  }

  const normalized = normalizeText(text)

  const pattern =
    /\b(?:niveau|etage|level|floor)\s*(00|0|[1-9]\d*)\b/g

  const levels = [...normalized.matchAll(pattern)]
    .map(match => match[1])

  return {
    startLevel: levels[0] ?? null,
    destinationLevel: levels[1] ?? null
  }
}

