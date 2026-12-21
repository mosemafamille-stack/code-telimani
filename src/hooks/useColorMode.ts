import { useEffect, useState } from 'react'

export type ColorMode = 'auto' | 'sun' | 'dark'
const colorModeStorageKey = 'code-telimani-color-mode'

function readColorMode(): ColorMode {
  try {
    const stored = window.localStorage.getItem(colorModeStorageKey)
    if (stored === 'sun' || stored === 'dark' || stored === 'auto') return stored
  } catch {
    // Keep the accessible automatic theme when storage is disabled.
  }
  return 'auto'
}

export function useColorMode(): [ColorMode, (mode: ColorMode) => void] {
  const [mode, setMode] = useState<ColorMode>(readColorMode)

  useEffect(() => {
    document.body.dataset.theme = mode
    try {
      window.localStorage.setItem(colorModeStorageKey, mode)
    } catch {
      // The selected mode still applies for this session.
    }
  }, [mode])

  return [mode, setMode]
}
