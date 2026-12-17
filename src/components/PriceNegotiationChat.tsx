import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, Check, MessageCircle, X } from 'lucide-react'
import {
  acceptCourseOffer,
  getCourseOffers,
  refuseCourseOffer,
  sendCourseOffer,
  subscribeToCourseOffers,
  type CourseOfferRecord,
  type CourseRecord,
} from '../lib/supabaseClient'
import { playNewRideAlert } from '../utils/rideAlert'
import type { CourseStatus } from '../types'

type PriceNegotiationChatProps = {
  courseId: string
  courseStatus: CourseStatus
  initialPrice: number
  userId: string
  role: 'client' | 'conducteur'
  onCourseAccepted?: (course: CourseRecord) => void
}

type NegotiationThreadProps = {
  courseStatus: CourseStatus
  driverId: string
  initialPrice: number
  offers: CourseOfferRecord[]
  role: 'client' | 'conducteur'
  userId: string
  onSend: (driverId: string, price: number, message: string) => Promise<void>
  onAccept: (offerId: string) => Promise<void>
}

function formatPrice(price: number): string {
  return new Intl.NumberFormat('fr-FR').format(price)
}

export function PriceNegotiationChat({
  courseId,
  courseStatus,
  initialPrice,
  userId,
  role,
  onCourseAccepted,
}: PriceNegotiationChatProps) {
  const [offers, setOffers] = useState<CourseOfferRecord[]>([])
  const [error, setError] = useState<string | null>(null)
  const seenOfferIds = useRef<Set<string>>(new Set())
  const hasOfferBaseline = useRef(false)

  useEffect(() => {
    let active = true
    let requestPending = false
    let refreshQueued = false

    const refreshOffers = async () => {
      if (requestPending) {
        refreshQueued = true
        return
      }

      requestPending = true
      do {
        refreshQueued = false
        try {
          const currentOffers = await getCourseOffers(courseId)
          if (!active) return

          if (!hasOfferBaseline.current) {
            currentOffers.forEach((offer) => seenOfferIds.current.add(offer.id))
            hasOfferBaseline.current = true
          } else {
            const newIncomingOffers = currentOffers.filter((offer) =>
              !seenOfferIds.current.has(offer.id) &&
              offer.senderId !== userId &&
              offer.status === 'proposee',
            )
            currentOffers.forEach((offer) => seenOfferIds.current.add(offer.id))
            if (role === 'conducteur' && newIncomingOffers.length > 0) {
              void playNewRideAlert()
            }
          }

          setOffers(currentOffers)
          setError(null)
        } catch (loadError) {
          if (active) {
            setError(loadError instanceof Error
              ? loadError.message
              : 'Le chargement de la négociation a échoué.')
          }
        }
      } while (active && refreshQueued)
      requestPending = false
    }

    const unsubscribe = subscribeToCourseOffers(courseId, () => {
      void refreshOffers()
    }, (message) => {
      if (active) setError(message)
    })
    void refreshOffers()
    const pollId = window.setInterval(() => void refreshOffers(), 5_000)

    return () => {
      active = false
      window.clearInterval(pollId)
      unsubscribe()
    }
  }, [courseId, role, userId])

  const groupedOffers = useMemo(() => {
    const groups = new Map<string, CourseOfferRecord[]>()
    for (const offer of offers) {
      if (role === 'conducteur' && offer.driverId !== userId) continue
      const group = groups.get(offer.driverId) ?? []
      group.push(offer)
      groups.set(offer.driverId, group)
    }
    return [...groups.entries()]
  }, [offers, role, userId])

  async function handleSend(driverId: string, price: number, message: string): Promise<void> {
    const offer = await sendCourseOffer(courseId, driverId, price, message)
    setOffers((current) => [...current.filter((item) => item.id !== offer.id), offer]
      .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt)))
  }

  async function handleAccept(offerId: string): Promise<void> {
    const course = await acceptCourseOffer(offerId)
    onCourseAccepted?.(course)
    const refreshedOffers = await getCourseOffers(courseId)
    setOffers(refreshedOffers)
  }

  if (role === 'client' && groupedOffers.length === 0 && !error) return null

  return (
    <section aria-label="Négociation du prix" className="mt-4 rounded-2xl border border-[#e8ebe5] bg-white p-3 shadow-sm sm:p-4">
      {groupedOffers.map(([driverId, threadOffers]) => (
        <NegotiationThread
          courseStatus={courseStatus}
          driverId={driverId}
          initialPrice={initialPrice}
          key={driverId}
          offers={threadOffers}
          role={role}
          userId={userId}
          onAccept={handleAccept}
          onSend={handleSend}
        />
      ))}
      {role === 'conducteur' && groupedOffers.length === 0 ? (
        <NegotiationThread
          courseStatus={courseStatus}
          driverId={userId}
          initialPrice={initialPrice}
          offers={[]}
          role={role}
          userId={userId}
          onAccept={handleAccept}
          onSend={handleSend}
        />
      ) : null}
      {error ? (
        <p aria-live="polite" className="mt-2 rounded-lg bg-[#fff3f0] px-3 py-2 text-xs text-[#a94338]" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}

function NegotiationThread({
  courseStatus,
  driverId,
  initialPrice,
  offers,
  role,
  userId,
  onSend,
  onAccept,
}: NegotiationThreadProps) {
  const [isOpen, setIsOpen] = useState(role === 'client')
  const [customPrice, setCustomPrice] = useState('')
  const [message, setMessage] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [isResponding, setIsResponding] = useState(false)
  const [threadError, setThreadError] = useState<string | null>(null)
  const latestOffer = offers.at(-1) ?? null
  const referencePrice = latestOffer?.price ?? initialPrice
  const incomingOffer = latestOffer &&
    latestOffer.senderId !== userId &&
    latestOffer.status === 'proposee'
    ? latestOffer
    : null
  const canNegotiate = courseStatus === 'en_attente'

  async function sendPrice(price: number) {
    if (!Number.isSafeInteger(price) || price <= 0) {
      setThreadError('Saisissez un montant entier supérieur à zéro.')
      return
    }

    setIsSending(true)
    setThreadError(null)
    try {
      await onSend(driverId, price, message)
      setCustomPrice('')
      setMessage('')
    } catch (sendError) {
      setThreadError(sendError instanceof Error
        ? sendError.message
        : 'L’envoi de la contre-offre a échoué.')
    } finally {
      setIsSending(false)
    }
  }

  function handleCustomSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void sendPrice(Number(customPrice))
  }

  async function handleAccept(offerId: string) {
    setIsResponding(true)
    setThreadError(null)
    try {
      await onAccept(offerId)
    } catch (acceptError) {
      setThreadError(acceptError instanceof Error
        ? acceptError.message
        : 'L’acceptation de l’offre a échoué.')
    } finally {
      setIsResponding(false)
    }
  }

  async function handleRefuse(offerId: string) {
    setIsResponding(true)
    setThreadError(null)
    try {
      await refuseCourseOffer(offerId)
    } catch (refuseError) {
      setThreadError(refuseError instanceof Error
        ? refuseError.message
        : 'Le refus de l’offre a échoué.')
    } finally {
      setIsResponding(false)
    }
  }

  return (
    <div className="py-2">
      {role === 'conducteur' ? (
        <button
          aria-expanded={isOpen}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl bg-[#edf6ef] px-3 text-left text-sm font-semibold text-[#236844] hover:bg-[#e2f3e7]"
          onClick={() => setIsOpen((open) => !open)}
          type="button"
        >
          <span className="inline-flex items-center gap-2">
            <MessageCircle aria-hidden="true" className="size-4" />
            Faire une contre-offre
          </span>
          {offers.length ? <span className="text-xs">{offers.length} message{offers.length === 1 ? '' : 's'}</span> : null}
        </button>
      ) : (
        <h3 className="mb-2 text-sm font-bold text-[#34433a]">
          Discussion avec le conducteur · {driverId.slice(0, 8)}
        </h3>
      )}

      {isOpen ? (
        <div className="mt-3">
          <div aria-live="polite" className="max-h-72 space-y-2 overflow-y-auto rounded-xl bg-[#f2f5f0] p-3">
            {offers.length === 0 ? (
              <p className="py-3 text-center text-xs text-[#77827a]">Aucune contre-offre pour le moment.</p>
            ) : offers.map((offer) => {
              const isMine = offer.senderId === userId
              const isLatestIncoming = incomingOffer?.id === offer.id
              return (
                <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`} key={offer.id}>
                  <article className={`max-w-[88%] rounded-2xl px-3 py-2 shadow-sm ${isMine ? 'rounded-br-sm bg-[#d9fdd3] text-[#243d2b]' : 'rounded-bl-sm bg-white text-[#34433a]'}`}>
                    <p className="text-[10px] font-semibold text-[#77827a]">
                      {isMine ? 'Vous' : role === 'client' ? 'Conducteur' : 'Client'}
                    </p>
                    <p className="text-base font-bold">{formatPrice(offer.price)} FCFA</p>
                    {offer.message ? <p className="mt-1 whitespace-pre-wrap text-sm">{offer.message}</p> : null}
                    <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#77827a]">
                      <time dateTime={offer.createdAt}>
                        {new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(offer.createdAt))}
                      </time>
                      {offer.status !== 'proposee' ? <span>· {offer.status === 'acceptee' ? 'Acceptée' : 'Refusée'}</span> : null}
                    </div>
                    {isLatestIncoming && canNegotiate ? (
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                          className="flex min-h-10 items-center justify-center gap-1 rounded-lg bg-[#24845c] px-2 text-xs font-bold text-white disabled:opacity-60"
                          disabled={isResponding}
                          onClick={() => void handleAccept(offer.id)}
                          type="button"
                        >
                          <Check aria-hidden="true" className="size-3.5" />
                          Accepter {formatPrice(offer.price)} FCFA
                        </button>
                        <button
                          className="flex min-h-10 items-center justify-center gap-1 rounded-lg border border-[#e7c7c0] bg-white px-2 text-xs font-semibold text-[#a94338] disabled:opacity-60"
                          disabled={isResponding}
                          onClick={() => void handleRefuse(offer.id)}
                          type="button"
                        >
                          <X aria-hidden="true" className="size-3.5" />
                          Refuser
                        </button>
                      </div>
                    ) : null}
                  </article>
                </div>
              )
            })}
          </div>

          {canNegotiate ? (
            <div className="mt-3 space-y-3">
              {role === 'conducteur' ? (
                <div className="flex flex-wrap gap-2">
                  {[100, 200, 300, 500].map((increment) => (
                    <button
                      className="min-h-9 rounded-full border border-[#b8dfc4] bg-white px-3 text-xs font-bold text-[#236844] hover:bg-[#edf8f0] disabled:opacity-60"
                      disabled={isSending}
                      key={increment}
                      onClick={() => void sendPrice(referencePrice + increment)}
                      type="button"
                    >
                      +{increment} F
                    </button>
                  ))}
                </div>
              ) : null}

              <form className="space-y-2" onSubmit={handleCustomSubmit}>
                <label className="block">
                  <span className="sr-only">Contre-offre personnalisée en FCFA</span>
                  <input
                    className="min-h-11 w-full rounded-xl border border-[#e5e9e3] bg-white px-3 text-sm outline-none focus:border-[#70b18a]"
                    min="1"
                    onChange={(event) => setCustomPrice(event.target.value)}
                    placeholder="Contre-offre : Ex. 1 300 FCFA"
                    required
                    step="1"
                    type="number"
                    value={customPrice}
                  />
                </label>
                <div className="flex gap-2">
                  <input
                    aria-label="Message facultatif"
                    className="min-h-10 min-w-0 flex-1 rounded-xl border border-[#e5e9e3] bg-white px-3 text-sm outline-none focus:border-[#70b18a]"
                    onChange={(event) => setMessage(event.target.value)}
                    placeholder="Message (facultatif)"
                    value={message}
                  />
                  <button
                    className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-[#24845c] px-3 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60"
                    disabled={isSending}
                    type="submit"
                  >
                    <ArrowUp aria-hidden="true" className="size-4" />
                    Envoyer
                  </button>
                </div>
              </form>
            </div>
          ) : null}
          {threadError ? (
            <p aria-live="assertive" className="mt-2 rounded-lg bg-[#fff3f0] px-3 py-2 text-xs text-[#a94338]" role="alert">
              {threadError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
