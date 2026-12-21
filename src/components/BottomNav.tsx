import { Clock3, Gift, House, UserRound } from 'lucide-react'

const workspaceItems = {
  client: [
    { label: 'Course', Icon: House },
    { label: 'Historique', Icon: Clock3 },
    { label: 'Parrainage', Icon: Gift },
    { label: 'Profil', Icon: UserRound },
  ],
  driver: [
    { label: 'Course', Icon: House },
    { label: 'Historique', Icon: Clock3 },
    { label: 'Parrainage', Icon: Gift },
    { label: 'Profil', Icon: UserRound },
  ],
}

type BottomNavProps = {
  activeTab: string
  onChange: (tab: string) => void
  workspace?: 'client' | 'driver'
  variant?: 'bottom' | 'inline'
}

export function BottomNav({ activeTab, onChange, workspace = 'client', variant = 'bottom' }: BottomNavProps) {
  const isInline = variant === 'inline'
  const items = workspaceItems[workspace]

  return (
    <nav
      aria-label="Navigation principale"
      className={isInline
        ? 'flex items-center gap-1 rounded-2xl border border-[#e8ebe5] bg-white p-1.5'
        : 'fixed inset-x-0 bottom-0 z-20 border-t border-[#e8ebe5] bg-white/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-md sm:hidden'}
      role="tablist"
    >
      <div className={`mx-auto flex items-center ${isInline ? 'w-full max-w-sm justify-center' : 'max-w-md justify-around'}`}>
        {items.map(({ label, Icon }) => {
          const active = activeTab === label
          return (
            <button
              aria-selected={active}
              className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition ${isInline ? 'flex-1' : 'min-w-[64px] flex-1 flex-col gap-1 px-1 py-1.5 text-[10px]'} ${active ? 'bg-[#e8f4eb] text-[#24845c]' : 'text-[#929b93] hover:bg-[#f3f6f1] hover:text-[#526057]'}`}
              key={label}
              onClick={() => onChange(label)}
              role="tab"
              type="button"
            >
              <Icon aria-hidden="true" className={isInline ? 'size-4' : 'size-[19px]'} strokeWidth={active ? 2.3 : 1.8} />
              {label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
