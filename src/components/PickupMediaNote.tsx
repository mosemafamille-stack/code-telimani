import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Camera, Mic, Square, Trash2 } from 'lucide-react'
import {
  getCoursePickupMedia,
  getCoursePickupMediaLocalStorageKey,
  removeCoursePickupMedia,
  uploadCoursePickupMedia,
  type CoursePickupMedia,
} from '../lib/supabaseClient'

type LocalPickupNote = {
  dataUrl: string
  label: string
  type: string
}

type PickupMediaNoteProps = {
  courseId: string
  profileId: string
  role: 'client' | 'driver'
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('Le repère n’a pas pu être lu sur cet appareil.'))
    reader.onerror = () => reject(new Error('La lecture du repère a échoué.'))
    reader.readAsDataURL(file)
  })
}

async function compressPhoto(file: File): Promise<File> {
  const image = new Image()
  const imageUrl = URL.createObjectURL(file)
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('La photo sélectionnée ne peut pas être ouverte.'))
      image.src = imageUrl
    })
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('La compression photo n’est pas disponible sur cet appareil.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    for (const quality of [0.82, 0.68, 0.52, 0.38, 0.25]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (blob && blob.size <= 200 * 1024) {
        return new File([blob], `repere-${Date.now()}.jpg`, { type: 'image/jpeg' })
      }
    }
    throw new Error('La photo reste trop volumineuse après compression (limite 200 Ko).')
  } finally {
    URL.revokeObjectURL(imageUrl)
  }
}

export function PickupMediaNote({ courseId, profileId, role }: PickupMediaNoteProps) {
  const [recording, setRecording] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [localNotes, setLocalNotes] = useState<LocalPickupNote[]>([])
  const [sharedMedia, setSharedMedia] = useState<CoursePickupMedia[]>([])
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])

  useEffect(() => {
    let active = true
    const refresh = () => {
      try {
        const saved: unknown = JSON.parse(window.localStorage.getItem(getCoursePickupMediaLocalStorageKey(courseId)) ?? '[]')
        if (active && Array.isArray(saved)) {
          setLocalNotes(saved.filter((item): item is LocalPickupNote =>
            typeof item === 'object' &&
            item !== null &&
            'dataUrl' in item && typeof item.dataUrl === 'string' &&
            'label' in item && typeof item.label === 'string' &&
            'type' in item && typeof item.type === 'string',
          ))
        }
      } catch {
        if (active) setError('Les notes enregistrées localement sont illisibles.')
      }
      void getCoursePickupMedia(courseId).then((media) => {
        if (active) setSharedMedia(media)
      }).catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Le chargement des repères partagés a échoué.')
      })
    }
    refresh()
    const intervalId = window.setInterval(refresh, 15_000)
    return () => {
      active = false
      window.clearInterval(intervalId)
      recorder.current?.stop()
      stream.current?.getTracks().forEach((track) => track.stop())
    }
  }, [courseId])

  async function saveNote(file: File, label: string): Promise<void> {
    setError(null)
    try {
      const uploaded = await uploadCoursePickupMedia(courseId, profileId, file)
      setSharedMedia((current) => [uploaded, ...current])
      setStatus('Repère partagé avec le conducteur via Supabase Storage.')
    } catch (uploadError) {
      const dataUrl = await fileToDataUrl(file)
      const note: LocalPickupNote = { dataUrl, label, type: file.type }
      const updatedNotes = [note, ...localNotes].slice(0, 3)
      try {
        window.localStorage.setItem(getCoursePickupMediaLocalStorageKey(courseId), JSON.stringify(updatedNotes))
        setLocalNotes(updatedNotes)
        const reason = uploadError instanceof Error ? uploadError.message : 'Supabase Storage indisponible.'
        setStatus(`${reason} Repère conservé sur cet appareil uniquement ; il n’est pas visible sur le téléphone du conducteur.`)
      } catch (storageError) {
        setError(storageError instanceof Error
          ? `Le partage a échoué et le stockage local est plein : ${storageError.message}`
          : 'Le partage a échoué et le stockage local est indisponible.')
      }
    }
  }

  async function startVoiceNote(): Promise<void> {
    if (recording) {
      recorder.current?.stop()
      return
    }
    setError(null)
    setStatus(null)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('L’enregistrement audio n’est pas pris en charge sur cet appareil.')
      return
    }
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.current = mediaStream
      chunks.current = []
      const mediaRecorder = new MediaRecorder(mediaStream, { audioBitsPerSecond: 24000 })
      recorder.current = mediaRecorder
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data)
      }
      mediaRecorder.onerror = () => setError('L’enregistrement de la note vocale a échoué.')
      mediaRecorder.onstop = () => {
        const audio = new Blob(chunks.current, { type: mediaRecorder.mimeType || 'audio/webm' })
        mediaStream.getTracks().forEach((track) => track.stop())
        stream.current = null
        setRecording(false)
        if (audio.size > 500 * 1024) {
          setError('La note vocale dépasse 500 Ko ; réessayez un enregistrement plus court.')
          return
        }
        void saveNote(new File([audio], `repere-vocal-${Date.now()}.webm`, { type: audio.type }), 'Repère vocal')
      }
      mediaRecorder.start()
      setRecording(true)
      window.setTimeout(() => {
        if (mediaRecorder.state === 'recording') mediaRecorder.stop()
      }, 5_000)
    } catch (reason) {
      setError(reason instanceof Error
        ? `Accès au microphone refusé ou indisponible : ${reason.message}`
        : 'Accès au microphone refusé ou indisponible.')
      stream.current?.getTracks().forEach((track) => track.stop())
      stream.current = null
      setRecording(false)
    }
  }

  async function handlePhoto(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const photo = event.target.files?.[0]
    event.target.value = ''
    if (!photo) return
    setStatus(null)
    setError(null)
    try {
      const compressed = await compressPhoto(photo)
      await saveNote(compressed, 'Photo du repère')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La photo n’a pas pu être traitée.')
    }
  }

  function handleDeleteNotes(): void {
    void removeCoursePickupMedia(courseId)
    setLocalNotes([])
    setSharedMedia([])
    setStatus(null)
    setError(null)
  }

  const visibleNotes = role === 'driver' ? localNotes : []

  return (
    <section aria-label="Repère du point de prise en charge" className="mt-4 rounded-2xl border border-[#e8ebe5] bg-white p-4">
      {role === 'client' ? (
        <>
          <h3 className="text-sm font-semibold text-[#34433a]">Aider le conducteur à vous repérer</h3>
          <p className="mt-1 text-xs text-[#77827a]">Note vocale de 5 secondes maximum ou photo compressée (≤ 200 Ko).</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#24845c] px-3 text-xs font-semibold text-white" onClick={() => void startVoiceNote()} type="button">
              {recording ? <Square aria-hidden="true" className="size-4" /> : <Mic aria-hidden="true" className="size-4" />}
              {recording ? 'Arrêter' : 'Note vocale · 5 s'}
            </button>
            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#d7e5d9] px-3 text-xs font-semibold text-[#236844]">
              <Camera aria-hidden="true" className="size-4" />
              Ajouter une photo
              <input accept="image/*" capture="environment" className="sr-only" onChange={(event) => void handlePhoto(event)} type="file" />
            </label>
          </div>
          {localNotes.length > 0 || sharedMedia.length > 0 ? (
            <button
              className="mt-3 flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#f0d4cf] px-3 text-xs font-semibold text-[#a94338]"
              onClick={handleDeleteNotes}
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Supprimer le repère
            </button>
          ) : null}
          {status ? <p aria-live="polite" className="mt-2 text-xs text-[#526057]">{status}</p> : null}
          {error ? <p aria-live="polite" className="mt-2 text-xs text-[#a94338]">{error}</p> : null}
        </>
      ) : (
        <>
          <h3 className="text-sm font-semibold text-[#34433a]">Repère envoyé par le client</h3>
          {sharedMedia.map((media) => (
            <a className="mt-2 block text-sm font-semibold text-[#24845c] underline" href={media.signedUrl} key={media.path} rel="noreferrer" target="_blank">
              Ouvrir le repère partagé
            </a>
          ))}
          {visibleNotes.map((note, index) => (
            <div className="mt-2" key={`${note.label}-${index}`}>
              {note.type.startsWith('audio/') ? <audio controls src={note.dataUrl} /> : <img alt={note.label} className="max-h-48 rounded-xl object-contain" src={note.dataUrl} />}
              <p className="text-xs text-[#77827a]">{note.label} · stocké sur cet appareil</p>
            </div>
          ))}
          {sharedMedia.length === 0 && visibleNotes.length === 0 ? <p className="mt-1 text-xs text-[#77827a]">Aucun repère partagé pour le moment.</p> : null}
          {error ? <p aria-live="polite" className="mt-2 text-xs text-[#a94338]">{error}</p> : null}
        </>
      )}
    </section>
  )
}
