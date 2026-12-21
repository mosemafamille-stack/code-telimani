import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, ChevronDown, Download, LogOut, MapPin, Moon, Sun, X } from 'lucide-react'
import type { ColorMode } from '../hooks/useColorMode'

type HeaderProps = {
  onLogout: () => void
  showInstallButton: boolean
  hasDeferredPrompt: boolean
  onInstall: () => void
  installError: string | null
  accountLinkRequired: boolean
  onLinkAccount: (password: string) => Promise<void>
  workspaceMode?: 'client' | 'driver'
  canUseClientWorkspace?: boolean
  canUseDriverWorkspace?: boolean
  onSwitchWorkspace?: (mode: 'client' | 'driver') => Promise<void>
  colorMode?: ColorMode
  onColorModeChange?: (mode: ColorMode) => void
}

function getInstallGuide() {
  const userAgent = navigator.userAgent
  const isIos = /iPhone|iPad|iPod/i.test(userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  return {
    browserName: isIos ? 'Safari' : 'Chrome',
    isIos,
    isInAppBrowser: /FBAN|FBAV|Instagram|TikTok|Bytedance|WhatsApp|Twitter|LinkedInApp|Snapchat|Line\/|MicroMessenger|GSA\//i.test(userAgent),
  }
}

export function Header({
  onLogout,
  showInstallButton,
  hasDeferredPrompt,
  onInstall,
  installError,
  accountLinkRequired,
  onLinkAccount,
  workspaceMode,
  canUseClientWorkspace = false,
  canUseDriverWorkspace = false,
  onSwitchWorkspace,
  colorMode = 'auto',
  onColorModeChange,
}: HeaderProps) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [linkError, setLinkError] = useState<string | null>(null)
  const [isLinking, setIsLinking] = useState(false)
  const [showInstallGuide, setShowInstallGuide] = useState(false)
  const [isSwitchingWorkspace, setIsSwitchingWorkspace] = useState(false)
  const [workspaceError, setWorkspaceError] = useState<string | null>(null)

  useEffect(() => {
    if (!showInstallGuide) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowInstallGuide(false)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showInstallGuide])

  async function handleWorkspaceSwitch(mode: 'client' | 'driver') {
    if (!onSwitchWorkspace) return
    setWorkspaceError(null)
    setIsSwitchingWorkspace(true)
    try {
      await onSwitchWorkspace(mode)
    } catch (error) {
      const workspaceName = mode === 'driver' ? 'Conducteur' : 'Client'
      setWorkspaceError(error instanceof Error
        ? `Impossible d’ouvrir l’Espace ${workspaceName} : ${error.message}`
        : `Impossible d’ouvrir l’Espace ${workspaceName}. Veuillez réessayer.`)
    } finally {
      setIsSwitchingWorkspace(false)
    }
  }

  function handleInstallClick() {
    if (hasDeferredPrompt) {
      onInstall()
      return
    }
    setShowInstallGuide(true)
  }

  async function handleLinkAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLinkError(null)
    if (password.length < 8) {
      setLinkError('Le mot de passe doit contenir au moins 8 caractères.')
      return
    }
    if (password !== confirmPassword) {
      setLinkError('Les mots de passe ne correspondent pas.')
      return
    }

    setIsLinking(true)
    try {
      await onLinkAccount(password)
      setPassword('')
      setConfirmPassword('')
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : 'La sécurisation du compte a échoué.')
    } finally {
      setIsLinking(false)
    }
  }

  return (
    <header className="relative z-10 border-b border-[#e9ece6] bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-[68px] max-w-[1240px] items-center justify-between px-4 sm:h-[76px] sm:px-6 lg:px-8">
        <a aria-label="Code Télimani, accueil" className="text-[1.2rem] font-bold tracking-[-0.055em] text-[#1d3327] sm:text-[1.35rem]" href="#">
          Code <span className="text-[#24845c]">Télimani</span>
        </a>

        <button className="hidden items-center gap-2 rounded-full border border-[#e8ebe5] px-3 py-2 text-left transition hover:bg-[#f7f9f6] sm:flex" type="button">
          <MapPin aria-hidden="true" className="size-4 text-[#24845c]" strokeWidth={2} />
          <span className="text-xs leading-tight">
            <span className="block font-semibold text-[#334139]">Afrique</span>
            <span className="block text-[#8a938c]">Mali</span>
          </span>
          <ChevronDown aria-hidden="true" className="ml-1 size-3.5 text-[#8a938c]" />
        </button>

        <div className="flex items-center gap-2">
          {onColorModeChange ? (
            <label className="flex min-h-10 items-center gap-1.5 rounded-full border border-[#e8ebe5] bg-white px-2.5 text-xs font-semibold text-[#526057]">
              {colorMode === 'dark' ? <Moon aria-hidden="true" className="size-4 text-[#24845c]" /> : <Sun aria-hidden="true" className="size-4 text-[#24845c]" />}
              <span className="sr-only">Mode d’affichage</span>
              <select
                aria-label="Mode d’affichage"
                className="max-w-[82px] bg-transparent outline-none"
                onChange={(event) => {
                  if (event.target.value === 'auto' || event.target.value === 'sun' || event.target.value === 'dark') {
                    onColorModeChange(event.target.value)
                  }
                }}
                value={colorMode}
              >
                <option value="auto">Auto</option>
                <option value="sun">Soleil</option>
                <option value="dark">Sombre</option>
              </select>
            </label>
          ) : null}
          {showInstallButton ? (
            <button
              aria-label="Installer l'application"
              className="flex min-h-10 items-center gap-1.5 rounded-full bg-[#24845c] px-2.5 text-xs font-semibold text-white transition hover:bg-[#1d704d] sm:gap-2 sm:px-3 sm:text-sm"
              onClick={handleInstallClick}
              title="Installer l'application"
              type="button"
            >
              <Download aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
              <span className="hidden min-[360px]:inline min-[420px]:hidden">Installer</span>
              <span className="hidden min-[420px]:inline">Installer l’app</span>
            </button>
          ) : null}
          <button
            aria-label="Se déconnecter"
            className="flex min-h-10 items-center gap-2 rounded-full border border-[#e8ebe5] bg-[#f7f9f6] px-3 text-sm font-semibold text-[#526057] transition hover:bg-[#edf3ed] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={accountLinkRequired}
            onClick={onLogout}
            title={accountLinkRequired ? 'Créez un mot de passe avant de vous déconnecter.' : undefined}
            type="button"
          >
            <LogOut aria-hidden="true" className="size-[17px]" strokeWidth={1.8} />
            <span>Déconnexion</span>
          </button>
        </div>
      </div>
      {workspaceMode && onSwitchWorkspace ? (
        <nav aria-label="Basculement entre les espaces" className="mx-auto flex max-w-[1240px] flex-wrap gap-2 px-4 pb-3 sm:px-6 lg:px-8">
          {canUseClientWorkspace && canUseDriverWorkspace ? (
            <>
              {([
                { mode: 'client', label: 'Espace Client' },
                { mode: 'driver', label: 'Espace Conducteur' },
              ] as const).map(({ mode, label }) => (
                <button
                  aria-current={workspaceMode === mode ? 'page' : undefined}
                  className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition sm:text-sm ${workspaceMode === mode ? 'bg-[#24845c] text-white' : 'border border-[#e8ebe5] bg-white text-[#526057] hover:bg-[#f3f6f1]'} disabled:cursor-wait disabled:opacity-60`}
                  disabled={isSwitchingWorkspace}
                  key={mode}
                  onClick={() => void handleWorkspaceSwitch(mode)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </>
          ) : workspaceMode === 'client' ? (
            <button
              className="min-h-9 rounded-lg bg-[#24845c] px-3 text-xs font-semibold text-white transition hover:bg-[#1d704d] disabled:cursor-wait disabled:opacity-60 sm:text-sm"
              disabled={isSwitchingWorkspace}
              onClick={() => void handleWorkspaceSwitch('driver')}
              type="button"
            >
              {isSwitchingWorkspace ? 'Activation…' : 'Devenir Conducteur'}
            </button>
          ) : (
            <button
              className="min-h-9 rounded-lg bg-[#24845c] px-3 text-xs font-semibold text-white transition hover:bg-[#1d704d] disabled:cursor-wait disabled:opacity-60 sm:text-sm"
              disabled={isSwitchingWorkspace}
              onClick={() => void handleWorkspaceSwitch('client')}
              type="button"
            >
              {isSwitchingWorkspace ? 'Activation…' : 'Commander une course (Mode Client)'}
            </button>
          )}
          {workspaceError ? (
            <p aria-live="assertive" className="basis-full text-xs text-[#a34832]" role="alert">{workspaceError}</p>
          ) : null}
        </nav>
      ) : null}
      {installError ? (
        <p aria-live="polite" className="mx-auto max-w-[1240px] px-4 pb-2 text-xs text-[#a34832] sm:px-6 lg:px-8" role="status">
          {installError}
        </p>
      ) : null}
      {accountLinkRequired ? (
        <section className="mx-auto max-w-[1240px] px-4 pb-4 sm:px-6 lg:px-8" aria-label="Sécuriser votre compte">
          <div className="rounded-2xl border border-[#f1dfb8] bg-[#fff9eb] p-4">
            <p className="text-sm font-semibold text-[#785c26]">Créez un mot de passe pour retrouver ce compte avec votre numéro sur un autre appareil.</p>
            <p className="mt-1 text-xs text-[#785c26]">Ce compte existant est encore anonyme. Sécurisez-le avant de vous déconnecter.</p>
            <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(event) => void handleLinkAccount(event)}>
              <label className="block text-xs font-semibold text-[#526057]">
                Nouveau mot de passe
                <input
                  autoComplete="new-password"
                  className="mt-1 min-h-10 w-full rounded-lg border border-[#e8d9b4] bg-white px-3 text-sm font-medium outline-none focus:border-[#70b18a]"
                  minLength={8}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type="password"
                  value={password}
                />
              </label>
              <label className="block text-xs font-semibold text-[#526057]">
                Confirmer le mot de passe
                <input
                  autoComplete="new-password"
                  className="mt-1 min-h-10 w-full rounded-lg border border-[#e8d9b4] bg-white px-3 text-sm font-medium outline-none focus:border-[#70b18a]"
                  minLength={8}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                  type="password"
                  value={confirmPassword}
                />
              </label>
              <button
                className="flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#24845c] px-4 text-sm font-semibold text-white transition hover:bg-[#1c714d] disabled:cursor-wait disabled:opacity-70"
                disabled={isLinking}
                type="submit"
              >
                {isLinking ? 'Sécurisation…' : 'Activer la connexion'}
                {!isLinking ? <ArrowRight aria-hidden="true" className="size-4" /> : null}
              </button>
            </form>
            {linkError ? <p aria-live="polite" className="mt-2 text-xs text-[#a34832]">{linkError}</p> : null}
          </div>
        </section>
      ) : null}
      {showInstallGuide ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowInstallGuide(false)
          }}
        >
          <section
            aria-describedby="install-guide-description"
            aria-labelledby="install-guide-title"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 className="text-base font-bold text-[#1d3327]" id="install-guide-title">
                Installer Code Télimani
              </h2>
              <button
                aria-label="Fermer les instructions"
                className="rounded-full p-1 text-[#526057] hover:bg-[#f1f4ef]"
                onClick={() => setShowInstallGuide(false)}
                type="button"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-[#526057]" id="install-guide-description">
              {(() => {
                const guide = getInstallGuide()
                return (
                  <>
                    {guide.isInAppBrowser ? (
                      <p>
                        Cette page est ouverte dans une autre application. Ouvrez le menu ou le partage, puis choisissez
                        {' « Ouvrir dans '}{guide.browserName}{' »'} avant de continuer.
                      </p>
                    ) : null}
                    <p>
                      {guide.isIos
                        ? 'Dans Safari, touchez Partager (le carré avec la flèche vers le haut), puis « Ajouter à l’écran d’accueil ».'
                        : 'Dans Chrome, ouvrez le menu ⋮, puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».'}
                    </p>
                  </>
                )
              })()}
            </div>
            <button
              className="mt-5 min-h-10 w-full rounded-lg bg-[#24845c] px-4 text-sm font-semibold text-white transition hover:bg-[#1d704d]"
              onClick={() => setShowInstallGuide(false)}
              type="button"
            >
              Compris
            </button>
          </section>
        </div>
      ) : null}
    </header>
  )
}
