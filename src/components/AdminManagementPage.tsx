import { useEffect, useMemo, useState } from 'react'
import type { AdminPasswordReset, AdminProfileRecord } from '../lib/supabaseClient'
import {
  addAdminDriverSubscriptionDays,
  listAdminProfiles,
  resetAdminUserPassword,
  updateAdminProfileRole,
} from '../lib/supabaseClient'
import type { UserProfile, UserRole, VehicleType } from '../types'

type AdminManagementPageProps = {
  profile: UserProfile
}

type RoleFilter = 'all' | UserRole
type PasswordResetResult = AdminPasswordReset

const editableRoleOptions: { value: UserRole; label: string }[] = [
  { value: 'client', label: 'Clients' },
  { value: 'driver', label: 'Conducteurs' },
  { value: 'admin', label: 'Admins' },
]

const roleOptions: { value: RoleFilter; label: string }[] = [
  { value: 'all', label: 'Tous' },
  ...editableRoleOptions,
]

function isSubscriptionActive(user: AdminProfileRecord): boolean {
  return user.role !== 'admin' &&
    user.estConducteur &&
    user.subscriptionStatus === 'active' &&
    Boolean(user.subscriptionExpiresAt) &&
    Date.parse(user.subscriptionExpiresAt ?? '') > Date.now()
}

function formatExpiry(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date invalide'
    : new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(date)
}

export function AdminManagementPage({ profile }: AdminManagementPageProps) {
  const [users, setUsers] = useState<AdminProfileRecord[]>([])
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [updatingProfileId, setUpdatingProfileId] = useState<string | null>(null)
  const [passwordResetResult, setPasswordResetResult] = useState<PasswordResetResult | null>(null)
  const [passwordCopyMessage, setPasswordCopyMessage] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (profile.role !== 'admin') return

    let active = true
    let requestPending = false
    const loadProfiles = async () => {
      if (requestPending) return
      requestPending = true
      try {
        const rows = await listAdminProfiles()
        if (active) {
          setUsers(rows)
          setError(null)
        }
      } catch (loadError) {
        if (active) {
          setUsers([])
          setError(loadError instanceof Error
            ? loadError.message
            : 'Le chargement des profils a échoué.')
        }
      } finally {
        requestPending = false
        if (active) setIsLoading(false)
      }
    }

    setUsers([])
    setIsLoading(true)
    void loadProfiles()
    const refreshInterval = window.setInterval(() => void loadProfiles(), 5_000)
    const refreshOnVisible = () => {
      if (document.visibilityState === 'visible') void loadProfiles()
    }
    document.addEventListener('visibilitychange', refreshOnVisible)

    return () => {
      active = false
      window.clearInterval(refreshInterval)
      document.removeEventListener('visibilitychange', refreshOnVisible)
    }
  }, [profile.role, refreshKey])

  const visibleUsers = useMemo(() => {
    const searchTerm = search.trim().toLocaleLowerCase('fr-FR')
    return users.filter((user) => {
      const hasClientMode = user.estClient
      const hasDriverMode = user.estConducteur
      const matchesRole = roleFilter === 'all' ||
        (roleFilter === 'client' && hasClientMode) ||
        (roleFilter === 'driver' && hasDriverMode) ||
        (roleFilter === 'admin' && user.role === 'admin')
      const matchesSearch = !searchTerm ||
        user.fullName.toLocaleLowerCase('fr-FR').includes(searchTerm) ||
        (user.phone ?? '').toLocaleLowerCase('fr-FR').includes(searchTerm)
      return matchesRole && matchesSearch
    })
  }, [roleFilter, search, users])

  async function handleRoleChange(user: AdminProfileRecord, nextRole: UserRole): Promise<void> {
    const nextVehicleType = nextRole === 'driver'
      ? user.vehicleType ?? 'moto'
      : nextRole === 'admin'
        ? user.vehicleType
        : null
    setUpdatingProfileId(user.id)
    setError(null)
    setNotice(null)
    try {
      await updateAdminProfileRole(user.id, nextRole, nextVehicleType)
      setNotice(`Le rôle de ${user.fullName || user.phone || 'cet utilisateur'} a été mis à jour.`)
      setIsLoading(true)
      setRefreshKey((key) => key + 1)
    } catch (updateError) {
      setError(updateError instanceof Error
        ? updateError.message
        : 'La modification du rôle a échoué.')
    } finally {
      setUpdatingProfileId(null)
    }
  }

  async function handleVehicleChange(user: AdminProfileRecord, vehicleType: VehicleType): Promise<void> {
    setUpdatingProfileId(user.id)
    setError(null)
    setNotice(null)
    try {
      await updateAdminProfileRole(user.id, 'driver', vehicleType)
      setNotice(`Le véhicule de ${user.fullName || user.phone || 'ce conducteur'} a été mis à jour.`)
      setIsLoading(true)
      setRefreshKey((key) => key + 1)
    } catch (updateError) {
      setError(updateError instanceof Error
        ? updateError.message
        : 'La modification du véhicule a échoué.')
    } finally {
      setUpdatingProfileId(null)
    }
  }

  async function handleSubscriptionChange(user: AdminProfileRecord): Promise<void> {
    setUpdatingProfileId(user.id)
    setError(null)
    setNotice(null)
    try {
      await addAdminDriverSubscriptionDays(user.id)
      setNotice(`Confirmation : 30 jours ont été ajoutés à l’abonnement de ${user.fullName || user.phone || 'ce conducteur'}.`)
      setIsLoading(true)
      setRefreshKey((key) => key + 1)
    } catch (updateError) {
      setError(updateError instanceof Error
        ? updateError.message
        : 'La modification de l’abonnement a échoué.')
    } finally {
      setUpdatingProfileId(null)
    }
  }

  async function handlePasswordReset(user: AdminProfileRecord): Promise<void> {
    setUpdatingProfileId(user.id)
    setError(null)
    setNotice(null)
    setPasswordCopyMessage(null)
    try {
      const result = await resetAdminUserPassword(user.id)
      setPasswordResetResult(result)
      setNotice(`Le mot de passe de ${result.fullName || result.phone} a été réinitialisé. Envoyez le mot de passe temporaire via WhatsApp.`)
    } catch (resetError) {
      setError(resetError instanceof Error
        ? resetError.message
        : 'La réinitialisation du mot de passe a échoué.')
    } finally {
      setUpdatingProfileId(null)
    }
  }

  async function handleCopyTemporaryPassword(): Promise<void> {
    if (!passwordResetResult) return
    try {
      await navigator.clipboard.writeText(passwordResetResult.temporaryPassword)
      setPasswordCopyMessage('Mot de passe temporaire copié.')
    } catch (copyError) {
      setPasswordCopyMessage(copyError instanceof Error
        ? `La copie a échoué : ${copyError.message}`
        : 'La copie du mot de passe a échoué.')
    }
  }

  if (profile.role !== 'admin') return null

  const clientCount = users.filter((user) => user.estClient).length
  const driverCount = users.filter((user) => user.estConducteur).length
  const adminCount = users.filter((user) => user.role === 'admin').length

  return (
    <section aria-labelledby="admin-management-title" className="space-y-5">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#24845c]">Administration</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.04em] text-[#1c2922]" id="admin-management-title">
          Utilisateurs et abonnements
        </h1>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: 'Clients', count: clientCount },
          { label: 'Conducteurs', count: driverCount },
          { label: 'Administrateurs', count: adminCount },
        ].map(({ label, count }) => (
          <article className="rounded-2xl border border-[#e8ebe5] bg-white p-4" key={label}>
            <p className="text-sm font-medium text-[#77827a]">{label}</p>
            <p className="mt-1 text-2xl font-bold text-[#1c2922]">{count}</p>
          </article>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="flex-1">
          <span className="sr-only">Rechercher par nom ou numéro</span>
          <input
            className="min-h-11 w-full rounded-xl border border-[#e5e9e3] bg-white px-3.5 text-sm text-[#28372d] outline-none focus:border-[#70b18a]"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher par nom ou numéro"
            type="search"
            value={search}
          />
        </label>
        <label>
          <span className="sr-only">Filtrer par rôle</span>
          <select
            className="min-h-11 w-full rounded-xl border border-[#e5e9e3] bg-white px-3.5 text-sm font-medium text-[#28372d] sm:w-auto"
            onChange={(event) => {
              const nextFilter = event.target.value
              if (nextFilter === 'all' || nextFilter === 'client' || nextFilter === 'driver' || nextFilter === 'admin') {
                setRoleFilter(nextFilter)
              }
            }}
            value={roleFilter}
          >
            {roleOptions.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <button
          className="min-h-11 rounded-xl border border-[#e5e9e3] bg-white px-4 text-sm font-semibold text-[#526057] hover:bg-[#f3f6f1] disabled:opacity-60"
          disabled={isLoading}
          onClick={() => {
            setError(null)
            setIsLoading(true)
            setRefreshKey((key) => key + 1)
          }}
          type="button"
        >
          Actualiser
        </button>
      </div>

      {error ? (
        <p aria-live="assertive" className="rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p aria-live="polite" className="rounded-xl border border-[#b8dfc4] bg-[#edf8f0] px-3.5 py-3 text-sm text-[#236844]">
          {notice}
        </p>
      ) : null}
      {passwordResetResult ? (
        <section aria-label="Envoyer le mot de passe temporaire" className="rounded-2xl border border-[#dcebe0] bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold text-[#1c2922]">Réinitialisation appliquée</h2>
              <p className="mt-1 text-sm text-[#526057]">
                {passwordResetResult.fullName || 'Utilisateur'} · {passwordResetResult.phone}
              </p>
            </div>
            <button
              aria-label="Fermer et effacer le mot de passe temporaire"
              className="rounded-lg px-2 py-1 text-sm font-semibold text-[#66766a] hover:bg-[#f3f6f1]"
              onClick={() => {
                setPasswordResetResult(null)
                setPasswordCopyMessage(null)
              }}
              type="button"
            >
              Effacer
            </button>
          </div>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-[#77827a]">Mot de passe temporaire</p>
          <code className="mt-1 block break-all rounded-lg bg-[#f7f9f6] px-3 py-2 font-mono text-sm font-bold text-[#1c2922]">
            {passwordResetResult.temporaryPassword}
          </code>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="min-h-10 rounded-xl border border-[#d7e5d9] px-3.5 text-sm font-semibold text-[#236844] hover:bg-[#f3f8f3]"
              onClick={() => void handleCopyTemporaryPassword()}
              type="button"
            >
              Copier le mot de passe
            </button>
            <a
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#24845c] px-3.5 text-sm font-semibold text-white hover:bg-[#1c714d]"
              href={`https://wa.me/${passwordResetResult.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Bonjour ${passwordResetResult.fullName || ''}, votre mot de passe Code Télimani a été réinitialisé. Votre mot de passe temporaire est : ${passwordResetResult.temporaryPassword}`)}`}
              rel="noreferrer"
              target="_blank"
            >
              Préparer le message WhatsApp
            </a>
          </div>
          {passwordCopyMessage ? (
            <p aria-live="polite" className="mt-2 text-sm text-[#526057]">{passwordCopyMessage}</p>
          ) : null}
          <p className="mt-3 text-xs leading-5 text-[#77827a]">
            La réinitialisation est déjà appliquée dans Supabase Auth. Transmettez ce mot de passe uniquement au numéro vérifié ci-dessus, puis effacez-le de cet écran.
          </p>
        </section>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-[#e8ebe5] bg-white">
        <table className="w-full min-w-[980px] border-collapse text-left text-sm">
          <thead className="bg-[#f5f8f4] text-xs uppercase tracking-wide text-[#66766a]">
            <tr>
              <th className="px-4 py-3 font-semibold">Utilisateur</th>
              <th className="px-4 py-3 font-semibold">Téléphone</th>
              <th className="px-4 py-3 font-semibold">Rôle</th>
              <th className="px-4 py-3 font-semibold">Véhicule</th>
              <th className="px-4 py-3 font-semibold">Abonnement</th>
              <th className="px-4 py-3 font-semibold">Expiration</th>
              <th className="px-4 py-3 font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#edf0eb]">
            {isLoading ? (
              <tr><td className="px-4 py-6 text-center text-[#77827a]" colSpan={7}>Chargement des utilisateurs…</td></tr>
            ) : visibleUsers.length === 0 ? (
              <tr><td className="px-4 py-6 text-center text-[#77827a]" colSpan={7}>Aucun utilisateur trouvé.</td></tr>
            ) : visibleUsers.map((user) => {
              const isUpdating = updatingProfileId === user.id
              const subscriptionActive = isSubscriptionActive(user)
              const hasClientMode = user.estClient
              const hasDriverMode = user.estConducteur
              const subscriptionLabel = subscriptionActive
                ? 'Actif'
                : user.subscriptionStatus === 'active'
                  ? 'Expiré'
                  : user.subscriptionStatus === 'expired'
                    ? 'Expiré'
                    : 'Inactif'

              return (
                <tr key={user.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#1c2922]">{user.fullName || 'Sans nom'}</p>
                    <p className="mt-0.5 max-w-[190px] break-all text-xs text-[#89938b]">{user.id}</p>
                  </td>
                  <td className="px-4 py-3 text-[#526057]">{user.phone || '—'}</td>
                  <td className="px-4 py-3">
                    <div aria-label="Espaces activés" className="mb-1.5 flex flex-wrap gap-1">
                      {hasClientMode ? <span className="rounded-full bg-[#edf6ef] px-2 py-0.5 text-[10px] font-semibold text-[#236844]">Client</span> : null}
                      {hasDriverMode ? <span className="rounded-full bg-[#eef2fa] px-2 py-0.5 text-[10px] font-semibold text-[#405a8b]">Conducteur</span> : null}
                      {user.role === 'admin' ? <span className="rounded-full bg-[#fff4df] px-2 py-0.5 text-[10px] font-semibold text-[#8a641c]">Admin</span> : null}
                    </div>
                    <label className="sr-only" htmlFor={`role-${user.id}`}>Rôle de {user.fullName || user.id}</label>
                    <select
                      className="min-h-9 rounded-lg border border-[#e5e9e3] bg-white px-2.5 text-sm"
                      disabled={isUpdating}
                      id={`role-${user.id}`}
                      onChange={(event) => {
                        const nextRole = event.target.value
                        if (nextRole === 'client' || nextRole === 'driver' || nextRole === 'admin') {
                          void handleRoleChange(user, nextRole)
                        }
                      }}
                      value={user.role}
                    >
                      {editableRoleOptions.map(({ value, label }) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    {hasDriverMode ? (
                      <select
                        aria-label={`Véhicule de ${user.fullName || user.id}`}
                        className="min-h-9 rounded-lg border border-[#e5e9e3] bg-white px-2.5 text-sm"
                        disabled={isUpdating}
                        onChange={(event) => {
                          if (event.target.value === 'moto' || event.target.value === 'taxi_voiture') {
                            void handleVehicleChange(user, event.target.value)
                          }
                        }}
                        value={user.vehicleType ?? 'moto'}
                      >
                        <option value="moto">Moto</option>
                        <option value="taxi_voiture">Taxi</option>
                      </select>
                    ) : '—'}
                  </td>
                  <td className="px-4 py-3 text-[#526057]">
                    {hasDriverMode ? subscriptionLabel : '—'}
                  </td>
                  <td className="px-4 py-3 text-[#526057]">
                    {hasDriverMode ? formatExpiry(user.subscriptionExpiresAt) : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-2">
                      {hasDriverMode ? (
                        <button
                          className="min-h-9 rounded-lg bg-[#24845c] px-3 text-xs font-semibold text-white hover:bg-[#1c714d] disabled:cursor-wait disabled:opacity-60"
                          disabled={isUpdating}
                          onClick={() => void handleSubscriptionChange(user)}
                          type="button"
                        >
                          {isUpdating ? 'Mise à jour…' : '+30 jours'}
                        </button>
                      ) : null}
                      <button
                        className="min-h-9 rounded-lg border border-[#d7e5d9] px-3 text-xs font-semibold text-[#236844] hover:bg-[#f3f8f3] disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isUpdating || !user.phone}
                        onClick={() => void handlePasswordReset(user)}
                        title={!user.phone ? 'Ajoutez un numéro de téléphone valide au profil pour contacter cet utilisateur.' : undefined}
                        type="button"
                      >
                        {isUpdating ? 'Réinitialisation…' : 'Réinitialiser mot de passe'}
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-[#89938b]">
        {visibleUsers.length} utilisateur{visibleUsers.length === 1 ? '' : 's'} affiché{visibleUsers.length === 1 ? '' : 's'} sur {users.length}.
      </p>
    </section>
  )
}
