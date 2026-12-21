import { useEffect, useMemo, useRef, useState } from 'react'
import { LocateFixed, MapPin, RefreshCw } from 'lucide-react'
import L from 'leaflet'
import { CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet'
import type { GeoPoint } from '../lib/africanGeocoder'

const DEFAULT_MAP_CENTER: GeoPoint = [12.6392, -8.0029]
const USER_POSITION_ICON = L.divIcon({
  className: 'user-position-marker',
  html: '<span style="box-sizing:border-box;display:block;width:26px;height:26px;border:3px solid white;border-radius:50%;background:#2563eb;box-shadow:0 1px 6px rgba(0,0,0,.65)"></span>',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
})

type MapRoute = {
  from: string
  to: string
  fromCoordinates?: GeoPoint | null
  toCoordinates?: GeoPoint | null
}

type NearbyDriverMapPoint = {
  driverId: string
  latitude: number
  longitude: number
  distanceLabel: string
}

type LiveRoute = {
  coordinates: GeoPoint[]
  distanceMeters: number | null
  durationSeconds: number | null
  isFallback: boolean
  loading: boolean
  error: string | null
}

type LiveMapTrackingProps = {
  fullScreen?: boolean
  acceptedDestination?: string | null
  driverPosition?: GeoPoint | null
  clientPosition?: GeoPoint | null
  liveCourseId?: string | null
  userPosition?: GeoPoint | null
  gpsStatusMessage?: string | null
  gpsAccuracy?: number | null
  clientPositionStatus?: string | null
  onRefreshPosition?: () => void
  liveGpsActive?: boolean
  nearbyDrivers?: NearbyDriverMapPoint[]
  route?: MapRoute | null
}

function isValidPoint(point: GeoPoint | null | undefined): point is GeoPoint {
  return Boolean(
    point &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    point[0] >= -90 &&
    point[0] <= 90 &&
    point[1] >= -180 &&
    point[1] <= 180,
  )
}

function isValidLivePoint(point: GeoPoint | null | undefined): point is GeoPoint {
  return isValidPoint(point)
}

async function fetchRoute(start: [number, number], end: [number, number], signal: AbortSignal): Promise<[number, number][]> {
  const startParam = `${start[1]},${start[0]}`
  const endParam = `${end[1]},${end[0]}`
  const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${startParam};${endParam}?overview=full&geometries=geojson`, { signal })

  if (!response.ok) {
    throw new Error('Route OSRM indisponible')
  }

  const payload = await response.json()
  const coordinates = payload?.routes?.[0]?.geometry?.coordinates

  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    return [start, end]
  }

  return coordinates.map(([lng, lat]: [number, number]) => [lat, lng] as [number, number])
}

async function fetchLiveRoute(
  driverPosition: GeoPoint,
  clientPosition: GeoPoint,
  signal: AbortSignal,
): Promise<LiveRoute> {
  const url = `https://router.project-osrm.org/route/v1/driving/${driverPosition[1]},${driverPosition[0]};${clientPosition[1]},${clientPosition[0]}?overview=full&geometries=geojson`
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Le service de calcul OSRM est temporairement indisponible.')

  const payload = await response.json()
  const route = payload?.routes?.[0]
  const rawCoordinates: unknown = route?.geometry?.coordinates
  if (!Array.isArray(rawCoordinates) || rawCoordinates.length === 0) {
    throw new Error('OSRM n’a renvoyé aucun itinéraire routier.')
  }

  const coordinates = rawCoordinates.map((coordinate: unknown) => {
    if (
      !Array.isArray(coordinate) ||
      typeof coordinate[0] !== 'number' ||
      !Number.isFinite(coordinate[0]) ||
      typeof coordinate[1] !== 'number' ||
      !Number.isFinite(coordinate[1])
    ) {
      throw new Error('OSRM a renvoyé une géométrie d’itinéraire invalide.')
    }
    return [coordinate[1], coordinate[0]] as GeoPoint
  })

  if (
    typeof route.distance !== 'number' ||
    !Number.isFinite(route.distance) ||
    typeof route.duration !== 'number' ||
    !Number.isFinite(route.duration)
  ) {
    throw new Error('OSRM a renvoyé une distance ou une durée invalide.')
  }

  return {
    coordinates,
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    isFallback: false,
    loading: false,
    error: null,
  }
}

function formatRouteDistance(meters: number): string {
  return meters < 1000
    ? `${Math.round(meters)} m`
    : `${(meters / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`
}

function formatRouteDuration(seconds: number): string {
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  return remainingMinutes === 0 ? `${hours} h` : `${hours} h ${remainingMinutes} min`
}

function MapResizeFix() {
  const map = useMap()

  useEffect(() => {
    const refreshMap = () => map.invalidateSize()
    refreshMap()

    const firstFrame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(refreshMap)
    })
    const delayedRefresh = window.setTimeout(refreshMap, 150)
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(refreshMap)
    resizeObserver?.observe(map.getContainer())
    window.addEventListener('resize', refreshMap)
    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.clearTimeout(delayedRefresh)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', refreshMap)
    }
  }, [map])

  return null
}

function MapController({
  route,
  liveCourseId,
  liveRoute,
  userPosition,
  driverPosition,
  clientPosition,
  nearbyDrivers,
  mapRef,
  mapStyle,
  onTilesUnavailable,
}: {
  route: MapRoute | null
  liveCourseId: string | null
  liveRoute: LiveRoute | null
  userPosition: GeoPoint | null
  driverPosition: GeoPoint | null
  clientPosition: GeoPoint | null
  nearbyDrivers: NearbyDriverMapPoint[]
  mapRef: React.MutableRefObject<L.Map | null>
  mapStyle: 'streets' | 'satellite'
  onTilesUnavailable: (unavailable: boolean) => void
}) {
  const map = useMap()
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([])
  const fittedCourseKey = useRef<string | null>(null)
  const from = route?.from
  const to = route?.to
  const startPoint = from && isValidPoint(route?.fromCoordinates) ? route.fromCoordinates : null
  const endPoint = to && isValidPoint(route?.toCoordinates) ? route.toCoordinates : null

  useEffect(() => {
    mapRef.current = map
  }, [map, mapRef])

  useEffect(() => {
    if (liveCourseId) {
      setRouteCoordinates([])
      return
    }
    if (startPoint && endPoint) {
      setRouteCoordinates([startPoint, endPoint])
      let active = true
      const controller = new AbortController()
      const fitFrame = window.requestAnimationFrame(() => {
        map.invalidateSize({ pan: false })
        map.fitBounds(L.latLngBounds(startPoint, endPoint), {
          padding: [48, 48],
          maxZoom: 14,
          animate: false,
        })
      })
      const timeoutId = window.setTimeout(() => controller.abort(), 6_000)
      void fetchRoute(startPoint, endPoint, controller.signal).then((coordinates) => {
        if (!active) return
        setRouteCoordinates(coordinates)
      }).catch(() => {
        if (!active || controller.signal.aborted) return
        setRouteCoordinates([startPoint, endPoint])
      })

      return () => {
        active = false
        window.clearTimeout(timeoutId)
        controller.abort()
        window.cancelAnimationFrame(fitFrame)
      }
    }

    setRouteCoordinates([])
  }, [endPoint, liveCourseId, map, mapRef, startPoint])

  useEffect(() => {
    if (!liveCourseId && isValidLivePoint(userPosition)) {
      map.flyTo(userPosition, 17, { duration: 1.2 })
    }
  }, [liveCourseId, map, userPosition])

  useEffect(() => {
    if (!liveCourseId) {
      fittedCourseKey.current = null
      return
    }
    const hasDriverPosition = isValidLivePoint(driverPosition)
    const hasClientPosition = isValidLivePoint(clientPosition)
    if (!hasDriverPosition && !hasClientPosition) return

    const fitKey = `${liveCourseId}:${hasDriverPosition}:${hasClientPosition}`
    if (fittedCourseKey.current === fitKey) return

    const points = [driverPosition, clientPosition].filter(isValidLivePoint)
    if (points.length === 1) {
      map.setView(points[0], 16, { animate: false })
    } else {
      map.fitBounds(L.latLngBounds(points), {
        padding: [48, 48],
        maxZoom: 16,
        animate: false,
      })
    }
    fittedCourseKey.current = fitKey
  }, [clientPosition, driverPosition, liveCourseId, map])

  const displayedRouteCoordinates = liveCourseId
    ? liveRoute?.coordinates ?? []
    : routeCoordinates
  const isLiveFallback = Boolean(liveCourseId && liveRoute?.isFallback)

  return (
    <>
      <MapResizeFix />
      {mapStyle === 'streets' ? (
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          eventHandlers={{
            tileerror: () => onTilesUnavailable(true),
            tileload: () => onTilesUnavailable(false),
          }}
          maxZoom={19}
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
      ) : (
        <>
          <TileLayer
            attribution='Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
            eventHandlers={{
              tileerror: () => onTilesUnavailable(true),
              tileload: () => onTilesUnavailable(false),
            }}
            maxZoom={19}
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          />
          <TileLayer
            attribution='Labels &copy; Esri — Source: Esri, HERE, Garmin, OpenStreetMap contributors'
            maxZoom={19}
            url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            zIndex={450}
          />
        </>
      )}

      {displayedRouteCoordinates.length > 1 ? (
        <Polyline
          pathOptions={{
            color: isLiveFallback ? '#d97706' : '#1565c0',
            weight: 6,
            opacity: 0.95,
            lineCap: 'round',
            lineJoin: 'round',
            ...(isLiveFallback ? { dashArray: '8 10' } : {}),
          }}
          positions={displayedRouteCoordinates}
        />
      ) : null}
      {!liveCourseId && isValidLivePoint(userPosition) ? (
        <Marker icon={USER_POSITION_ICON} position={userPosition}>
          <Popup>Votre position</Popup>
        </Marker>
      ) : null}

      {!liveCourseId ? nearbyDrivers.filter((driver) => isValidLivePoint([driver.latitude, driver.longitude])).map((driver) => (
        <CircleMarker
          center={[driver.latitude, driver.longitude]}
          key={driver.driverId}
          pathOptions={{ color: '#14532d', fillColor: '#4ade80', fillOpacity: 1, weight: 3 }}
          radius={9}
        >
          <Tooltip direction="top" offset={[0, -8]} permanent>{driver.distanceLabel}</Tooltip>
          <Popup>Conducteur disponible · {driver.distanceLabel}</Popup>
        </CircleMarker>
      )) : null}

      {liveCourseId && isValidLivePoint(driverPosition) ? (
        <CircleMarker center={driverPosition} pathOptions={{ color: '#123b73', fillColor: '#2563eb', fillOpacity: 1, weight: 3 }} radius={11}>
          <Tooltip direction="top" offset={[0, -8]} permanent>Conducteur</Tooltip>
          <Popup>Position du conducteur · GPS en direct</Popup>
        </CircleMarker>
      ) : null}

      {liveCourseId && isValidLivePoint(clientPosition) ? (
        <CircleMarker center={clientPosition} pathOptions={{ color: '#9a3412', fillColor: '#f97316', fillOpacity: 1, weight: 3 }} radius={11}>
          <Tooltip direction="top" offset={[0, -8]} permanent>Client</Tooltip>
          <Popup>Position du client · GPS en direct</Popup>
        </CircleMarker>
      ) : null}
    </>
  )
}

export function LiveMapTracking({
  fullScreen = false,
  acceptedDestination = null,
  driverPosition = null,
  clientPosition = null,
  liveCourseId = null,
  userPosition = null,
  gpsStatusMessage = null,
  gpsAccuracy = null,
  clientPositionStatus = null,
  onRefreshPosition,
  liveGpsActive = false,
  nearbyDrivers = [],
  route = null,
}: LiveMapTrackingProps) {
  const mapRef = useRef<L.Map | null>(null)
  const [mapStyle, setMapStyle] = useState<'streets' | 'satellite'>('streets')
  const [liveRoute, setLiveRoute] = useState<LiveRoute | null>(null)
  const [tilesUnavailable, setTilesUnavailable] = useState(false)
  const driverLatitude = driverPosition?.[0] ?? null
  const driverLongitude = driverPosition?.[1] ?? null
  const clientLatitude = clientPosition?.[0] ?? null
  const clientLongitude = clientPosition?.[1] ?? null
  const initialCenter = useMemo(() => {
    if (liveCourseId) {
      return [clientPosition, driverPosition].find(isValidLivePoint) ?? DEFAULT_MAP_CENTER
    }
    return isValidLivePoint(userPosition) ? userPosition : DEFAULT_MAP_CENTER
  }, [clientPosition, driverPosition, liveCourseId, userPosition])
  const initialZoom = isValidLivePoint(userPosition) ||
    (liveCourseId && [clientPosition, driverPosition].some(isValidLivePoint))
    ? 17
    : 12
  useEffect(() => {
    if (
      !liveCourseId ||
      !isValidLivePoint(driverPosition) ||
      !isValidLivePoint(clientPosition)
    ) {
      setLiveRoute(null)
      return
    }

    const start = driverPosition
    const end = clientPosition
    const controller = new AbortController()
    setLiveRoute({
      coordinates: [start, end],
      distanceMeters: null,
      durationSeconds: null,
      isFallback: true,
      loading: true,
      error: null,
    })
    void fetchLiveRoute(start, end, controller.signal).then((result) => {
      if (!controller.signal.aborted) setLiveRoute(result)
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return
      setLiveRoute({
        coordinates: [start, end],
        distanceMeters: null,
        durationSeconds: null,
        isFallback: true,
        loading: false,
        error: error instanceof Error ? error.message : 'Le calcul de l’itinéraire a échoué.',
      })
    })

    return () => controller.abort()
  }, [clientLatitude, clientLongitude, driverLatitude, driverLongitude, liveCourseId])

  useEffect(() => {
    const handleOnline = () => setTilesUnavailable(false)
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [])

  const centerOnUserLocation = () => {
    if (isValidLivePoint(userPosition)) mapRef.current?.flyTo(userPosition, 17, { duration: 1.2 })
  }

  return (
    <section
      aria-label={liveCourseId
        ? 'Carte, trajet routier en direct du conducteur au client'
        : route
          ? `Carte satellite, de ${route.from} à ${route.to}`
          : acceptedDestination
            ? `Carte satellite, itinéraire vers ${acceptedDestination}`
            : 'Carte satellite'}
      className={fullScreen
        ? 'relative h-full min-h-0 flex-1 overflow-hidden bg-[#e9efe3]'
        : 'relative min-h-[280px] flex-1 overflow-hidden rounded-3xl border border-[#e1e8de] bg-[#e9efe3] shadow-[0_12px_32px_rgba(24,45,32,0.08)] sm:min-h-[340px] lg:min-h-0'}
    >
      <div className="absolute inset-0">
        <MapContainer center={initialCenter} className="h-full w-full" maxZoom={19} scrollWheelZoom zoom={initialZoom}>
          <MapController
            clientPosition={clientPosition}
            driverPosition={driverPosition}
            liveCourseId={liveCourseId}
            liveRoute={liveRoute}
            mapRef={mapRef}
            mapStyle={mapStyle}
            nearbyDrivers={nearbyDrivers}
            onTilesUnavailable={setTilesUnavailable}
            route={route}
            userPosition={userPosition}
          />
        </MapContainer>
      </div>

      <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2 rounded-2xl border border-white/70 bg-white/90 p-2 shadow-sm backdrop-blur sm:inset-x-5 sm:top-5 sm:px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#e8f4eb] text-[#24845c]">
            <MapPin aria-hidden="true" className="size-3.5" fill="currentColor" />
          </span>
          <span className="min-w-0">
            <span className="block text-[11px] font-bold leading-tight text-[#34433a]">
              {mapStyle === 'streets' ? 'Carte des rues' : 'Carte satellite'}
            </span>
            <span aria-live="polite" className="block truncate text-[10px] leading-tight text-[#879188]" title={gpsStatusMessage ?? undefined}>
              {gpsStatusMessage
                ? gpsStatusMessage
                : isValidLivePoint(userPosition)
                  ? gpsAccuracy !== null
                    ? `GPS actif · précision ±${Math.round(gpsAccuracy)} m`
                    : liveGpsActive ? 'GPS en direct actif' : 'Position GPS reçue'
                  : 'GPS en cours d’acquisition…'}
            </span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            aria-label="Afficher le plan des rues"
            aria-pressed={mapStyle === 'streets'}
            className={`min-h-9 rounded-lg px-2 text-[10px] font-semibold ${mapStyle === 'streets' ? 'bg-[#24845c] text-white' : 'bg-white text-[#526057]'}`}
            onClick={() => setMapStyle('streets')}
            type="button"
          >
            Rues
          </button>
          <button
            aria-label="Afficher la carte satellite"
            aria-pressed={mapStyle === 'satellite'}
            className={`min-h-9 rounded-lg px-2 text-[10px] font-semibold ${mapStyle === 'satellite' ? 'bg-[#24845c] text-white' : 'bg-white text-[#526057]'}`}
            onClick={() => setMapStyle('satellite')}
            type="button"
          >
            Satellite
          </button>
          <button
            aria-label="Actualiser ma position"
            className="grid min-h-9 min-w-9 place-items-center rounded-xl border border-white/80 bg-white px-2 text-[#526057] shadow-sm transition hover:text-[#24845c] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!navigator.geolocation}
            onClick={onRefreshPosition}
            type="button"
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </div>

      <button
        aria-label="Centrer la carte sur ma position"
        className="absolute bottom-14 right-4 grid size-10 place-items-center rounded-xl border border-white/80 bg-white/90 text-[#526057] shadow-sm backdrop-blur transition hover:text-[#24845c] disabled:cursor-not-allowed disabled:opacity-50 sm:bottom-16 sm:right-5"
        onClick={centerOnUserLocation}
        disabled={!isValidLivePoint(userPosition)}
        type="button"
      >
        <LocateFixed aria-hidden="true" className="size-[18px]" />
      </button>

      {acceptedDestination && !liveCourseId ? (
        <div aria-live="polite" className="absolute right-4 top-[72px] max-w-[min(65%,260px)] rounded-xl border border-[#d6e7d8] bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:right-5 sm:top-[76px]">
          <p className="text-[10px] font-bold uppercase tracking-wide text-[#24845c]">Course acceptée</p>
          <p className="mt-0.5 truncate text-xs font-semibold text-[#34433a]">Itinéraire · {acceptedDestination}</p>
        </div>
      ) : null}

      {liveCourseId ? (
        <div aria-live="polite" className="absolute right-4 top-[72px] max-w-[min(70%,280px)] rounded-xl border border-[#d6e7d8] bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:right-5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-[#24845c]">Trajet routier en direct</p>
          <p className="mt-0.5 text-xs font-semibold text-[#34433a]">
            {!isValidLivePoint(driverPosition) || !isValidLivePoint(clientPosition)
              ? 'En attente des deux positions GPS…'
              : !liveRoute || liveRoute.loading
                ? 'Calcul du trajet…'
                : liveRoute &&
                  liveRoute.distanceMeters !== null &&
                  liveRoute.durationSeconds !== null &&
                  !liveRoute.isFallback
                  ? `${formatRouteDistance(liveRoute.distanceMeters)} · arrivée estimée ${formatRouteDuration(liveRoute.durationSeconds)}`
                  : 'OSRM indisponible · ligne directe'}
          </p>
        </div>
      ) : null}

      {tilesUnavailable ? (
        <p aria-live="polite" className="absolute left-1/2 top-1/2 z-[500] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white/95 px-4 py-3 text-center text-xs font-semibold text-[#526057] shadow-lg">
          Fond de carte indisponible hors connexion · les repères et le trajet restent visibles
        </p>
      ) : null}

      {liveCourseId && clientPositionStatus ? (
        <div aria-live="polite" className="absolute bottom-14 left-4 max-w-[min(75%,360px)] rounded-xl border border-[#d6e7d8] bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:bottom-5 sm:left-5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-[#24845c]">GPS du client</p>
          <p className="mt-0.5 text-xs font-semibold text-[#34433a]">{clientPositionStatus}</p>
        </div>
      ) : null}

      {!liveCourseId ? <div className="pointer-events-none absolute bottom-4 left-4 flex items-center gap-2 rounded-full bg-white/90 px-3 py-2 text-[11px] font-medium text-[#536257] shadow-sm backdrop-blur sm:bottom-5 sm:left-5">
        <span className="size-2 rounded-full bg-[#24845c]" />
        Chauffeurs à proximité
      </div> : null}
      <div className="pointer-events-none absolute bottom-4 right-4 rounded-full bg-white/85 px-2.5 py-1.5 text-[10px] font-medium text-[#849087] backdrop-blur sm:bottom-5 sm:right-5">
        {mapStyle === 'streets' ? 'OpenStreetMap' : 'Imagerie Esri'}
      </div>
    </section>
  )
}
