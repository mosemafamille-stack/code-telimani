import { useEffect, useMemo, useState } from 'react'
import type { GeoPoint } from '../lib/africanGeocoder'

type PriceEstimatorProps = {
  value: string
  fromCoordinates: GeoPoint | null
  toCoordinates: GeoPoint | null
  onChange: (value: string) => void
}

export function getHaversineDistanceKm(from: GeoPoint, to: GeoPoint): number {
  const radians = (degrees: number) => degrees * Math.PI / 180
  const [fromLatitude, fromLongitude] = from.map(radians)
  const [toLatitude, toLongitude] = to.map(radians)
  const latitudeDifference = toLatitude - fromLatitude
  const longitudeDifference = toLongitude - fromLongitude
  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDifference / 2) ** 2
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, haversine)))
}

function roundTo250(value: number): number {
  return Math.round(value / 250) * 250
}

export function PriceEstimator({ value, fromCoordinates, toCoordinates, onChange }: PriceEstimatorProps) {
  const straightDistanceKm = useMemo(
    () => fromCoordinates && toCoordinates ? getHaversineDistanceKm(fromCoordinates, toCoordinates) : null,
    [fromCoordinates, toCoordinates],
  )
  const [roadDistanceKm, setRoadDistanceKm] = useState<number | null>(null)

  useEffect(() => {
    if (!fromCoordinates || !toCoordinates) {
      setRoadDistanceKm(null)
      return
    }

    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), 5_000)
    const start = `${fromCoordinates[1]},${fromCoordinates[0]}`
    const end = `${toCoordinates[1]},${toCoordinates[0]}`
    void fetch(`https://router.project-osrm.org/route/v1/driving/${start};${end}?overview=false`, {
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return null
      const payload: unknown = await response.json()
      if (typeof payload !== 'object' || payload === null || !('routes' in payload) || !Array.isArray(payload.routes)) return null
      const route: unknown = payload.routes[0]
      if (typeof route !== 'object' || route === null || !('distance' in route)) return null
      return typeof route.distance === 'number' && Number.isFinite(route.distance) && route.distance >= 0
        ? route.distance / 1000
        : null
    }).then((distance) => {
      if (!controller.signal.aborted) setRoadDistanceKm(distance)
    }).catch(() => {
      if (!controller.signal.aborted) setRoadDistanceKm(null)
    })

    return () => {
      window.clearTimeout(timeoutId)
      controller.abort()
    }
  }, [fromCoordinates, toCoordinates])

  const distanceKm = roadDistanceKm ?? straightDistanceKm
  const suggestedFare = distanceKm === null
    ? null
    : {
        low: Math.max(500, roundTo250(distanceKm * 250)),
        high: Math.max(750, roundTo250(distanceKm * 350)),
      }

  function adjustPrice(amount: number): void {
    const currentPrice = Number(value)
    const nextPrice = (Number.isSafeInteger(currentPrice) && currentPrice > 0 ? currentPrice : 0) + amount
    onChange(String(Math.max(250, nextPrice)))
  }

  return (
    <div>
      <label className="flex min-h-[58px] items-center gap-3 rounded-xl border border-[#e8ebe5] bg-[#fbfcfa] px-3.5 transition focus-within:border-[#70b18a] focus-within:ring-2 focus-within:ring-[#2b8a5d]/10">
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-[#929b93]">Prix proposé (FCFA)</span>
          <input
            className="mt-0.5 w-full bg-transparent text-sm font-medium text-[#28372d] outline-none placeholder:text-[#a0a8a1]"
            min="1"
            onChange={(event) => onChange(event.target.value)}
            placeholder="Ex. 1 500"
            required
            step="1"
            type="number"
            value={value}
          />
        </span>
      </label>

      <div aria-label="Prix rapides en FCFA" className="mt-2 flex flex-wrap gap-2">
        {[-250, 500, 1000, 1500, 2000, 250].map((amount) => (
          <button
            className="min-h-10 rounded-full border border-[#d7e5d9] bg-white px-3 text-xs font-bold text-[#236844] transition hover:bg-[#edf8f0]"
            key={amount}
            onClick={() => amount === -250 || amount === 250 ? adjustPrice(amount) : onChange(String(amount))}
            type="button"
          >
            {amount === -250 ? '−250' : amount === 250 ? '+250' : new Intl.NumberFormat('fr-FR').format(amount)}
          </button>
        ))}
      </div>
      {suggestedFare ? (
        <p aria-live="polite" className="mt-2 text-xs font-medium text-[#526057]">
          Tarif habituel indicatif : {new Intl.NumberFormat('fr-FR').format(suggestedFare.low)} – {new Intl.NumberFormat('fr-FR').format(Math.max(suggestedFare.low + 250, suggestedFare.high))} FCFA
          {' '} (≈ {distanceKm?.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km)
        </p>
      ) : (
        <p className="mt-2 text-xs text-[#77827a]">Sélectionnez le départ et la destination sur la carte pour estimer le tarif.</p>
      )}
    </div>
  )
}
