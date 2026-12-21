import { LiveMapTracking } from './LiveMapTracking'
import type { GeoPoint } from '../lib/africanGeocoder'

type MapBackgroundProps = {
  userPosition: GeoPoint | null
  acceptedDestination?: string | null
  driverPosition?: GeoPoint | null
  clientPosition?: GeoPoint | null
  liveCourseId?: string | null
  clientPositionStatus?: string | null
  gpsStatusMessage?: string | null
  gpsAccuracy?: number | null
  liveGpsActive?: boolean
  nearbyDrivers?: Array<{
    driverId: string
    latitude: number
    longitude: number
    distanceLabel: string
  }>
  route?: {
    from: string
    to: string
    fromCoordinates?: GeoPoint | null
    toCoordinates?: GeoPoint | null
  } | null
  onRefreshPosition?: () => void
}

export function MapBackground({
  userPosition,
  acceptedDestination,
  driverPosition,
  clientPosition,
  liveCourseId,
  clientPositionStatus,
  gpsStatusMessage,
  gpsAccuracy,
  liveGpsActive,
  nearbyDrivers,
  route,
  onRefreshPosition,
}: MapBackgroundProps) {
  return (
    <div aria-label="Carte interactive autour de votre position" className="fixed inset-0 z-0 h-[100dvh] w-full">
      <LiveMapTracking
        fullScreen
        acceptedDestination={acceptedDestination}
        clientPosition={clientPosition}
        clientPositionStatus={clientPositionStatus}
        driverPosition={driverPosition}
        liveCourseId={liveCourseId}
        gpsAccuracy={gpsAccuracy}
        gpsStatusMessage={gpsStatusMessage}
        liveGpsActive={liveGpsActive}
        nearbyDrivers={nearbyDrivers}
        onRefreshPosition={onRefreshPosition}
        route={route}
        userPosition={userPosition}
      />
    </div>
  )
}
