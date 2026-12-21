import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'

export function NetworkStatusBanner({ hasNetworkError = false }: { hasNetworkError?: boolean }) {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine)

  useEffect(() => {
    const updateStatus = () => setIsOnline(navigator.onLine)
    window.addEventListener('online', updateStatus)
    window.addEventListener('offline', updateStatus)
    return () => {
      window.removeEventListener('online', updateStatus)
      window.removeEventListener('offline', updateStatus)
    }
  }, [])

  if (isOnline && !hasNetworkError) return null

  return (
    <div aria-live="polite" className="fixed inset-x-0 top-0 z-[60] flex min-h-10 items-center justify-center gap-2 bg-[#573c16] px-3 py-2 text-center text-xs font-semibold text-white" role="status">
      <WifiOff aria-hidden="true" className="size-4 shrink-0" />
      Connexion instable — synchronisation automatique dès le retour du réseau
      {isOnline && hasNetworkError ? ' · Erreur réseau en attente' : ''}
    </div>
  )
}
