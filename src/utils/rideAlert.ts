let audioContext: AudioContext | null = null
let alertBuffer: AudioBuffer | null = null
let preloadPromise: Promise<void> | null = null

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

async function preloadAlert(context: AudioContext): Promise<void> {
  try {
    const response = await fetch('/sounds/alert.mp3')
    if (!response.ok) return
    alertBuffer = await context.decodeAudioData(await response.arrayBuffer())
  } catch {
    alertBuffer = null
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
    if (!preloadPromise) preloadPromise = preloadAlert(context)
  } catch {
    return false
  }

  return isAudioUnlocked()
}

function playTone(context: AudioContext, frequency: number, startAt: number, duration: number): void {
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = 'sine'
  oscillator.frequency.setValueAtTime(frequency, startAt)
  gain.gain.setValueAtTime(0.0001, startAt)
  gain.gain.linearRampToValueAtTime(0.18, startAt + 0.015)
  gain.gain.setValueAtTime(0.18, startAt + duration - 0.03)
  gain.gain.linearRampToValueAtTime(0.0001, startAt + duration)
  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.start(startAt)
  oscillator.stop(startAt + duration)
}

function playDoubleTone(context: AudioContext): void {
  const startAt = context.currentTime + 0.02
  playTone(context, 880, startAt, 0.2)
  playTone(context, 660, startAt + 0.3, 0.25)
}

export async function playRideAlertTest(): Promise<void> {
  const context = getAudioContext()
  if (!context) return

  try {
    if (context.state !== 'running') await context.resume()
    if (context.state === 'running') playTone(context, 880, context.currentTime + 0.02, 0.16)
  } catch {
    return
  }
}

export async function playNewRideAlert(): Promise<void> {
  if (typeof navigator !== 'undefined') {
    try {
      navigator.vibrate?.([300, 150, 300, 150, 400])
    } catch {
      // Vibration is optional and must not prevent the sound alert.
    }
  }

  const context = getAudioContext()
  if (!context) return

  try {
    if (context.state !== 'running') await context.resume()
    if (!preloadPromise) preloadPromise = preloadAlert(context)

    if (context.state === 'running' && alertBuffer) {
      try {
        const source = context.createBufferSource()
        source.buffer = alertBuffer
        source.connect(context.destination)
        source.start()
        return
      } catch {
        alertBuffer = null
      }
    }

    playDoubleTone(context)
  } catch {
    try {
      playDoubleTone(context)
    } catch {
      return
    }
  }
}
