let audioContext: AudioContext | null = null
let alertSources: OscillatorNode[] = []
let alertTimer: number | null = null
let alertGeneration = 0

function getAudioContext(): AudioContext | null {
  if (audioContext) return audioContext
  if (typeof window === 'undefined' || typeof window.AudioContext !== 'function') return null

  try {
    audioContext = new window.AudioContext()
    return audioContext
  } catch {
    return null
  }
}

export function isAudioUnlocked(): boolean {
  return audioContext?.state === 'running'
}

export async function unlockRideAudio(): Promise<boolean> {
  const context = getAudioContext()
  if (!context) return false

  try {
    await context.resume()
  } catch {
    return false
  }

  return isAudioUnlocked()
}

export function stopRideAlert(): void {
  alertGeneration += 1
  if (alertTimer !== null) {
    window.clearTimeout(alertTimer)
    alertTimer = null
  }
  for (const source of alertSources) {
    try {
      source.stop()
      source.disconnect()
    } catch {
      // A source may already have stopped naturally.
    }
  }
  alertSources = []
  if (typeof navigator !== 'undefined') {
    try {
      navigator.vibrate?.(0)
    } catch {
      // Vibration is optional.
    }
  }
}

function scheduleRing(context: AudioContext): void {
  const generation = alertGeneration
  const startAt = context.currentTime
  const durations = { tone: 0.6, finalTone: 0.75, interval: 0.75 }

  for (let pulse = 0; pulse < 8; pulse += 1) {
    const pulseStart = startAt + pulse * durations.interval
    const pulseEnd = pulseStart + (pulse === 7 ? durations.finalTone : durations.tone)
    for (const [frequency, type, volume] of [
      [pulse % 2 === 0 ? 440 : 480, 'sawtooth', 0.34],
      [pulse % 2 === 0 ? 660 : 620, 'triangle', 0.28],
    ] as const) {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = type
      oscillator.frequency.setValueAtTime(frequency, pulseStart)
      gain.gain.setValueAtTime(0.0001, pulseStart)
      gain.gain.linearRampToValueAtTime(volume, pulseStart + 0.025)
      gain.gain.setValueAtTime(volume, pulseEnd - 0.035)
      gain.gain.linearRampToValueAtTime(0.0001, pulseEnd)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(pulseStart)
      oscillator.stop(pulseEnd)
      oscillator.onended = () => {
        oscillator.disconnect()
        gain.disconnect()
        if (generation === alertGeneration) {
          alertSources = alertSources.filter((activeSource) => activeSource !== oscillator)
        }
      }
      alertSources.push(oscillator)
    }
  }

  alertTimer = window.setTimeout(stopRideAlert, 6_000)
}

export async function playRideAlertTest(): Promise<void> {
  stopRideAlert()
  const generation = alertGeneration
  const context = getAudioContext()
  if (!context) return

  try {
    if (context.state !== 'running') await context.resume()
    if (generation === alertGeneration && context.state === 'running') scheduleRing(context)
  } catch {
    return
  }
}

export async function playNewRideAlert(): Promise<void> {
  stopRideAlert()
  const generation = alertGeneration
  if (typeof navigator !== 'undefined') {
    try {
      navigator.vibrate?.([500, 200, 500, 200, 500, 200, 500, 200, 500])
    } catch {
      // Vibration is optional and must not prevent the sound alert.
    }
  }

  const context = getAudioContext()
  if (!context) return

  try {
    if (context.state !== 'running') await context.resume()
    if (generation === alertGeneration && context.state === 'running') scheduleRing(context)
  } catch {
    return
  }
}
