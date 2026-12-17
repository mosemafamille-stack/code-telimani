import { useEffect, useState, type FormEvent } from 'react'
import { Copy, Gift, MessageCircle, UsersRound } from 'lucide-react'
import { getReferralCounts, type ReferralCounts } from '../lib/supabaseClient'
import type { UserProfile } from '../types'

type ReferralProgramCardProps = {
  profile: UserProfile
  onApplyCode: (code: string) => Promise<void>
  initialMessage?: string | null
}

function formatSubscriptionExpiry(value: string | null): string {
  if (!value) return 'Non définie'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date invalide'
    : new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(date)
}

export function ReferralProgramCard({
  profile,
  onApplyCode,
  initialMessage,
}: ReferralProgramCardProps) {
  const [counts, setCounts] = useState<ReferralCounts | null>(null)
  const [countsError, setCountsError] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [formSuccess, setFormSuccess] = useState<string | null>(null)
  const [isApplying, setIsApplying] = useState(false)
  const [isCopied, setIsCopied] = useState(false)
  const referralCode = profile.referral_code ?? profile.codeParrainage ?? null
  const profileId = profile.id
  const shareUrl = referralCode
    ? `${window.location.origin}/?ref=${encodeURIComponent(referralCode)}`
    : null

  useEffect(() => {
    if (!profileId) return
    let active = true
    let loading = false

    const loadCounts = async () => {
      if (loading) return
      loading = true
      try {
        const nextCounts = await getReferralCounts(profileId)
        if (active) {
          setCounts(nextCounts)
          setCountsError(null)
        }
      } catch (error) {
        if (active) {
          setCountsError(error instanceof Error
            ? error.message
            : 'Le chargement des récompenses de parrainage a échoué.')
        }
      } finally {
        loading = false
      }
    }

    void loadCounts()
    const intervalId = window.setInterval(() => void loadCounts(), 30_000)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void loadCounts()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      active = false
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [profileId])

  async function handleCopyCode(): Promise<void> {
    if (!referralCode) return
    setFormError(null)
    try {
      await navigator.clipboard.writeText(referralCode)
      setIsCopied(true)
      window.setTimeout(() => setIsCopied(false), 2_000)
    } catch (error) {
      setFormError(error instanceof Error
        ? `La copie du code a échoué : ${error.message}`
        : 'La copie du code a échoué.')
    }
  }

  async function handleApplyCode(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setFormError(null)
    setFormSuccess(null)
    if (!code.trim()) {
      setFormError('Saisissez le code de parrainage reçu.')
      return
    }

    setIsApplying(true)
    try {
      await onApplyCode(code.trim())
      setCode('')
      setFormSuccess('Code de parrainage validé. Merci !')
    } catch (error) {
      setFormError(error instanceof Error
        ? error.message
        : 'La validation du code de parrainage a échoué.')
    } finally {
      setIsApplying(false)
    }
  }

  const clientMessage = shareUrl
    ? `Besoin d’une course rapide en moto ou en voiture ? Commandez facilement avec Code Télimani : ${shareUrl}`
    : ''
  const driverMessage = shareUrl
    ? `Inscris-toi rapidement comme chauffeur sur Code Télimani avec mon lien : ${shareUrl} Dès que ton abonnement est payé et confirmé par l’admin, je gagne 10 jours gratuits !`
    : ''

  return (
    <section aria-label="Parrainage" className="mb-5 rounded-2xl border border-[#dcebe0] bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#edf6ef] text-[#24845c]">
          <Gift aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-[#1c2922]">Parrainer &amp; Gagner des jours gratuits</h2>
          <p className="mt-1 text-sm text-[#77827a]">Votre code unique</p>
          <p className="mt-1 break-all rounded-lg bg-[#f7f9f6] px-3 py-2 font-mono text-sm font-bold tracking-wide text-[#1c714d]">
            {referralCode || 'Code indisponible'}
          </p>
        </div>
      </div>

      <button
        className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#d7e5d9] px-3.5 text-sm font-semibold text-[#236844] transition hover:bg-[#f3f8f3] disabled:cursor-not-allowed disabled:opacity-50"
        disabled={!referralCode}
        onClick={() => void handleCopyCode()}
        type="button"
      >
        <Copy aria-hidden="true" className="size-4" />
        {isCopied ? 'Code copié' : 'Copier le code'}
      </button>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <a
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-white transition ${shareUrl ? 'bg-[#24845c] hover:bg-[#1c714d]' : 'pointer-events-none bg-[#aab5ac]'}`}
          href={shareUrl ? `https://wa.me/?text=${encodeURIComponent(clientMessage)}` : undefined}
          rel="noreferrer"
          target="_blank"
        >
          <MessageCircle aria-hidden="true" className="size-4" />
          Inviter un client
        </a>
        <a
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-white transition ${shareUrl ? 'bg-[#24845c] hover:bg-[#1c714d]' : 'pointer-events-none bg-[#aab5ac]'}`}
          href={shareUrl ? `https://wa.me/?text=${encodeURIComponent(driverMessage)}` : undefined}
          rel="noreferrer"
          target="_blank"
        >
          <MessageCircle aria-hidden="true" className="size-4" />
          Inviter un chauffeur
        </a>
      </div>

      <ul className="mt-4 space-y-2 rounded-xl bg-[#f7f9f6] p-3 text-sm leading-5 text-[#526057]">
        <li>1 client invité qui termine sa 1ère course = <strong>+2 jours gratuits (automatique)</strong></li>
        <li>1 chauffeur invité qui paie son abonnement = <strong>+10 jours gratuits</strong> (validé dès que le paiement du conducteur invité est confirmé — 3 chauffeurs = 1 mois gratuit !)</li>
      </ul>

      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#526057]">
        <p className="inline-flex items-center gap-1.5">
          <UsersRound aria-hidden="true" className="size-4 text-[#24845c]" />
          Clients validés : <strong>{counts?.clients ?? '—'}</strong>
        </p>
        <p className="inline-flex items-center gap-1.5">
          <UsersRound aria-hidden="true" className="size-4 text-[#24845c]" />
          Chauffeurs validés : <strong>{counts?.conducteurs ?? '—'}</strong>
        </p>
        <p className="font-semibold text-[#1c714d]">
          Total gagné : {counts?.bonusDays ?? profile.referral_bonus_days ?? 0} jours
        </p>
      </div>
      {(profile.est_conducteur ?? profile.role === 'driver') ? (
        <p className="mt-2 text-sm text-[#526057]">
          Expiration abonnement conducteur : <strong>{formatSubscriptionExpiry(
            counts ? counts.subscriptionExpiresAt : profile.subscription_expires_at ?? profile.abonnementExpireLe ?? null,
          )}</strong>
        </p>
      ) : null}

      {countsError ? (
        <p aria-live="polite" className="mt-3 rounded-lg bg-[#fff5f1] px-3 py-2 text-sm text-[#a34832]">{countsError}</p>
      ) : null}
      {initialMessage ? (
        <p aria-live="polite" className="mt-3 rounded-lg bg-[#fff5f1] px-3 py-2 text-sm text-[#a34832]">{initialMessage}</p>
      ) : null}

      <div className="mt-5 border-t border-[#edf0eb] pt-4">
        {profile.referred_by ? (
          <p className="text-sm font-medium text-[#526057]">Un code de parrainage est déjà associé à votre compte.</p>
        ) : (
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void handleApplyCode(event)}>
            <label className="sr-only" htmlFor="manual-referral-code">J’ai un code de parrainage</label>
            <input
              autoComplete="off"
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#e5e9e3] bg-[#fbfcfa] px-3.5 text-sm text-[#28372d] outline-none focus:border-[#70b18a]"
              id="manual-referral-code"
              onChange={(event) => setCode(event.target.value)}
              placeholder="J’ai un code de parrainage"
              value={code}
            />
            <button
              className="min-h-11 rounded-xl bg-[#1d3327] px-4 text-sm font-semibold text-white transition hover:bg-[#28513a] disabled:cursor-wait disabled:opacity-60"
              disabled={isApplying}
              type="submit"
            >
              {isApplying ? 'Validation…' : 'Valider'}
            </button>
          </form>
        )}
        {formError ? <p aria-live="polite" className="mt-2 text-sm text-[#a34832]">{formError}</p> : null}
        {formSuccess ? <p aria-live="polite" className="mt-2 text-sm text-[#1c714d]">{formSuccess}</p> : null}
      </div>
    </section>
  )
}
