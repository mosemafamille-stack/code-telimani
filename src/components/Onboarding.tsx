import { useState, type FormEvent } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Bike, CarFront, Check, MessageCircle, Phone, UserRound } from 'lucide-react'
import type { UserProfile } from '../types'

type OnboardingProps = {
  onComplete: (profile: UserProfile, password: string) => Promise<void>
  onLogin: (identifier: string, password: string) => Promise<void>
  storageError?: string | null
}

type ProfileChoice = Pick<UserProfile, 'role' | 'vehicleType'>
type AuthScreen = 'home' | 'login' | 'signup' | 'forgot-password'

const namePattern = /^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u
const passwordRecoveryWhatsApp = '22352222020'

function getMalianWhatsAppNumber(value: string): string | null {
  const digits = value.replace(/\D/g, '')
  if (/^\d{8}$/.test(digits)) return `223${digits}`
  if (/^223\d{8}$/.test(digits)) return digits
  if (/^00223\d{8}$/.test(digits)) return digits.slice(2)
  return null
}

export function Onboarding({ onComplete, onLogin, storageError }: OnboardingProps) {
  const [screen, setScreen] = useState<AuthScreen>('home')
  const [profileChoice, setProfileChoice] = useState<ProfileChoice | null>(null)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [loginIdentifier, setLoginIdentifier] = useState('')
  const [recoveryPhone, setRecoveryPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [parrainePar, setParrainePar] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submissionError, setSubmissionError] = useState<string | null>(null)
  const [submissionSuccess, setSubmissionSuccess] = useState<string | null>(null)
  const [supportWhatsAppUrl, setSupportWhatsAppUrl] = useState<string | null>(null)

  const errors = submitted
    ? {
        firstName: namePattern.test(firstName.trim()) ? '' : 'Saisissez un prénom valide.',
        lastName: namePattern.test(lastName.trim()) ? '' : 'Saisissez un nom valide.',
        phone: /^\d{8}$/.test(phone) ? '' : 'Le numéro doit contenir 8 chiffres après +223.',
        password: password.length >= 8 ? '' : 'Le mot de passe doit contenir au moins 8 caractères.',
        confirmPassword: confirmPassword === password ? '' : 'Les mots de passe ne correspondent pas.',
      }
    : { firstName: '', lastName: '', phone: '', password: '', confirmPassword: '' }

  function showScreen(nextScreen: AuthScreen) {
    setScreen(nextScreen)
    setProfileChoice(null)
    setSubmitted(false)
    setSubmissionError(null)
    setSubmissionSuccess(null)
    setSupportWhatsAppUrl(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmissionError(null)

    setSubmitted(true)
    if (
      !profileChoice ||
      !namePattern.test(firstName.trim()) ||
      !namePattern.test(lastName.trim()) ||
      !/^\d{8}$/.test(phone) ||
      password.length < 8 ||
      confirmPassword !== password
    ) {
      return
    }

    setSubmitting(true)
    try {
      const profile: UserProfile = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: `+223${phone}`,
        ...profileChoice,
        parrainePar: parrainePar.trim(),
      }
      await onComplete(profile, password)
    } catch (error) {
      setSubmissionError(
        error instanceof Error
          ? error.message
          : 'Une erreur inattendue est survenue pendant la création du profil.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmissionError(null)
    setSubmitted(true)
    if (!loginIdentifier.trim() || !password) return

    setSubmitting(true)
    try {
      await onLogin(loginIdentifier, password)
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : 'La connexion a échoué.')
    } finally {
      setSubmitting(false)
    }
  }

  function handlePasswordResetRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmissionError(null)
    setSubmissionSuccess(null)
    const phone = getMalianWhatsAppNumber(recoveryPhone)
    if (!phone) {
      setSubmissionError('Saisissez un numéro malien valide de 8 chiffres, avec ou sans indicatif +223.')
      return
    }

    const message = `Bonjour, j’ai oublié le mot de passe de mon compte Code Télimani. Mon numéro de téléphone est +${phone}. Merci de m’aider à le réinitialiser.`
    const whatsappUrl = `https://wa.me/${passwordRecoveryWhatsApp}?text=${encodeURIComponent(message)}`
    setSupportWhatsAppUrl(whatsappUrl)
    try {
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer')
      setSubmissionSuccess('Un message WhatsApp prérempli s’ouvre. Envoyez-le pour que l’administrateur réinitialise votre mot de passe.')
    } catch (error) {
      setSubmissionSuccess('La fenêtre WhatsApp n’a pas pu être ouverte. Utilisez le lien ci-dessous pour envoyer votre demande.')
      setSubmissionError(error instanceof Error
        ? `L’ouverture de WhatsApp a échoué : ${error.message}`
        : 'L’ouverture de WhatsApp a échoué.')
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f6f2] px-4 py-8 sm:px-6">
      <section className="w-full max-w-[440px]">
        <a aria-label="Code Télimani" className="mb-7 inline-block text-xl font-bold tracking-[-0.055em] text-[#1d3327]" href="#">
          Code <span className="text-[#24845c]">Télimani</span>
        </a>

        <div className="rounded-3xl border border-[#e8ebe5] bg-white p-5 shadow-[0_12px_40px_rgba(24,45,32,0.07)] sm:p-8">
          {screen === 'home' ? (
            <>
              <span className="grid size-12 place-items-center rounded-2xl bg-[#edf6ef] text-[#24845c]">
                <UserRound aria-hidden="true" className="size-6" />
              </span>
              <p className="mt-5 text-xs font-bold uppercase tracking-[0.14em] text-[#24845c]">Bienvenue sur Code Télimani</p>
              <h1 className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-[#1c2922] sm:text-[1.8rem]">Bienvenue&nbsp;!</h1>
              <p className="mt-2 text-sm leading-6 text-[#7b857d]">Connectez-vous ou créez votre compte pour continuer.</p>
              {storageError ? (
                <p aria-live="polite" className="mt-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">{storageError}</p>
              ) : null}

              <div className="mt-6 space-y-3">
                <RoleOption
                  description="J’ai déjà un compte et souhaite retrouver mon profil."
                  icon={<UserRound aria-hidden="true" className="size-5" />}
                  label="Connexion"
                  onClick={() => showScreen('login')}
                />
                <RoleOption
                  description="Je souhaite rejoindre Télimani et créer un profil."
                  icon={<Bike aria-hidden="true" className="size-5" />}
                  label="Créer un compte"
                  onClick={() => showScreen('signup')}
                />
              </div>
            </>
          ) : screen === 'login' ? (
            <LoginForm
              identifier={loginIdentifier}
              password={password}
              setIdentifier={setLoginIdentifier}
              setPassword={setPassword}
              onBack={() => showScreen('home')}
              onForgotPassword={() => {
                const phone = getMalianWhatsAppNumber(loginIdentifier)
                setRecoveryPhone(phone ? `+${phone}` : '')
                showScreen('forgot-password')
              }}
              onSubmit={(event) => void handleLogin(event)}
              error={submissionError}
              isSubmitted={submitted}
              storageError={storageError}
              isSubmitting={submitting}
            />
          ) : screen === 'forgot-password' ? (
            <>
              <button
                aria-label="Retour à la connexion"
                className="mb-5 inline-flex items-center gap-2 rounded-lg py-1 text-sm font-semibold text-[#647168] transition hover:text-[#24845c]"
                onClick={() => showScreen('login')}
                type="button"
              >
                <ArrowLeft aria-hidden="true" className="size-4" />
                Retour à la connexion
              </button>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#24845c]">Récupération du compte</p>
              <h1 className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-[#1c2922] sm:text-[1.8rem]">Mot de passe oublié ?</h1>
              <p className="mt-2 text-sm leading-6 text-[#7b857d]">Indiquez le numéro associé à votre compte. WhatsApp préparera une demande de réinitialisation à l’administrateur.</p>
              {submissionError ? (
                <p aria-live="polite" className="mt-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">{submissionError}</p>
              ) : null}
              {submissionSuccess ? (
                <p aria-live="polite" className="mt-4 rounded-xl border border-[#cfe6d4] bg-[#edf8ef] px-3.5 py-3 text-sm text-[#236844]">{submissionSuccess}</p>
              ) : null}
              <form className="mt-6 space-y-4" noValidate onSubmit={handlePasswordResetRequest}>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-[#35443a]">Numéro de téléphone du compte</span>
                  <input
                    autoComplete="tel"
                    className="min-h-[50px] w-full rounded-xl border border-[#e5e9e3] bg-[#fbfcfa] px-3.5 text-sm font-medium text-[#28372d] outline-none focus:border-[#70b18a]"
                    onChange={(event) => setRecoveryPhone(event.target.value)}
                    placeholder="+223 70 12 34 56"
                    required
                    type="tel"
                    value={recoveryPhone}
                  />
                </label>
                <button className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#24845c] px-4 text-sm font-semibold text-white transition hover:bg-[#1c714d]" type="submit">
                  <MessageCircle aria-hidden="true" className="size-4" />
                  Contacter l’administrateur sur WhatsApp
                </button>
              </form>
              {supportWhatsAppUrl ? (
                <a
                  className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#d7e5d9] px-4 text-sm font-semibold text-[#236844] hover:bg-[#f3f8f3]"
                  href={supportWhatsAppUrl}
                  rel="noreferrer"
                  target="_blank"
                >
                  <MessageCircle aria-hidden="true" className="size-4" />
                  Ouvrir WhatsApp si rien ne s’est lancé
                </a>
              ) : null}
            </>
          ) : !profileChoice ? (
            <>
              <button
                aria-label="Retour à l’accueil"
                className="mb-5 inline-flex items-center gap-2 rounded-lg py-1 text-sm font-semibold text-[#647168] transition hover:text-[#24845c]"
                onClick={() => showScreen('home')}
                type="button"
              >
                <ArrowLeft aria-hidden="true" className="size-4" />
                Retour
              </button>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#24845c]">Créer un compte</p>
              <h1 className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-[#1c2922] sm:text-[1.8rem]">Choisissez votre profil</h1>
              <p className="mt-2 text-sm leading-6 text-[#7b857d]">Sélectionnez le profil qui correspond à votre activité.</p>
              {storageError ? (
                <p aria-live="polite" className="mt-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">{storageError}</p>
              ) : null}
              <div className="mt-6 space-y-3">
                <RoleOption
                  description="Je commande une course en moto ou en taxi voiture."
                  icon={<UserRound aria-hidden="true" className="size-5" />}
                  label="Client"
                  onClick={() => setProfileChoice({ role: 'client', vehicleType: null })}
                />
                <RoleOption
                  description="Je reçois les demandes de courses en moto."
                  icon={<Bike aria-hidden="true" className="size-5" />}
                  label="Conducteur moto (Télimani)"
                  onClick={() => setProfileChoice({ role: 'driver', vehicleType: 'moto' })}
                />
                <RoleOption
                  description="Je reçois les demandes de courses en voiture."
                  icon={<CarFront aria-hidden="true" className="size-5" />}
                  label="Conducteur voiture (Taxi)"
                  onClick={() => setProfileChoice({ role: 'driver', vehicleType: 'taxi_voiture' })}
                />
              </div>
            </>
          ) : (
            <>
              <button
                aria-label="Changer de profil"
                className="mb-5 inline-flex items-center gap-2 rounded-lg py-1 text-sm font-semibold text-[#647168] transition hover:text-[#24845c]"
                onClick={() => {
                  setProfileChoice(null)
                  setSubmissionError(null)
                }}
                type="button"
              >
                <ArrowLeft aria-hidden="true" className="size-4" />
                Retour
              </button>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#24845c]">
                Profil {profileChoice.role === 'client'
                  ? 'client'
                  : profileChoice.vehicleType === 'taxi_voiture'
                    ? 'conducteur voiture (Taxi)'
                    : 'conducteur moto (Télimani)'}
              </p>
              <h1 className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-[#1c2922] sm:text-[1.8rem]">Vos informations</h1>
              <p className="mt-2 text-sm leading-6 text-[#7b857d]">Renseignez vos coordonnées et créez un mot de passe pour votre compte.</p>

              {storageError ? (
                <p aria-live="polite" className="mt-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
                  {storageError}
                </p>
              ) : null}
              {submissionError ? (
                <p aria-live="polite" className="mt-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
                  {submissionError}
                </p>
              ) : null}

              <form className="mt-6 space-y-4" noValidate onSubmit={(event) => void handleSubmit(event)}>
                    <TextField
                      autoComplete="given-name"
                      error={errors.firstName}
                      id="first-name"
                      label="Prénom"
                      onChange={setFirstName}
                      placeholder="Votre prénom"
                      value={firstName}
                    />
                    <TextField
                      autoComplete="family-name"
                      error={errors.lastName}
                      id="last-name"
                      label="Nom"
                      onChange={setLastName}
                      placeholder="Votre nom"
                      value={lastName}
                    />

                    <PhoneField phone={phone} setPhone={setPhone} error={errors.phone} />

                    <PasswordField
                      error={errors.password}
                      hint="Au moins 8 caractères. Aucun SMS ne sera envoyé."
                      id="password"
                      label="Mot de passe"
                      onChange={setPassword}
                      value={password}
                    />
                    <PasswordField
                      error={errors.confirmPassword}
                      id="confirm-password"
                      label="Confirmer le mot de passe"
                      onChange={setConfirmPassword}
                      value={confirmPassword}
                    />

                    <TextField
                      autoComplete="off"
                      error=""
                      id="referral-code"
                      label="Code de parrainage (facultatif)"
                      onChange={setParrainePar}
                      placeholder="Code communiqué par votre parrain"
                      value={parrainePar}
                    />

                    <button className="mt-2 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#24845c] px-4 text-sm font-semibold text-white shadow-[0_8px_16px_rgba(36,132,92,0.2)] transition hover:bg-[#1c714d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24845c] active:translate-y-px disabled:cursor-wait disabled:opacity-70" disabled={submitting} type="submit">
                      {submitting ? 'Création du compte…' : 'Créer mon compte'}
                      {!submitting ? <ArrowRight aria-hidden="true" className="size-4" /> : null}
                    </button>
                <p className="flex items-center justify-center gap-1.5 text-xs text-[#89938b]">
                  <Check aria-hidden="true" className="size-3.5 text-[#24845c]" />
                  Connexion par numéro et mot de passe, sans SMS.
                </p>
              </form>
            </>
          )}
        </div>
        <p className="mt-5 text-center text-xs text-[#89938b]">Un service de transport pensé pour vos déplacements en Afrique.</p>
      </section>
    </main>
  )
}

type LoginFormProps = {
  identifier: string
  password: string
  setIdentifier: (value: string) => void
  setPassword: (value: string) => void
  onBack: () => void
  onForgotPassword: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  error: string | null
  isSubmitted: boolean
  storageError?: string | null
  isSubmitting: boolean
}

function LoginForm({
  identifier,
  password,
  setIdentifier,
  setPassword,
  onBack,
  onForgotPassword,
  onSubmit,
  error,
  isSubmitted,
  storageError,
  isSubmitting,
}: LoginFormProps) {
  return (
    <>
      <button
        aria-label="Retour à l’accueil"
        className="mb-5 inline-flex items-center gap-2 rounded-lg py-1 text-sm font-semibold text-[#647168] transition hover:text-[#24845c]"
        onClick={onBack}
        type="button"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Retour
      </button>
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#24845c]">Connexion</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-[#1c2922] sm:text-[1.8rem]">Retrouvez votre compte</h1>
      <p className="mt-2 text-sm leading-6 text-[#7b857d]">Connectez-vous avec l’email ou le numéro de téléphone associé à votre profil.</p>
      {storageError ? (
        <p aria-live="polite" className="mt-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">{storageError}</p>
      ) : null}
      {error ? (
        <p aria-live="polite" className="mt-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">{error}</p>
      ) : null}
      <form className="mt-6 space-y-4" noValidate onSubmit={onSubmit}>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-[#35443a]">Email ou numéro de téléphone</span>
          <input
            autoComplete="username"
            className={`min-h-[50px] w-full rounded-xl border bg-[#fbfcfa] px-3.5 text-sm font-medium text-[#28372d] outline-none ${isSubmitted && !identifier.trim() ? 'border-[#d77b68]' : 'border-[#e5e9e3] focus:border-[#70b18a]'}`}
            onChange={(event) => setIdentifier(event.target.value)}
            placeholder="nom@telimani.ml ou 70 12 34 56"
            required
            type="text"
            value={identifier}
          />
          {isSubmitted && !identifier.trim() ? (
            <span className="mt-1.5 block text-xs text-[#b34d37]">Saisissez votre email ou numéro de téléphone.</span>
          ) : (
            <span className="mt-1.5 block text-xs text-[#89938b]">Email complet ou numéro malien avec ou sans indicatif +223.</span>
          )}
        </label>
        <PasswordField
          error={isSubmitted && !password ? 'Le mot de passe est obligatoire.' : ''}
          id="login-password"
          label="Mot de passe"
          onChange={setPassword}
          value={password}
        />
        <button className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#24845c] px-4 text-sm font-semibold text-white shadow-[0_8px_16px_rgba(36,132,92,0.2)] transition hover:bg-[#1c714d] disabled:cursor-wait disabled:opacity-70" disabled={isSubmitting} type="submit">
          {isSubmitting ? 'Connexion…' : 'Se connecter'}
          {!isSubmitting ? <ArrowRight aria-hidden="true" className="size-4" /> : null}
        </button>
        <button
          className="w-full text-center text-sm font-semibold text-[#24845c] underline-offset-2 hover:underline"
          onClick={onForgotPassword}
          type="button"
        >
          Mot de passe oublié ?
        </button>
      </form>
    </>
  )
}

type PhoneFieldProps = {
  phone: string
  setPhone: (value: string) => void
  error: string
}

function PhoneField({ phone, setPhone, error }: PhoneFieldProps) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-semibold text-[#35443a]" htmlFor="phone">
        Numéro de téléphone
      </label>
      <div className={`flex min-h-[50px] items-center rounded-xl border bg-[#fbfcfa] transition focus-within:ring-2 ${error ? 'border-[#d77b68] focus-within:ring-[#d77b68]/10' : 'border-[#e5e9e3] focus-within:border-[#70b18a] focus-within:ring-[#2b8a5d]/10'}`}>
        <span className="flex h-full items-center gap-2 border-r border-[#e5e9e3] px-3.5 text-sm font-semibold text-[#4f6256]">
          <Phone aria-hidden="true" className="size-4 text-[#24845c]" />
          +223
        </span>
        <input
          aria-describedby={error ? 'phone-error' : 'phone-hint'}
          aria-invalid={Boolean(error)}
          autoComplete="tel-national"
          className="min-w-0 flex-1 bg-transparent px-3.5 py-3 text-sm font-medium tracking-[0.04em] text-[#28372d] outline-none placeholder:tracking-normal placeholder:text-[#a0a8a1]"
          id="phone"
          inputMode="numeric"
          maxLength={8}
          onChange={(event) => setPhone(event.target.value.replace(/\D/g, '').slice(0, 8))}
          placeholder="70 12 34 56"
          required
          type="tel"
          value={phone}
        />
      </div>
      {error ? (
        <p className="mt-1.5 text-xs text-[#b34d37]" id="phone-error">{error}</p>
      ) : (
        <p className="mt-1.5 text-xs text-[#89938b]" id="phone-hint">Entrez les 8 chiffres de votre numéro malien.</p>
      )}
    </div>
  )
}

type PasswordFieldProps = {
  error: string
  hint?: string
  id: string
  label: string
  onChange: (value: string) => void
  value: string
}

function PasswordField({ error, hint, id, label, onChange, value }: PasswordFieldProps) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-[#35443a]">{label}</span>
      <input
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        aria-invalid={Boolean(error)}
        autoComplete={id === 'login-password' ? 'current-password' : 'new-password'}
        className={`min-h-[50px] w-full rounded-xl border bg-[#fbfcfa] px-3.5 text-sm font-medium text-[#28372d] outline-none ${error ? 'border-[#d77b68]' : 'border-[#e5e9e3] focus:border-[#70b18a]'}`}
        id={id}
        minLength={id === 'login-password' ? undefined : 8}
        onChange={(event) => onChange(event.target.value)}
        required
        type="password"
        value={value}
      />
      {error ? <span className="mt-1.5 block text-xs text-[#b34d37]" id={`${id}-error`}>{error}</span> : null}
      {hint ? <span className="mt-1.5 block text-xs text-[#89938b]" id={`${id}-hint`}>{hint}</span> : null}
    </label>
  )
}

type RoleOptionProps = {
  description: string
  icon: ReactNode
  label: string
  onClick: () => void
}

function RoleOption({ description, icon, label, onClick }: RoleOptionProps) {
  return (
    <button
      className="group flex min-h-[82px] w-full items-center gap-3 rounded-2xl border border-[#e5e9e3] p-4 text-left transition hover:border-[#9ac8a8] hover:bg-[#f8fbf8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24845c]"
      onClick={onClick}
      type="button"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#edf6ef] text-[#24845c] transition group-hover:bg-white">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-[#2c3b31]">{label}</span>
        <span className="mt-1 block text-xs leading-5 text-[#7b857d]">{description}</span>
      </span>
      <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-[#8a968d] transition group-hover:translate-x-0.5 group-hover:text-[#24845c]" />
    </button>
  )
}

type TextFieldProps = {
  autoComplete: string
  error: string
  id: string
  label: string
  onChange: (value: string) => void
  placeholder: string
  value: string
}

function TextField({ autoComplete, error, id, label, onChange, placeholder, value }: TextFieldProps) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-semibold text-[#35443a]" htmlFor={id}>{label}</label>
      <input
        aria-describedby={error ? `${id}-error` : undefined}
        aria-invalid={Boolean(error)}
        autoComplete={autoComplete}
        className={`min-h-[50px] w-full rounded-xl border bg-[#fbfcfa] px-3.5 text-sm font-medium text-[#28372d] outline-none transition placeholder:font-normal placeholder:text-[#a0a8a1] focus:ring-2 ${error ? 'border-[#d77b68] focus:ring-[#d77b68]/10' : 'border-[#e5e9e3] focus:border-[#70b18a] focus:ring-[#2b8a5d]/10'}`}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type="text"
        value={value}
      />
      {error ? <p className="mt-1.5 text-xs text-[#b34d37]" id={`${id}-error`}>{error}</p> : null}
    </div>
  )
}
