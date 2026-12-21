import { useState } from 'react'
import { Bike, CarFront, Check, MapPin, X } from 'lucide-react'
import { PriceNegotiationChat } from './PriceNegotiationChat'
import type { CourseRecord } from '../lib/supabaseClient'
import type { CourseStatus, VehicleType } from '../types'
import { CourseContactActions } from './CourseContactActions'
import { PickupMediaNote } from './PickupMediaNote'
import { stopRideAlert } from '../utils/rideAlert'

export type DriverRideRequestData = {
  clientName: string
  clientPhone: string
  pickup: string
  destination: string
  priceFcfa: number
  vehicleType: VehicleType
}

export type DriverRideRequestAction = 'accept' | 'decline' | 'arrived' | 'start' | 'finish'

type DriverRideRequestProps = {
  requestId: string
  driverId: string
  request: DriverRideRequestData
  status: CourseStatus
  acceptanceBlocked: boolean
  acceptanceBlockedMessage?: string | null
  distanceLabel?: string | null
  isLastResort?: boolean
  isTooFar?: boolean
  onAction: (action: DriverRideRequestAction) => Promise<void>
  onReadyForNext: () => void
  onCourseAccepted: (course: CourseRecord) => void
  queuedAction?: DriverRideRequestAction | null
  arrivedLocally?: boolean
}

export function DriverRideRequest({
  requestId,
  driverId,
  request,
  status,
  acceptanceBlocked,
  acceptanceBlockedMessage,
  distanceLabel,
  isLastResort = false,
  isTooFar = false,
  onAction,
  onReadyForNext,
  onCourseAccepted,
  queuedAction = null,
  arrivedLocally = false,
}: DriverRideRequestProps) {
  const [isUpdating, setIsUpdating] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const price = new Intl.NumberFormat('fr-FR').format(request.priceFcfa)
  const titleId = `ride-request-title-${requestId}`

  async function handleAction(action: DriverRideRequestAction) {
    if (action === 'accept' || action === 'decline') stopRideAlert()
    setIsUpdating(true)
    setActionError(null)
    try {
      await onAction(action)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'La mise à jour de la course a échoué.')
    } finally {
      setIsUpdating(false)
    }
  }

  return (
    <section aria-labelledby={titleId} className="rounded-3xl border border-[#e8ebe5] bg-white p-4 shadow-[0_8px_24px_rgba(24,45,32,0.05)] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#24845c]">
            {status === 'en_attente' ? 'Nouvelle demande' : status === 'acceptee' ? 'Course acceptée' : status === 'en_cours' ? 'Course en cours' : 'Course terminée'}
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-[-0.035em] text-[#1c2922]" id={titleId}>
            Proposition de course
          </h2>
        </div>
        <span className={`grid size-10 place-items-center rounded-xl ${status === 'terminee' ? 'bg-[#e9f5ed] text-[#258257]' : status === 'annulee' ? 'bg-[#fff0ed] text-[#c44d3b]' : 'bg-[#f3f6f1] text-[#66766a]'}`}>
          {status === 'terminee'
            ? <Check aria-hidden="true" className="size-5" />
            : status === 'annulee'
              ? <X aria-hidden="true" className="size-5" />
              : request.vehicleType === 'taxi_voiture'
                ? <CarFront aria-hidden="true" className="size-5" />
                : <Bike aria-hidden="true" className="size-5" />}
        </span>
      </div>

      <div className="mt-5 flex items-center gap-3 rounded-2xl bg-[#f7f9f6] p-3.5">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#e5eee7] text-sm font-bold text-[#385344]">
          {request.clientName.trim().charAt(0).toLocaleUpperCase('fr-FR')}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[#2e3c33]">{request.clientName}</p>
          <p className="mt-0.5 text-xs text-[#828d84]">Client · course en Afrique</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#89938b]">Prix proposé</p>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-[#24845c]">
            {price} <span className="text-xs font-semibold">FCFA</span>
          </p>
        </div>
      </div>

      <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#edf6ef] px-3 py-1.5 text-xs font-semibold text-[#236844]">
        {request.vehicleType === 'taxi_voiture' ? 'Taxi · voiture' : 'Télimani · moto'}
      </p>

      <div className="relative mt-5 space-y-4 pl-1">
        <span aria-hidden="true" className="absolute bottom-2 left-[11px] top-3 border-l border-dashed border-[#cbd7cc]" />
        <LocationRow color="bg-[#258257]" label="Départ" value={request.pickup} />
        <LocationRow color="bg-[#e49a48]" label="Destination" value={request.destination} />
      </div>

      {status === 'en_attente' && distanceLabel ? (
        <p className="mt-4 text-sm font-semibold text-[#526057]">{distanceLabel}</p>
      ) : null}
      {status === 'en_attente' && isTooFar && !isLastResort ? (
        <p className="mt-3 rounded-xl border border-[#f0d4cf] bg-[#fff3f0] px-3.5 py-3 text-sm text-[#a94338]">
          Course trop éloignée : elle dépasse le rayon prioritaire de 5 km.
        </p>
      ) : null}
      {status === 'en_attente' && isLastResort ? (
        <p className="mt-3 rounded-xl border border-[#f1dfb8] bg-[#fff9eb] px-3.5 py-3 text-sm text-[#785c26]">
          Course au-delà de 5 km, proposée en dernier recours : aucun conducteur disponible dans le rayon proche.
        </p>
      ) : null}

      {status === 'en_attente' ? (
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-[#23834f] px-3 text-sm font-bold text-white shadow-[0_6px_14px_rgba(35,131,79,0.18)] transition hover:bg-[#1b7042] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#23834f] active:translate-y-px disabled:cursor-wait disabled:opacity-70"
            disabled={isUpdating || acceptanceBlocked || Boolean(queuedAction)}
            onClick={() => void handleAction('accept')}
            type="button"
          >
            <Check aria-hidden="true" className="size-4" strokeWidth={2.5} />
            Accepter la course
          </button>
          <button
            className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-[#c7463b] px-3 text-sm font-bold text-white shadow-[0_6px_14px_rgba(199,70,59,0.15)] transition hover:bg-[#ad382f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c7463b] active:translate-y-px disabled:cursor-wait disabled:opacity-70"
            disabled={isUpdating || Boolean(queuedAction)}
            onClick={() => void handleAction('decline')}
            type="button"
          >
            <X aria-hidden="true" className="size-4" strokeWidth={2.5} />
            Refuser
          </button>
        </div>
      ) : null}

      {status === 'en_attente' && acceptanceBlocked ? (
        <p aria-live="polite" className="mt-3 rounded-xl border border-[#f0d4cf] bg-[#fff3f0] px-3.5 py-3 text-sm text-[#a94338]">
          {acceptanceBlockedMessage ?? 'Vous ne pouvez pas accepter cette course pour le moment.'}
        </p>
      ) : null}

      {actionError ? (
        <p aria-live="polite" className="mt-4 rounded-xl border border-[#f0d4cf] bg-[#fff3f0] px-3.5 py-3 text-sm text-[#a94338]">
          {actionError}
        </p>
      ) : null}

      {status === 'acceptee' ? (
        <div aria-live="polite" className="mt-5 space-y-3">
          <CourseContactActions phone={request.clientPhone} role="driver" />
          <button
            aria-pressed={arrivedLocally}
            className={`flex min-h-12 w-full items-center justify-center rounded-xl border px-4 text-sm font-semibold ${arrivedLocally ? 'border-[#b8dfc4] bg-[#edf8f0] text-[#236844]' : 'border-[#d7e5d9] text-[#236844]'}`}
            onClick={() => void handleAction('arrived')}
            disabled={Boolean(queuedAction)}
            type="button"
          >
            {arrivedLocally ? 'Arrivée signalée sur cet appareil' : 'Je suis arrivé · repère local'}
          </button>
          <button
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#23834f] px-4 text-sm font-bold text-white shadow-[0_6px_14px_rgba(35,131,79,0.18)] transition hover:bg-[#1b7042] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#23834f] disabled:cursor-wait disabled:opacity-70"
            disabled={isUpdating || Boolean(queuedAction)}
            onClick={() => void handleAction('start')}
            type="button"
          >
            {request.vehicleType === 'taxi_voiture'
              ? <CarFront aria-hidden="true" className="size-4" />
              : <Bike aria-hidden="true" className="size-4" />}
            Démarrer la course
          </button>
          <PickupMediaNote courseId={requestId} profileId={driverId} role="driver" />
        </div>
      ) : null}

      {status === 'en_cours' ? (
        <div aria-live="polite" className="mt-5 space-y-3">
          <p className="rounded-xl border border-[#cce6d7] bg-[#eaf6ef] px-3.5 py-3 text-sm font-medium text-[#236844]">
            Trajet actif vers {request.destination}
          </p>
          <button
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#24845c] px-4 text-sm font-bold text-white shadow-[0_8px_16px_rgba(36,132,92,0.2)] transition hover:bg-[#1c714d] disabled:cursor-wait disabled:opacity-70"
            disabled={isUpdating || Boolean(queuedAction)}
            onClick={() => void handleAction('finish')}
            type="button"
          >
            <Check aria-hidden="true" className="size-4" />
            Terminer la course &amp; Encaisser {price} FCFA
          </button>
          <PickupMediaNote courseId={requestId} profileId={driverId} role="driver" />
        </div>
      ) : null}
      {queuedAction ? (
        <p aria-live="polite" className="mt-3 rounded-xl border border-[#f1dfb8] bg-[#fff9eb] px-3 py-2 text-xs font-semibold text-[#785c26]">
          {queuedAction === 'accept' ? 'Acceptation en attente de synchronisation…' : queuedAction === 'start' ? 'Démarrage en attente de synchronisation…' : 'Fin de course en attente de synchronisation…'}
        </p>
      ) : null}

      {status === 'terminee' ? (
        <div aria-live="polite" className="mt-5 space-y-3">
          <p className="rounded-xl border border-[#cce6d7] bg-[#eaf6ef] px-3.5 py-3 text-sm font-semibold text-[#236844]">
            Course terminée · Gain encaissé : {price} FCFA
          </p>
          <button
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#23834f] px-4 text-sm font-bold text-white shadow-[0_6px_14px_rgba(35,131,79,0.18)] transition hover:bg-[#1b7042]"
            onClick={onReadyForNext}
            type="button"
          >
            Prêt pour une nouvelle course
          </button>
        </div>
      ) : null}

      {status === 'annulee' ? (
        <p aria-live="polite" className="mt-5 rounded-xl border border-[#f0d4cf] bg-[#fff3f0] px-3.5 py-3 text-sm font-medium text-[#a94338]">
          Cette course a été annulée.
        </p>
      ) : null}
      {status === 'en_attente' ? (
        <PriceNegotiationChat
          courseId={requestId}
          courseStatus={status}
          initialPrice={request.priceFcfa}
          role="conducteur"
          userId={driverId}
          onCourseAccepted={onCourseAccepted}
        />
      ) : null}
    </section>
  )
}

type LocationRowProps = {
  color: string
  label: string
  value: string
}

function LocationRow({ color, label, value }: LocationRowProps) {
  return (
    <div className="relative flex items-center gap-3">
      <span className={`relative z-[1] grid size-[22px] shrink-0 place-items-center rounded-full border-[5px] border-white ${color} shadow-sm`}>
        <MapPin aria-hidden="true" className="absolute size-3.5 text-white" fill="currentColor" />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#929b93]">{label}</p>
        <p className="truncate text-sm font-medium text-[#34433a]">{value}</p>
      </div>
    </div>
  )
}
