import { Bike, LayoutDashboard, UserRound } from 'lucide-react'

export type AdminView = 'client' | 'driver' | 'admin'

type AdminViewSwitcherProps = {
  adminName: string
  activeView: AdminView
  onChange: (view: AdminView) => void
}

const views: { view: AdminView; label: string; Icon: typeof UserRound }[] = [
  { view: 'client', label: 'Espace Client', Icon: UserRound },
  { view: 'driver', label: 'Espace Conducteur', Icon: Bike },
  { view: 'admin', label: 'Gestion Admin', Icon: LayoutDashboard },
]

export function AdminViewSwitcher({ adminName, activeView, onChange }: AdminViewSwitcherProps) {
  return (
    <nav
      aria-label="Navigation administrateur"
      className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6 lg:px-8"
    >
      <p className="mr-auto text-sm font-semibold text-[#526057]">
        Administrateur : <span className="text-[#1c2922]">{adminName}</span>
      </p>
      <div className="flex flex-wrap gap-1 rounded-xl border border-[#e8ebe5] bg-white p-1">
        {views.map(({ view, label, Icon }) => {
          const isActive = activeView === view
          return (
            <button
              aria-current={isActive ? 'page' : undefined}
              className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition sm:text-sm ${isActive ? 'bg-[#24845c] text-white shadow-sm' : 'text-[#66766a] hover:bg-[#f3f6f1]'}`}
              key={view}
              onClick={() => onChange(view)}
              type="button"
            >
              <Icon aria-hidden="true" className="size-4" />
              {label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
