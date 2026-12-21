import { useEffect, useState, type FormEvent } from 'react'
import { Check, Pencil, Search, X } from 'lucide-react'
import { searchAfricanPlaces, type GeoPoint, type PlaceSearchResult } from '../lib/africanGeocoder'

export type ShortcutDestination = {
  label: string
  coordinates: GeoPoint | null
}

type FavoriteKey = 'home' | 'work'
type Favorites = Partial<Record<FavoriteKey, ShortcutDestination>>

type BamakoShortcutsProps = {
  onSelect: (destination: ShortcutDestination) => void
}

const favoritesKey = 'code-telimani-favorite-destinations'
const recentDestinationsKey = 'code-telimani-recent-destinations'

const landmarks: Array<ShortcutDestination & { id: string }> = [
  { id: 'grand-marche', label: 'Grand Marché', coordinates: [12.6394, -8.0008] },
  { id: 'airport', label: 'Aéroport Modibo Keïta', coordinates: [12.5337, -7.9499] },
  { id: 'aci-2000', label: 'ACI 2000', coordinates: [12.638, -8.019] },
  { id: 'badalabougou', label: 'Badalabougou', coordinates: [12.615, -7.989] },
  { id: 'kalaban-coura', label: 'Kalaban Coura', coordinates: [12.5656, -7.9806] },
  { id: 'hippodrome', label: 'Hippodrome', coordinates: [12.6515, -7.992] },
  { id: 'pont-des-martyrs', label: 'Pont des Martyrs', coordinates: [12.6205, -8.0006] },
]

function isCoordinates(value: unknown): value is GeoPoint {
  return Array.isArray(value) &&
    typeof value[0] === 'number' &&
    Number.isFinite(value[0]) &&
    value[0] >= -90 &&
    value[0] <= 90 &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[1]) &&
    value[1] >= -180 &&
    value[1] <= 180
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readDestinations(key: string): ShortcutDestination[] {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.flatMap((item: unknown) => {
      if (
        typeof item !== 'object' ||
        item === null ||
        !('label' in item) ||
        typeof item.label !== 'string' ||
        !item.label.trim() ||
        !('coordinates' in item) ||
        (item.coordinates !== null && !isCoordinates(item.coordinates))
      ) return []
      return [{ label: item.label, coordinates: item.coordinates }]
    })
  } catch {
    return []
  }
}

export function rememberRecentDestination(destination: ShortcutDestination): void {
  if (!destination.label.trim()) return
  try {
    const recent = readDestinations(recentDestinationsKey)
    const next = [
      destination,
      ...recent.filter((item) => item.label !== destination.label),
    ].slice(0, 3)
    window.localStorage.setItem(recentDestinationsKey, JSON.stringify(next))
  } catch {
    // Recent shortcuts are optional; the ride form remains usable if storage is unavailable.
  }
}

export function BamakoShortcuts({ onSelect }: BamakoShortcutsProps) {
  const [favorites, setFavorites] = useState<Favorites>({})
  const [recent, setRecent] = useState<ShortcutDestination[]>([])
  const [editingFavorite, setEditingFavorite] = useState<FavoriteKey | null>(null)
  const [searchValue, setSearchValue] = useState('')
  const [results, setResults] = useState<PlaceSearchResult[]>([])
  const [searchError, setSearchError] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const [showRecent, setShowRecent] = useState(false)

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(favoritesKey)
      if (saved) {
        const parsed: unknown = JSON.parse(saved)
        if (isRecord(parsed)) {
          const valid: Favorites = {}
          for (const key of ['home', 'work'] as const) {
            const item = key in parsed ? parsed[key] : null
            if (
              typeof item === 'object' &&
              item !== null &&
              'label' in item &&
              typeof item.label === 'string' &&
              item.label.trim() &&
              'coordinates' in item &&
              isCoordinates(item.coordinates)
            ) {
              valid[key] = { label: item.label, coordinates: item.coordinates }
            }
          }
          setFavorites(valid)
        }
      }
    } catch {
      setSearchError('Les lieux favoris enregistrés sont illisibles sur cet appareil.')
    }
    setRecent(readDestinations(recentDestinationsKey))
  }, [])

  function startEditing(key: FavoriteKey): void {
    setEditingFavorite(key)
    setSearchValue(favorites[key]?.label ?? '')
    setResults([])
    setSearchError(null)
  }

  async function searchFavorite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!searchValue.trim()) {
      setSearchError('Saisissez un lieu à enregistrer.')
      return
    }
    setIsSearching(true)
    setSearchError(null)
    try {
      const places = await searchAfricanPlaces(searchValue)
      setResults(places)
      if (places.length === 0) setSearchError('Aucun lieu trouvé ; essayez une autre recherche.')
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'La recherche du lieu a échoué.')
    } finally {
      setIsSearching(false)
    }
  }

  function saveFavorite(place: PlaceSearchResult): void {
    if (!editingFavorite) return
    const updated = { ...favorites, [editingFavorite]: { label: place.label, coordinates: place.coordinates } }
    setFavorites(updated)
    try {
      window.localStorage.setItem(favoritesKey, JSON.stringify(updated))
    } catch {
      setSearchError('Le favori est sélectionné, mais n’a pas pu être mémorisé sur cet appareil.')
    }
    setEditingFavorite(null)
    setResults([])
    setSearchValue('')
  }

  function selectRecent(destination: ShortcutDestination): void {
    onSelect(destination)
    rememberRecentDestination(destination)
    setRecent(readDestinations(recentDestinationsKey))
  }

  return (
    <section aria-label="Raccourcis de destination" className="mt-3">
      <div className="flex gap-2 overflow-x-auto pb-2">
        {([
          { key: 'home', label: '🏠 Maison' },
          { key: 'work', label: '💼 Travail' },
        ] as const).map(({ key, label }) => {
          const favorite = favorites[key]
          return (
            <div className="flex shrink-0 items-center gap-1" key={key}>
              {favorite ? (
                <button
                  className="min-h-10 rounded-full border border-[#d7e5d9] bg-white px-3 text-xs font-semibold text-[#236844]"
                  onClick={() => onSelect(favorite)}
                  type="button"
                >
                  {label}
                </button>
              ) : null}
              <button
                aria-label={`${favorite ? 'Modifier' : 'Ajouter'} ${label.replace(/[🏠💼]\s*/u, '')}`}
                className="min-h-10 rounded-full border border-[#d7e5d9] bg-white px-3 text-xs font-semibold text-[#236844]"
                onClick={() => startEditing(key)}
                type="button"
              >
                {favorite ? <Pencil aria-hidden="true" className="size-3.5" /> : `+ ${label}`}
              </button>
            </div>
          )
        })}
        <button
          aria-expanded={showRecent}
          className="min-h-10 shrink-0 rounded-full border border-[#e5e9e3] bg-white px-3 text-xs font-semibold text-[#526057]"
          onClick={() => setShowRecent((visible) => !visible)}
          type="button"
        >
          📍 Récents{recent.length ? ` · ${recent.length}` : ''}
        </button>
        {landmarks.map((landmark) => (
          <button
            className="min-h-10 shrink-0 rounded-full border border-[#e5e9e3] bg-white px-3 text-xs font-semibold text-[#526057]"
            key={landmark.id}
            onClick={() => onSelect(landmark)}
            type="button"
          >
            {landmark.label}
          </button>
        ))}
      </div>

      {showRecent ? (
        <div className="flex gap-2 overflow-x-auto pb-2">
          {recent.length ? recent.map((destination) => (
            <button
              className="min-h-10 shrink-0 rounded-full border border-[#e5e9e3] bg-white px-3 text-xs font-semibold text-[#526057]"
              key={destination.label}
              onClick={() => selectRecent(destination)}
              type="button"
            >
              {destination.label}
            </button>
          )) : <p className="px-2 text-xs text-[#77827a]">Vos destinations récentes apparaîtront ici.</p>}
        </div>
      ) : null}

      {editingFavorite ? (
        <form className="mt-2 rounded-xl border border-[#e5e9e3] bg-white p-3" onSubmit={(event) => void searchFavorite(event)}>
          <div className="flex gap-2">
            <input
              className="min-h-10 min-w-0 flex-1 rounded-lg border border-[#e5e9e3] px-3 text-sm"
              onChange={(event) => setSearchValue(event.target.value)}
              placeholder={`Rechercher ${editingFavorite === 'home' ? 'Maison' : 'Travail'}`}
              value={searchValue}
            />
            <button aria-label="Rechercher le favori" className="grid min-h-10 min-w-10 place-items-center rounded-lg bg-[#edf6ef] text-[#24845c]" disabled={isSearching} type="submit">
              <Search aria-hidden="true" className="size-4" />
            </button>
            <button aria-label="Fermer la modification du favori" className="grid min-h-10 min-w-10 place-items-center rounded-lg border border-[#e5e9e3]" onClick={() => setEditingFavorite(null)} type="button">
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          {results.map((place) => (
            <button className="mt-2 flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-[#f3f6f1]" key={place.id} onClick={() => saveFavorite(place)} type="button">
              <Check aria-hidden="true" className="size-4 shrink-0 text-[#24845c]" />
              {place.label}
            </button>
          ))}
          {searchError ? <p aria-live="polite" className="mt-2 text-xs text-[#a94338]">{searchError}</p> : null}
        </form>
      ) : null}
      {!editingFavorite && searchError ? <p aria-live="polite" className="mt-1 text-xs text-[#a94338]">{searchError}</p> : null}
    </section>
  )
}
