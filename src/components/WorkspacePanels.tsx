import type { CourseRecord } from '../lib/supabaseClient'
import type { UserProfile } from '../types'
import { Volume2 } from 'lucide-react'

function courseStatusLabel(status: CourseRecord['status']): string {
  const labels: Record<CourseRecord['status'], string> = {
    en_attente: 'En attente',
    acceptee: 'Acceptée',
    en_cours: 'En cours',
    terminee: 'Terminée',
    annulee: 'Annulée',
    aucun_conducteur: 'Aucun conducteur',
    refusee: 'Refusée',
  }
  return labels[status]
}

export function CourseHistoryPanel({ courses, error, loading }: {
  courses: CourseRecord[]
  error: string | null
  loading: boolean
}) {
  return (
    <section aria-label="Historique des courses" className="rounded-3xl border border-[#e8ebe5] bg-white p-5 shadow-sm">
      <h1 className="text-xl font-semibold text-[#1c2922]">Historique des courses</h1>
      {loading ? <p className="mt-3 text-sm text-[#77827a]">Chargement de l’historique…</p> : null}
      {error ? <p aria-live="polite" className="mt-3 text-sm text-[#a94338]">{error}</p> : null}
      {!loading && !error && courses.length === 0 ? <p className="mt-3 text-sm text-[#77827a]">Aucune course terminée ou annulée pour le moment.</p> : null}
      <ul className="mt-4 space-y-3">
        {courses.map((course) => (
          <li className="rounded-2xl border border-[#e8ebe5] bg-[#f7f9f6] p-4" key={course.id}>
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-semibold text-[#34433a]">{course.pickup} → {course.destination}</p>
              <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#526057]">{courseStatusLabel(course.status)}</span>
            </div>
            <p className="mt-2 text-sm text-[#526057]">
              {new Intl.NumberFormat('fr-FR').format(course.priceFcfa)} FCFA · {course.vehicleType === 'taxi_voiture' ? 'Taxi' : 'Moto'}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ProfilePanel({
  profile,
  onTestRideAlert,
  isTestingRideAlert = false,
  rideAlertError = null,
}: {
  profile: UserProfile
  onTestRideAlert?: () => void
  isTestingRideAlert?: boolean
  rideAlertError?: string | null
}) {
  return (
    <section aria-label="Mon profil" className="rounded-3xl border border-[#e8ebe5] bg-white p-5 shadow-sm">
      <h1 className="text-xl font-semibold text-[#1c2922]">Mon profil</h1>
      <dl className="mt-4 space-y-3 text-sm">
        <div><dt className="font-semibold text-[#77827a]">Nom</dt><dd className="mt-0.5 text-[#34433a]">{profile.firstName} {profile.lastName}</dd></div>
        <div><dt className="font-semibold text-[#77827a]">Téléphone</dt><dd className="mt-0.5 text-[#34433a]">{profile.phone}</dd></div>
        <div><dt className="font-semibold text-[#77827a]">Espace actif</dt><dd className="mt-0.5 text-[#34433a]">{profile.role === 'driver' ? 'Conducteur' : profile.role === 'admin' ? 'Administrateur' : 'Client'}</dd></div>
        {profile.role === 'driver' ? (
          <div><dt className="font-semibold text-[#77827a]">Véhicule</dt><dd className="mt-0.5 text-[#34433a]">{profile.vehicleType === 'taxi_voiture' ? 'Taxi · voiture' : profile.vehicleType === 'moto' ? 'Télimani · moto' : 'Non défini'}</dd></div>
        ) : null}
      </dl>
      {profile.role === 'driver' && onTestRideAlert ? (
        <div className="mt-5 border-t border-[#e8ebe5] pt-4">
          <button
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#dce5dc] bg-white px-4 text-sm font-semibold text-[#35443a] transition hover:bg-[#f5f8f4] disabled:cursor-wait disabled:opacity-70"
            disabled={isTestingRideAlert}
            onClick={onTestRideAlert}
            type="button"
          >
            <Volume2 aria-hidden="true" className="size-4" />
            {isTestingRideAlert ? 'Test de la sonnerie…' : 'Tester la sonnerie (6 s)'}
          </button>
          {rideAlertError ? (
            <p aria-live="polite" className="mt-2 text-sm text-[#a94338]" role="status">{rideAlertError}</p>
          ) : null}
        </div>
      ) : null}
      <p className="mt-4 text-xs text-[#77827a]">Ces informations sont affichées en lecture seule depuis votre profil existant.</p>
    </section>
  )
}
