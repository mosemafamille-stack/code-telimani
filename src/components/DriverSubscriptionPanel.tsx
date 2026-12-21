import { useState, type FormEvent } from 'react'
import { Check, Copy } from 'lucide-react'
import type { UserProfile } from '../types'

type DriverSubscriptionPanelProps = {
  profile: UserProfile
  isActive: boolean
  onActivate: (code: string) => Promise<void>
}

function formatExpiry(value?: string | null): string {
  if (!value) return 'date inconnue'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'date inconnue'
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

const orangeMoneyUssd = '#144*1*1*75622812*2000*2#'
const waveNumber = '75622812'

async function copyText(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value)
    return
  } catch {
    const textarea = document.createElement('textarea')
    textarea.value = value
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    try {
      textarea.select()
      if (!document.execCommand('copy')) {
        throw new Error('La copie est indisponible sur cet appareil.')
      }
    } finally {
      textarea.remove()
    }
  }
}

export function DriverSubscriptionPanel({
  profile,
  isActive,
  onActivate,
}: DriverSubscriptionPanelProps) {
  const [isCopied, setIsCopied] = useState(false)
  const [code, setCode] = useState('')
  const [isActivating, setIsActivating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null)
  const expiry = profile.subscription_expires_at
  const subscriptionLabel = isActive
    ? 'Actif'
    : profile.subscription_status === 'expired' || profile.subscription_status === 'active'
      ? 'Expiré'
      : 'Inactif'

  async function handleCopyNumber(): Promise<void> {
    setError(null)
    try {
      await navigator.clipboard.writeText('+223 75 62 28 12')
      setIsCopied(true)
      window.setTimeout(() => setIsCopied(false), 2000)
    } catch {
      setError('Copie indisponible. Sélectionnez le numéro et copiez-le manuellement.')
    }
  }

  async function handleCopyPaymentValue(value: string, notice: string): Promise<void> {
    setError(null)
    setPaymentNotice(null)
    try {
      await copyText(value)
      setPaymentNotice(notice)
      window.setTimeout(() => setPaymentNotice(null), 5000)
    } catch (copyError) {
      setError(copyError instanceof Error ? copyError.message : 'La copie est indisponible sur cet appareil.')
    }
  }

  async function handleActivation(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setError(null)
    setSuccess(null)
    setIsActivating(true)
    try {
      await onActivate(code.trim())
      setCode('')
      setSuccess('Votre abonnement a été activé.')
    } catch (activationError) {
      setError(activationError instanceof Error
        ? activationError.message
        : 'L’activation par code a échoué.')
    } finally {
      setIsActivating(false)
    }
  }

  return (
    <section
      id="driver-subscription-options"
      aria-label="Abonnement conducteur"
      className={`mb-5 rounded-2xl border p-4 sm:p-5 ${isActive ? 'border-[#cce6d7] bg-[#f2faf4]' : 'border-[#f1dfb8] bg-[#fff9eb]'}`}
    >
      <p className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-bold ${isActive ? 'bg-[#e1f3e7] text-[#236844]' : 'bg-[#fff0d6] text-[#785c26]'}`}>
        {isActive ? (
          <Check aria-hidden="true" className="size-4" />
        ) : null}
        Abonnement {subscriptionLabel}
        {isActive ? ` jusqu’au ${formatExpiry(expiry)}` : ''}
      </p>
      <p className="mt-3 text-sm font-semibold text-[#35443a]">2 000 FCFA / mois (30 jours)</p>
      {!isActive ? (
        <p className="mt-2 text-sm font-bold leading-6 text-[#785c26]">
          Payez votre abonnement pour recevoir des clients et accepter des courses.
        </p>
      ) : null}
      <p className="mt-1 text-sm leading-6 text-[#66766a]">
        {isActive
          ? 'Pour renouveler, envoyez le montant par Orange Money ou Wave. Votre accès sera prolongé après validation par un administrateur.'
          : 'Après le paiement, votre abonnement sera activé après validation par un administrateur.'}
      </p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <button
          className="min-h-12 rounded-xl bg-[#f28c28] px-4 text-sm font-bold text-white transition hover:bg-[#dd7918]"
          onClick={() => {
            setPaymentNotice(null)
            window.location.href = `tel:${encodeURIComponent(orangeMoneyUssd)}`
          }}
          type="button"
        >
          Payer via Orange Money (2 000 FCFA)
        </button>
        <button
          className="min-h-12 rounded-xl bg-[#1976d2] px-4 text-sm font-bold text-white transition hover:bg-[#155fa9]"
          onClick={() => void handleCopyPaymentValue(
            waveNumber,
            "Numéro Wave 75622812 copié ! Ouvrez l'application Wave pour envoyer 2 000 FCFA.",
          )}
          type="button"
        >
          Payer via Wave (2 000 FCFA)
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          className="min-h-9 rounded-lg border border-[#e5e9e3] bg-white px-3 text-xs font-medium text-[#66766a] transition hover:bg-[#f5f8f4]"
          onClick={() => void handleCopyPaymentValue(orangeMoneyUssd, 'Code USSD Orange Money copié.')}
          type="button"
        >
          Copier le code USSD ({orangeMoneyUssd})
        </button>
        <button
          className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#dce5dc] bg-white px-3 text-xs font-semibold text-[#35443a] hover:bg-[#f5f8f4]"
          onClick={() => void handleCopyNumber()}
          type="button"
        >
          {isCopied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
          {isCopied ? 'Numéro copié' : 'Copier le numéro d’assistance'}
        </button>
        <a className="select-all text-sm font-bold tracking-wide text-[#1c714d] underline" href="tel:+22375622812">
          +223 75 62 28 12
        </a>
      </div>
      {error ? <p aria-live="assertive" className="mt-3 rounded-lg bg-[#fff3f0] px-3 py-2 text-sm text-[#a94338]">{error}</p> : null}
      {paymentNotice ? (
        <p
          aria-live="polite"
          className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-lg rounded-xl bg-[#edf8f0] px-4 py-3 text-sm font-semibold text-[#236844] shadow-lg sm:bottom-6"
          role="status"
        >
          {paymentNotice}
        </p>
      ) : null}
      {success ? <p aria-live="polite" className="mt-3 text-sm font-medium text-[#236844]">{success}</p> : null}
      <details className="mt-4 rounded-xl border border-[#e8ebe5] bg-white/80 p-3.5">
        <summary className="cursor-pointer text-xs font-semibold text-[#66766a]">
          J’ai un code d’activation
        </summary>
        <form className="mt-3 space-y-3" onSubmit={(event) => void handleActivation(event)}>
          <label className="block text-sm font-semibold text-[#35443a]" htmlFor="driver-subscription-code">
            Code d’activation
          </label>
          <input
            autoComplete="one-time-code"
            className="min-h-11 w-full rounded-xl border border-[#e5e9e3] bg-white px-3.5 text-sm font-medium text-[#28372d] outline-none focus:border-[#70b18a]"
            id="driver-subscription-code"
            onChange={(event) => setCode(event.target.value)}
            placeholder="Saisir le code"
            required
            value={code}
          />
          <button
            className="min-h-10 rounded-lg border border-[#e5e9e3] px-3 text-sm font-semibold text-[#526057] transition hover:bg-[#f5f8f4] disabled:cursor-wait disabled:opacity-70"
            disabled={isActivating || !code.trim()}
            type="submit"
          >
            {isActivating ? 'Activation…' : 'Activer avec le code'}
          </button>
        </form>
      </details>
    </section>
  )
}
