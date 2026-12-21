import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDownUp, ArrowRight, Bike, CalendarDays, CarFront, Clock3, MapPin, Navigation, Search, ChevronDown } from 'lucide-react'
import type { RideRoute, SavedRoute, VehicleType } from '../types'
import { reverseGeocodeAfricanPlace, searchAfricanPlaces, type GeoPoint, type PlaceSearchResult } from '../lib/africanGeocoder'
import { BamakoShortcuts, rememberRecentDestination, type ShortcutDestination } from './BamakoShortcuts'
import { PriceEstimator } from './PriceEstimator'

type RideFormProps = {
  onSubmit: (route: RideRoute) => Promise<void>
  quickFill: SavedRoute | null
  pickupPosition?: GeoPoint | null
  vehicleType: VehicleType
  onVehicleTypeChange: (vehicleType: VehicleType) => void
  sheetCollapsed?: boolean
  onToggleSheet?: () => void
  onRoutePreview?: (route: { from: string; to: string; fromCoordinates: GeoPoint | null; toCoordinates: GeoPoint | null } | null) => void
}

export function RideForm({
  onSubmit,
  quickFill,
  pickupPosition = null,
  vehicleType,
  onVehicleTypeChange,
  sheetCollapsed = false,
  onToggleSheet,
  onRoutePreview,
}: RideFormProps) {
  const [from, setFrom] = useState(quickFill?.from ?? '')
  const [to, setTo] = useState(quickFill?.to ?? '')
  const [scheduled, setScheduled] = useState(false)
  const [priceFcfa, setPriceFcfa] = useState('')
  const [fromPlace, setFromPlace] = useState<PlaceSearchResult | null>(null)
  const [toPlace, setToPlace] = useState<PlaceSearchResult | null>(null)
  const [isPickupEditable, setIsPickupEditable] = useState(true)
  const [pickupLocationError, setPickupLocationError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const pickupManuallyEdited = useRef(Boolean(quickFill?.from.trim()))
  const pickupAutomaticallySet = useRef(Boolean(quickFill?.from.trim()))
  const pickupLookupRequest = useRef(0)

  function publishRoutePreview(
    nextFrom: string,
    nextFromPlace: PlaceSearchResult | null,
    nextTo: string,
    nextToPlace: PlaceSearchResult | null,
  ): void {
    if (!nextFrom.trim() && !nextTo.trim()) {
      onRoutePreview?.(null)
      return
    }
    onRoutePreview?.({
      from: nextFrom.trim(),
      to: nextTo.trim(),
      fromCoordinates: nextFromPlace?.label === nextFrom.trim() ? nextFromPlace.coordinates : null,
      toCoordinates: nextToPlace?.label === nextTo.trim() ? nextToPlace.coordinates : null,
    })
  }

  async function useCurrentPosition(position: GeoPoint): Promise<void> {
    const requestId = ++pickupLookupRequest.current
    pickupManuallyEdited.current = false
    pickupAutomaticallySet.current = true
    setIsPickupEditable(false)
    setPickupLocationError(null)

    const fallbackLabel = `Position actuelle (${position[0].toFixed(5)}, ${position[1].toFixed(5)})`
    setFrom(fallbackLabel)
    setFromPlace({
      id: 'gps-current-position',
      label: fallbackLabel,
      coordinates: position,
    })
    publishRoutePreview(fallbackLabel, { id: 'gps-current-position', label: fallbackLabel, coordinates: position }, to, toPlace)

    try {
      const place = await reverseGeocodeAfricanPlace(position)
      if (requestId !== pickupLookupRequest.current || pickupManuallyEdited.current) return
      if (place) {
        setFrom(place.label)
        setFromPlace({ ...place, coordinates: position })
        publishRoutePreview(place.label, { ...place, coordinates: position }, to, toPlace)
      } else {
        setPickupLocationError('Lieu GPS non identifié ; les coordonnées seront utilisées pour votre départ.')
      }
    } catch (error) {
      if (requestId !== pickupLookupRequest.current || pickupManuallyEdited.current) return
      setPickupLocationError(error instanceof Error
        ? `Le lieu GPS n’a pas pu être identifié : ${error.message}`
        : 'Le lieu GPS n’a pas pu être identifié ; les coordonnées seront utilisées.')
    }
  }

  useEffect(() => {
    if (!pickupPosition || pickupAutomaticallySet.current || pickupManuallyEdited.current) return
    void useCurrentPosition(pickupPosition)
  }, [pickupPosition])

  function handlePickupValueChange(value: string): void {
    pickupLookupRequest.current += 1
    pickupManuallyEdited.current = true
    pickupAutomaticallySet.current = true
    setIsPickupEditable(true)
    setPickupLocationError(null)
    setFrom(value)
    publishRoutePreview(value, null, to, toPlace)
  }

  function enableManualPickupEdit(): void {
    pickupLookupRequest.current += 1
    pickupManuallyEdited.current = true
    pickupAutomaticallySet.current = true
    setIsPickupEditable(true)
    setPickupLocationError(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsedPrice = Number(priceFcfa)
    if (!from.trim() || !to.trim() || !Number.isSafeInteger(parsedPrice) || parsedPrice <= 0) return

    setIsSubmitting(true)
    setSubmitError(null)
    try {
      await onSubmit({
        from: from.trim(),
        to: to.trim(),
        vehicleType,
        fromCoordinates: fromPlace?.label === from.trim() ? fromPlace.coordinates : null,
        toCoordinates: toPlace?.label === to.trim() ? toPlace.coordinates : null,
        scheduled,
        priceFcfa: parsedPrice,
      })
      rememberRecentDestination({
        label: to.trim(),
        coordinates: toPlace?.label === to.trim() ? toPlace.coordinates : null,
      })
      onRoutePreview?.(null)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'La création de la course a échoué.')
    } finally {
      setIsSubmitting(false)
    }
  }

  function swapLocations() {
    pickupLookupRequest.current += 1
    pickupManuallyEdited.current = true
    pickupAutomaticallySet.current = true
    setIsPickupEditable(true)
    setPickupLocationError(null)
    setFrom(to)
    setTo(from)
    setFromPlace(toPlace)
    setToPlace(fromPlace)
    publishRoutePreview(to, toPlace, from, fromPlace)
  }

  function selectShortcut(destination: ShortcutDestination): void {
    const place = destination.coordinates
      ? { id: `shortcut-${destination.label}`, label: destination.label, coordinates: destination.coordinates }
      : null
    setTo(destination.label)
    setToPlace(place)
    publishRoutePreview(from, fromPlace, destination.label, place)
  }

  function handleDestinationChange(value: string): void {
    setTo(value)
    setToPlace(null)
    publishRoutePreview(from, fromPlace, value, null)
  }

  function handlePickupPlaceSelect(place: PlaceSearchResult | null): void {
    setFromPlace(place)
    publishRoutePreview(from, place, to, toPlace)
  }

  function handleDestinationPlaceSelect(place: PlaceSearchResult | null): void {
    setToPlace(place)
    publishRoutePreview(from, fromPlace, to, place)
  }

  function handlePriceChange(value: string): void {
    setPriceFcfa(value)
  }

  return (
    <section aria-labelledby="ride-form-title" className={`rounded-t-3xl border border-[#e8ebe5] bg-white p-4 shadow-[0_8px_24px_rgba(24,45,32,0.05)] sm:rounded-3xl sm:p-6 ${sheetCollapsed ? 'pb-3' : ''}`}>
      {onToggleSheet ? (
        <button
          aria-expanded={!sheetCollapsed}
          aria-label={sheetCollapsed ? 'Déplier le formulaire de course' : 'Replier le formulaire de course'}
          className="mx-auto mb-2 flex min-h-8 w-full items-center justify-center sm:hidden"
          onClick={onToggleSheet}
          type="button"
        >
          <span className="flex h-1 w-10 items-center justify-center rounded-full bg-[#aab5ac]">
            <ChevronDown aria-hidden="true" className={`size-4 text-[#526057] ${sheetCollapsed ? 'rotate-180' : ''}`} />
          </span>
        </button>
      ) : null}
      <div className="flex items-start justify-between gap-3" onClick={sheetCollapsed ? onToggleSheet : undefined}>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#24845c]">Votre course</p>
          <h2 id="ride-form-title" className="mt-1 text-xl font-semibold tracking-[-0.035em] sm:text-[1.4rem]">Où allez-vous&nbsp;?</h2>
        </div>
        <div className="grid size-10 place-items-center rounded-xl bg-[#edf6ef] text-[#24845c]">
          <Navigation aria-hidden="true" className="size-[19px]" />
        </div>
      </div>

      {!sheetCollapsed ? <form className="mt-5" onSubmit={handleSubmit}>
        <div className="space-y-2.5">
          <LocationSearchField
            id="ride-pickup"
            label="Départ · ville, quartier, pays"
            onPlaceSelect={handlePickupPlaceSelect}
            onValueChange={handlePickupValueChange}
            placeholder="Saisissez un lieu en Afrique"
            readOnly={!isPickupEditable}
            value={from}
          />
          {!isPickupEditable ? (
            <button
              className="px-2 text-xs font-semibold text-[#24845c] hover:underline"
              onClick={enableManualPickupEdit}
              type="button"
            >
              Modifier manuellement
            </button>
          ) : pickupPosition ? (
            <button
              className="px-2 text-xs font-semibold text-[#24845c] hover:underline"
              onClick={() => void useCurrentPosition(pickupPosition)}
              type="button"
            >
              Utiliser ma position actuelle
            </button>
          ) : null}
          {pickupLocationError ? (
            <p aria-live="polite" className="px-2 text-xs text-[#77827a]">{pickupLocationError}</p>
          ) : null}

          <div className="flex justify-end">
            <button
              aria-label="Inverser le départ et l'arrivée"
              className="grid size-8 place-items-center rounded-lg border border-[#e8ebe5] bg-white text-[#748077] shadow-sm transition hover:border-[#b8d8c2] hover:text-[#24845c]"
              onClick={swapLocations}
              type="button"
            >
              <ArrowDownUp aria-hidden="true" className="size-4" />
            </button>
          </div>

          <LocationSearchField
            id="ride-destination"
            label="Destination · ville, quartier, pays"
            onPlaceSelect={handleDestinationPlaceSelect}
            onValueChange={handleDestinationChange}
            placeholder="Saisissez une destination en Afrique"
            value={to}
          />
          <BamakoShortcuts onSelect={selectShortcut} />
        </div>

        <fieldset className="mt-4">
          <legend className="mb-2 text-sm font-semibold text-[#35443a]">Choisissez votre véhicule</legend>
          <div className="grid grid-cols-2 gap-3">
            {([
              { type: 'moto', label: 'Télimani (Moto)', Icon: Bike },
              { type: 'taxi_voiture', label: 'Taxi (Voiture)', Icon: CarFront },
            ] as const).map(({ type, label, Icon }) => (
              <button
                aria-pressed={vehicleType === type}
                className={`flex min-h-[76px] items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24845c] ${vehicleType === type ? 'border-[#24845c] bg-[#edf6ef] text-[#1c714d] shadow-sm' : 'border-[#e5e9e3] bg-white text-[#66766a] hover:border-[#9ac8a8] hover:bg-[#f8fbf8]'}`}
                key={type}
                onClick={() => onVehicleTypeChange(type)}
                type="button"
              >
                <Icon aria-hidden="true" className="size-4" />
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-[#f4f6f2] p-1">
          <button
            aria-pressed={!scheduled}
            className={`flex min-h-10 items-center justify-center gap-2 rounded-lg px-2 text-xs font-semibold transition ${!scheduled ? 'bg-white text-[#2b4937] shadow-sm' : 'text-[#7b857d] hover:text-[#445349]'}`}
            onClick={() => setScheduled(false)}
            type="button"
          >
            <Clock3 aria-hidden="true" className="size-3.5" />
            Maintenant
          </button>
          <button
            aria-pressed={scheduled}
            className={`flex min-h-10 items-center justify-center gap-2 rounded-lg px-2 text-xs font-semibold transition ${scheduled ? 'bg-white text-[#2b4937] shadow-sm' : 'text-[#7b857d] hover:text-[#445349]'}`}
            onClick={() => setScheduled(true)}
            type="button"
          >
            <CalendarDays aria-hidden="true" className="size-3.5" />
            Programmer
          </button>
        </div>

        {scheduled ? (
          <label className="mt-3 flex items-center gap-3 rounded-xl border border-[#e8ebe5] px-3.5 py-3 text-xs font-medium text-[#748077]">
            <CalendarDays aria-hidden="true" className="size-4 text-[#24845c]" />
            <span className="sr-only">Date et heure de départ</span>
            <input aria-label="Date et heure de départ" className="min-w-0 flex-1 bg-transparent text-sm text-[#34433a] outline-none" type="datetime-local" />
          </label>
        ) : null}

        <div className="mt-3">
          <PriceEstimator
            fromCoordinates={fromPlace?.label === from.trim() ? fromPlace.coordinates : null}
            onChange={handlePriceChange}
            toCoordinates={toPlace?.label === to.trim() ? toPlace.coordinates : null}
            value={priceFcfa}
          />
        </div>

        {submitError ? (
          <p aria-live="polite" className="mt-3 whitespace-pre-line rounded-xl border border-[#f0d4cf] bg-[#fff3f0] px-3.5 py-3 text-sm text-[#a94338]">
            {submitError}
          </p>
        ) : null}
        <button className="mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#24845c] px-4 text-sm font-semibold text-white shadow-[0_8px_16px_rgba(36,132,92,0.2)] transition hover:bg-[#1c714d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24845c] active:translate-y-px disabled:cursor-wait disabled:opacity-70" disabled={isSubmitting} type="submit">
          {isSubmitting ? 'Envoi de la commande…' : 'Valider la commande'}
          <ArrowRight aria-hidden="true" className="size-4" />
        </button>
        <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-[#89938b]">
          <span aria-hidden="true" className="text-[#24845c]">●</span>
          Prix convenu avec votre chauffeur avant le départ
        </p>
      </form> : null}
    </section>
  )
}

type LocationSearchFieldProps = {
  id: string
  label: string
  onPlaceSelect: (place: PlaceSearchResult | null) => void
  onValueChange: (value: string) => void
  placeholder: string
  readOnly?: boolean
  value: string
}

function LocationSearchField({ id, label, onPlaceSelect, onValueChange, placeholder, readOnly = false, value }: LocationSearchFieldProps) {
  const [results, setResults] = useState<PlaceSearchResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const requestController = useRef<AbortController | null>(null)

  useEffect(() => () => requestController.current?.abort(), [])

  async function searchLocation() {
    const query = value.trim()
    if (query.length < 2) return

    requestController.current?.abort()
    const controller = new AbortController()
    requestController.current = controller
    setIsSearching(true)
    setSearchError(null)
    setResults([])

    try {
      const places = await searchAfricanPlaces(query, controller.signal)
      setResults(places)
      if (places.length === 0) setSearchError('Aucun lieu africain trouvé. Vous pouvez conserver votre saisie libre.')
    } catch (error) {
      if (controller.signal.aborted) return
      setSearchError(error instanceof Error ? error.message : 'La recherche géographique a échoué.')
    } finally {
      if (!controller.signal.aborted) setIsSearching(false)
    }
  }

  function handleValueChange(nextValue: string) {
    requestController.current?.abort()
    setIsSearching(false)
    setResults([])
    setSearchError(null)
    onPlaceSelect(null)
    onValueChange(nextValue)
  }

  function selectPlace(place: PlaceSearchResult) {
    onValueChange(place.label)
    onPlaceSelect(place)
    setResults([])
    setSearchError(null)
  }

  return (
    <div>
      <div className="flex min-h-[58px] items-center gap-3 rounded-xl border border-[#e8ebe5] bg-[#fbfcfa] px-3.5 transition focus-within:border-[#70b18a] focus-within:ring-2 focus-within:ring-[#2b8a5d]/10">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#e9f4ec] text-[#258258]">
          <MapPin aria-hidden="true" className="size-3.5" fill="currentColor" />
        </span>
        <span className="min-w-0 flex-1">
          <label className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-[#929b93]" htmlFor={id}>{label}</label>
          <input
            autoComplete="street-address"
            className="mt-0.5 w-full bg-transparent text-sm font-medium text-[#28372d] outline-none placeholder:text-[#a0a8a1]"
            id={id}
            onChange={(event) => handleValueChange(event.target.value)}
            placeholder={placeholder}
            readOnly={readOnly}
            required
            value={value}
          />
        </span>
        <button
          aria-label={`Rechercher ${label.toLowerCase()}`}
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#e9f4ec] text-[#258258] transition hover:bg-[#d9eddf] disabled:cursor-wait disabled:opacity-60"
          disabled={readOnly || isSearching || value.trim().length < 2}
          onClick={() => void searchLocation()}
          type="button"
        >
          <Search aria-hidden="true" className="size-4" />
        </button>
      </div>
      {isSearching ? <p className="mt-1 px-2 text-xs text-[#77827a]">Recherche en Afrique…</p> : null}
      {searchError ? <p aria-live="polite" className="mt-1 px-2 text-xs text-[#a94338]">{searchError}</p> : null}
      {results.length > 0 ? (
        <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#e8ebe5] bg-white py-1 shadow-lg" role="listbox">
          {results.map((place) => (
            <li key={place.id}>
              <button
                className="w-full px-3 py-2 text-left text-sm text-[#34433a] hover:bg-[#f1f7f2]"
                onClick={() => selectPlace(place)}
                type="button"
              >
                {place.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-1 px-2 text-[10px] text-[#89938b]">La recherche envoie le lieu à Photon (OpenStreetMap); la saisie libre reste possible.</p>
    </div>
  )
}
