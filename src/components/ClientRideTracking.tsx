import { useEffect, useState } from 'react'
import { Bike, Check, Clock3, X } from 'lucide-react'
import { getCourseDriverContact, type CourseRecord } from '../lib/supabaseClient'
import { CourseContactActions } from './CourseContactActions'
import { PickupMediaNote } from './PickupMediaNote'

type NearbySearchStatus = {
  radiusKm: number | null
  driverCount: number
  isSearching: boolean
  locationSource: 'pickup' | 'gps' | null
}

type ClientRideTrackingProps = {
  course: CourseRecord
  error: string | null
  nearbySearch: NearbySearchStatus
  onCancel: () => Promise<void>
  onNewRide: () => void
}

export function ClientRideTracking({ course, error, nearbySearch, onCancel, onNewRide }: ClientRideTrackingProps) {
  const [isCancelling, setIsCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [driverPhone, setDriverPhone] = useState<string | null>(null)
  const [contactError, setContactError] = useState<string | null>(null)
  const price = new Intl.NumberFormat('fr-FR').format(course.priceFcfa)
  const noDriverAvailable = course.status === 'aucun_conducteur' || course.status === 'refusee'
  const canRetry = noDriverAvailable || course.status === 'annulee'

  useEffect(() => {
    if (course.status !== 'acceptee' && course.status !== 'en_cours') {
      setDriverPhone(null)
      setContactError(null)
      return
    }
    let active = true
    void getCourseDriverContact(course.id).then((contact) => {
      if (active) {
        setDriverPhone(contact?.phone ?? null)
        setContactError(null)
      }
    }).catch((reason: unknown) => {
      if (active) setContactError(reason instanceof Error ? reason.message : 'Les coordonnées du conducteur n’ont pas pu être chargées.')
    })
    return () => {
      active = false
    }
  }, [course.id, course.status])

  async function handleCancel() {
    setIsCancelling(true)
    setCancelError(null)
    try {
      await onCancel()
    } catch (reason) {
      setCancelError(reason instanceof Error ? reason.message : 'L’annulation de la course a échoué.')
    } finally {
      setIsCancelling(false)
    }
  }

  return (
    <section aria-live="polite" className="rounded-3xl border border-[#e8ebe5] bg-white p-5 shadow-[0_8px_24px_rgba(24,45,32,0.05)] sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#e9f4ec] text-[#24845c]">
          {course.status === 'terminee' ? <Check aria-hidden="true" className="size-5" /> : course.status === 'annulee' || noDriverAvailable ? <X aria-hidden="true" className="size-5" /> : course.status === 'en_cours' ? <Bike aria-hidden="true" className="size-5" /> : <Clock3 aria-hidden="true" className="size-5" />}
        </span>
        <div>
          <h2 className="text-lg font-semibold text-[#1c2922]">
            {course.status === 'en_attente'
              ? `Recherche d’un conducteur ${course.vehicleType === 'taxi_voiture' ? 'en taxi voiture' : 'Télimani (moto)'}…`
              : null}
            {course.status === 'acceptee' ? 'Conducteur en route vers vous !' : null}
            {course.status === 'en_cours' ? `Course en cours vers ${course.destination}` : null}
            {course.status === 'terminee' ? 'Vous êtes arrivé !' : null}
            {course.status === 'annulee' ? 'Cette course a été annulée' : null}
            {noDriverAvailable ? 'Aucun conducteur disponible' : null}
          </h2>
          {course.status === 'en_attente' ? (
            <p aria-live="polite" className="mt-2 text-sm text-[#66766a]">
              {nearbySearch.radiusKm === null
                ? 'En attente de la position GPS ou des coordonnées du départ…'
                : nearbySearch.isSearching
                  ? `Recherche de conducteurs à proximité (dans un rayon de ${nearbySearch.radiusKm} km)…`
                  : `${nearbySearch.driverCount} conducteur${nearbySearch.driverCount === 1 ? '' : 's'} détecté${nearbySearch.driverCount === 1 ? '' : 's'} dans un rayon de ${nearbySearch.radiusKm} km autour ${nearbySearch.locationSource === 'pickup' ? 'du départ' : 'de vous'}.`}
            </p>
          ) : null}
          {course.status === 'en_attente' ? (
            <p className="mt-2 rounded-lg bg-[#edf6ef] px-3 py-2 text-xs font-medium text-[#236844]">
              {course.batchDriverIds.length > 0
                ? `Proposition envoyée aux ${course.batchDriverIds.length} conducteurs les plus proches · vague ${course.batchNumber}.`
                : 'Recherche des conducteurs disponibles pour la prochaine vague…'}
            </p>
          ) : null}
          {noDriverAvailable ? (
            <p className="mt-2 text-sm text-[#66766a]">
              Aucun conducteur disponible pour le moment. Veuillez réessayer.
            </p>
          ) : null}
          {course.status === 'terminee' ? (
            <p className="mt-2 text-sm font-medium text-[#236844]">
              Montant à régler : {price} FCFA
            </p>
          ) : null}
          {course.status === 'acceptee' ? (
            <p className="mt-2 text-sm text-[#66766a]">
              Votre conducteur a accepté la course et se dirige vers votre point de départ.
            </p>
          ) : null}
        </div>
      </div>

      {course.status === 'acceptee' || course.status === 'en_cours' ? (
        <div className="mt-4 space-y-3">
          {driverPhone ? <CourseContactActions phone={driverPhone} role="client" /> : null}
          {contactError ? <p aria-live="polite" className="text-sm text-[#a94338]">{contactError}</p> : null}
          {course.status === 'acceptee' && course.driverId ? (
            <PickupMediaNote courseId={course.id} profileId={course.clientId} role="client" />
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 space-y-2 rounded-2xl bg-[#f7f9f6] p-4 text-sm">
        <p><span className="font-semibold text-[#77827a]">Départ :</span> {course.pickup}</p>
        <p><span className="font-semibold text-[#77827a]">Destination :</span> {course.destination}</p>
        <p><span className="font-semibold text-[#77827a]">Véhicule :</span> {course.vehicleType === 'taxi_voiture' ? 'Taxi voiture' : 'Télimani · moto'}</p>
        <p><span className="font-semibold text-[#77827a]">Prix proposé :</span> {price} FCFA</p>
      </div>

      {course.status === 'en_attente' ? (
        <button
          className="mt-5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl border border-[#f0d4cf] px-4 text-sm font-semibold text-[#a94338] transition hover:bg-[#fff3f0] disabled:cursor-wait disabled:opacity-70"
          disabled={isCancelling}
          onClick={() => void handleCancel()}
          type="button"
        >
          <X aria-hidden="true" className="size-4" />
          {isCancelling ? 'Annulation…' : 'Annuler la course'}
        </button>
      ) : null}
      {course.status === 'terminee' || canRetry ? (
        <button
          className="mt-5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#24845c] px-4 text-sm font-semibold text-white transition hover:bg-[#1c714d]"
          onClick={onNewRide}
          type="button"
        >
          <Bike aria-hidden="true" className="size-4" />
          {canRetry ? 'Relancer une demande' : 'Commander un nouveau trajet'}
        </button>
      ) : null}
      {error || cancelError ? (
        <p className="mt-4 rounded-xl border border-[#f0d4cf] bg-[#fff3f0] px-3.5 py-3 text-sm text-[#a94338]">
          {cancelError ?? error}
        </p>
      ) : null}
    </section>
  )
}
