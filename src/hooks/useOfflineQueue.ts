import { useCallback, useEffect, useRef, useState } from 'react'
import type { CourseRecord } from '../lib/supabaseClient'
import type { CourseStatus } from '../types'

export type QueuedCourseAction = 'accept' | 'start' | 'finish'
export type OfflineCourseAction = {
  id: string
  courseId: string
  driverId: string
  action: QueuedCourseAction
  createdAt: number
}

const queueStoragePrefix = 'code-telimani-offline-course-actions'

function isQueuedAction(value: unknown): value is OfflineCourseAction {
  if (typeof value !== 'object' || value === null) return false
  return 'id' in value && typeof value.id === 'string' &&
    'courseId' in value && typeof value.courseId === 'string' &&
    'driverId' in value && typeof value.driverId === 'string' &&
    'createdAt' in value && typeof value.createdAt === 'number' &&
    'action' in value && (value.action === 'accept' || value.action === 'start' || value.action === 'finish')
}

export function isNetworkFailure(error: unknown): boolean {
  if (!navigator.onLine) return true
  if (error instanceof TypeError) return true
  const message = error instanceof Error ? error.message : String(error)
  return /network|fetch|offline|connection|timed?\s*out|failed to fetch|réseau|connexion|délai.*expir/i.test(message)
}

export function useOfflineQueue(
  driverId: string | null,
  executeAction: (item: OfflineCourseAction) => Promise<CourseRecord>,
  onApplied: (course: CourseRecord) => void,
) {
  const storageKey = driverId ? `${queueStoragePrefix}:${driverId}` : null
  const [queue, setQueue] = useState<OfflineCourseAction[]>([])
  const [syncError, setSyncError] = useState<string | null>(null)
  const [retryVersion, setRetryVersion] = useState(0)
  const processing = useRef(false)
  const queueRef = useRef(queue)
  queueRef.current = queue

  const saveQueue = useCallback((nextQueue: OfflineCourseAction[]) => {
    queueRef.current = nextQueue
    setQueue(nextQueue)
    if (!storageKey) return
    try {
      if (nextQueue.length) window.localStorage.setItem(storageKey, JSON.stringify(nextQueue))
      else window.localStorage.removeItem(storageKey)
    } catch (error) {
      setSyncError(error instanceof Error
        ? `La file hors ligne ne peut pas être mémorisée : ${error.message}`
        : 'La file hors ligne ne peut pas être mémorisée sur cet appareil.')
    }
  }, [storageKey])

  useEffect(() => {
    if (!storageKey) {
      saveQueue([])
      return
    }
    try {
      const raw = window.localStorage.getItem(storageKey)
      const parsed: unknown = raw ? JSON.parse(raw) : []
      saveQueue(Array.isArray(parsed) ? parsed.filter(isQueuedAction) : [])
    } catch (error) {
      setSyncError(error instanceof Error
        ? `La file hors ligne enregistrée est illisible : ${error.message}`
        : 'La file hors ligne enregistrée est illisible.')
      saveQueue([])
    }
  }, [saveQueue, storageKey])

  const enqueue = useCallback((courseId: string, action: QueuedCourseAction) => {
    if (!driverId) throw new Error('Profil conducteur introuvable pour la file hors ligne.')
    const item: OfflineCourseAction = {
      id: `${courseId}:${action}:${Date.now()}:${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`,
      courseId,
      driverId,
      action,
      createdAt: Date.now(),
    }
    saveQueue([...queueRef.current, item])
    setSyncError(null)
    return item
  }, [driverId, saveQueue])

  useEffect(() => {
    if (!driverId || !navigator.onLine || queue.length === 0 || processing.current) return
    let active = true
    processing.current = true

    const replay = async () => {
      try {
        while (active && queueRef.current.length > 0) {
          const item = queueRef.current[0]
          try {
            const course = await executeAction(item)
            if (!active) return
            onApplied(course)
            saveQueue(queueRef.current.filter((entry) => entry.id !== item.id))
            setSyncError(null)
          } catch (error) {
            if (!active) return
            if (isNetworkFailure(error)) {
              setSyncError(error instanceof Error ? error.message : 'La synchronisation attend le retour du réseau.')
              return
            }
            saveQueue(queueRef.current.filter((entry) => entry.id !== item.id))
            setSyncError(error instanceof Error
              ? `Action hors ligne non appliquée : ${error.message}`
              : 'Action hors ligne non appliquée ; vérifiez le statut de la course.')
          }
        }
      } finally {
        processing.current = false
      }
    }

    void replay()
    return () => {
      active = false
      processing.current = false
    }
  }, [driverId, executeAction, onApplied, queue.length, retryVersion, saveQueue])

  useEffect(() => {
    const replayWhenOnline = () => {
      if (navigator.onLine) setRetryVersion((version) => version + 1)
    }
    window.addEventListener('online', replayWhenOnline)
    const retryInterval = window.setInterval(replayWhenOnline, 15_000)
    return () => {
      window.removeEventListener('online', replayWhenOnline)
      window.clearInterval(retryInterval)
    }
  }, [])

  function getQueuedAction(courseId: string): QueuedCourseAction | null {
    return queue.find((item) => item.courseId === courseId)?.action ?? null
  }

  return {
    enqueue,
    getQueuedAction,
    pendingCount: queue.length,
    queue,
    syncError,
  }
}

export function getTransitionForQueuedAction(action: QueuedCourseAction): {
  currentStatus: CourseStatus
  nextStatus: CourseStatus
} {
  if (action === 'accept') return { currentStatus: 'en_attente', nextStatus: 'acceptee' }
  if (action === 'start') return { currentStatus: 'acceptee', nextStatus: 'en_cours' }
  return { currentStatus: 'en_cours', nextStatus: 'terminee' }
}
