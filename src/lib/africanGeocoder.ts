export type GeoPoint = [number, number]

export type PlaceSearchResult = {
  id: string
  label: string
  coordinates: GeoPoint
}

type PhotonFeature = {
  geometry?: {
    coordinates?: unknown
  }
  properties?: {
    osm_id?: unknown
    osm_type?: unknown
    name?: unknown
    housenumber?: unknown
    street?: unknown
    district?: unknown
    city?: unknown
    town?: unknown
    village?: unknown
    state?: unknown
    country?: unknown
  }
}

const AFRICA_BOUNDS = {
  minLatitude: -37,
  maxLatitude: 38,
  minLongitude: -26,
  maxLongitude: 60,
}

export async function searchAfricanPlaces(query: string, signal?: AbortSignal): Promise<PlaceSearchResult[]> {
  const params = new URLSearchParams({
    q: query.trim(),
    limit: '12',
    lang: 'fr',
    lat: '0',
    lon: '20',
    bbox: '-26,-37,60,38',
  })
  const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal })
  if (!response.ok) {
    throw new Error(`Le service de recherche de lieux a répondu ${response.status}.`)
  }

  const payload: unknown = await response.json()
  if (typeof payload !== 'object' || payload === null || !('features' in payload) || !Array.isArray(payload.features)) {
    throw new Error('Le service de recherche a renvoyé un résultat invalide.')
  }

  return parsePhotonPlaces(payload.features)
}

export async function reverseGeocodeAfricanPlace(
  coordinates: GeoPoint,
  signal?: AbortSignal,
): Promise<PlaceSearchResult | null> {
  const params = new URLSearchParams({
    lat: String(coordinates[0]),
    lon: String(coordinates[1]),
    lang: 'fr',
  })
  const response = await fetch(`https://photon.komoot.io/reverse?${params}`, { signal })
  if (!response.ok) {
    throw new Error(`Le service de recherche de lieux a répondu ${response.status}.`)
  }

  const payload: unknown = await response.json()
  if (typeof payload !== 'object' || payload === null || !('features' in payload) || !Array.isArray(payload.features)) {
    throw new Error('Le service de recherche a renvoyé un résultat invalide.')
  }

  return parsePhotonPlaces(payload.features)[0] ?? null
}

function parsePhotonPlaces(features: unknown[]): PlaceSearchResult[] {
  return features.flatMap((rawFeature: unknown, index: number) => {
    if (typeof rawFeature !== 'object' || rawFeature === null) return []
    const feature = rawFeature as PhotonFeature
    const rawCoordinates = feature.geometry?.coordinates
    const properties = feature.properties
    if (
      !Array.isArray(rawCoordinates) ||
      typeof rawCoordinates[0] !== 'number' ||
      typeof rawCoordinates[1] !== 'number' ||
      !Number.isFinite(rawCoordinates[0]) ||
      !Number.isFinite(rawCoordinates[1]) ||
      !properties
    ) return []

    const [longitude, latitude] = rawCoordinates
    if (
      latitude < AFRICA_BOUNDS.minLatitude ||
      latitude > AFRICA_BOUNDS.maxLatitude ||
      longitude < AFRICA_BOUNDS.minLongitude ||
      longitude > AFRICA_BOUNDS.maxLongitude
    ) return []

    const labelParts = [
      [properties.housenumber, properties.street].filter(isNonEmptyString).join(' '),
      properties.name,
      properties.district,
      properties.city || properties.town || properties.village,
      properties.state,
      properties.country,
    ].filter(isNonEmptyString)
    const label = [...new Set(labelParts)].join(', ')
    if (!label) return []

    return [{
      id: `${String(properties.osm_type ?? 'place')}-${String(properties.osm_id ?? index)}`,
      label,
      coordinates: [latitude, longitude] as GeoPoint,
    }]
  })
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
