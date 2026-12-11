/**
 * Learning Builder — subir una imagen desde el equipo.
 *
 * Donde antes solo cabía pegar una dirección —la portada, un bloque del
 * recurso, un punto de la escena, el texto de un documento o de un guion—
 * ahora se puede elegir un archivo. La imagen va al almacenamiento del
 * workspace (R2), colgada de la carpeta del recurso, y lo que se guarda en el
 * contenido es su dirección: nunca la imagen incrustada.
 *
 * Una foto recién salida de la cámara pesa más de lo que el servidor admite
 * en una petición; antes de subirla se reduce en el navegador a un tamaño de
 * pantalla, que es para lo que se va a usar.
 */
import { createContext, useContext, useRef, useState } from 'react'
import { ImagePlus, Loader2, Sparkles } from 'lucide-react'
import { learningApi, readAsDataUrl } from '../lib/api'

/** El recurso que se está editando; lo pone el builder y lo leen los campos de imagen. */
export const ResourceIdContext = createContext('')

export type ImageStage = 'texto' | 'guion' | 'producido'

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif'
/** Lo que cabe en una petición con holgura, ya contando lo que crece al codificarse. */
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024
const MAX_SIDE = 2400

/** Reduce una foto grande; lo que no es foto (SVG, GIF animado) pasa tal cual. */
async function fit(file: File): Promise<File> {
  if (file.size <= MAX_UPLOAD_BYTES || !/^image\/(png|jpeg|webp|avif)$/.test(file.type)) return file
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const quality of [0.88, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
    if (blob && blob.size <= MAX_UPLOAD_BYTES) return new File([blob], file.name.replace(/\.[a-z0-9]+$/i, '') + '.webp', { type: 'image/webp' })
  }
  return file
}

/** Sube una imagen al almacenamiento del workspace y devuelve su dirección. */
export async function uploadImage(resourceId: string, file: File, stage: ImageStage = 'producido'): Promise<string> {
  if (!resourceId) throw new Error('No se sabe a qué recurso pertenece la imagen')
  if (!ACCEPT.split(',').includes(file.type)) throw new Error('Ese archivo no es una imagen que se pueda usar (PNG, JPG, WebP, GIF, SVG o AVIF).')
  const ready = await fit(file)
  if (ready.size > MAX_UPLOAD_BYTES) {
    throw new Error(`La imagen pesa ${(ready.size / 1024 / 1024).toFixed(1)} MB y no se pudo reducir; el máximo es ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`)
  }
  const payload = await learningApi.media.image(resourceId, await readAsDataUrl(ready), ready.name, stage)
  return payload.url
}

/**
 * El texto alternativo que el guion dejó escrito en la indicación de la imagen
 * («Texto alternativo: «…»»); si no lo trae, la propia indicación.
 */
export function altFromBrief(brief: string): string {
  const match = /Texto alternativo:\s*«([^»]+)»/i.exec(brief)
  return (match ? match[1] : brief).trim().slice(0, 280)
}

/** Crea con IA la imagen que describe la indicación del hueco. */
export function ImageGenerateButton({ brief, onCreated, label = 'Crear con IA', className = '' }: {
  brief: string
  onCreated: (url: string) => void
  label?: string
  className?: string
}) {
  const resourceId = useContext(ResourceIdContext)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!resourceId) return null
  const run = async () => {
    setBusy(true); setError('')
    try { onCreated((await learningApi.media.generate(resourceId, brief)).url) }
    catch (e: any) { setError(e?.message || 'No se pudo crear la imagen') }
    finally { setBusy(false) }
  }
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => void run()}
        disabled={busy || brief.trim().length < 8}
        title={brief.trim().length < 8 ? 'Describe primero qué debe mostrar la imagen' : 'Crear la imagen a partir de su indicación. Tarda cerca de un minuto.'}
        className="inline-flex h-full items-center gap-1.5 rounded-lg border border-violet-300 bg-white px-2.5 py-2 text-lb-xs font-bold text-violet-800 hover:bg-violet-50 disabled:opacity-60"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
        {busy ? 'Creando…' : label}
      </button>
      {error && <span role="alert" className="absolute right-0 top-full z-10 mt-1 w-64 rounded-lg bg-rose-600 px-2.5 py-1.5 text-lb-xs font-semibold text-white shadow-lg">{error}</span>}
    </span>
  )
}

/** El botón que acompaña a un campo de dirección de imagen. */
export function ImageUploadButton({ onUploaded, stage = 'producido', label = 'Subir', className = '' }: {
  onUploaded: (url: string) => void
  stage?: ImageStage
  label?: string
  className?: string
}) {
  const resourceId = useContext(ResourceIdContext)
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!resourceId) return null

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true); setError('')
    try { onUploaded(await uploadImage(resourceId, file, stage)) }
    catch (e: any) { setError(e?.message || 'No se pudo subir la imagen') }
    finally { setBusy(false); if (input.current) input.current.value = '' }
  }

  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => void pick(event.target.files?.[0])} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        title="Subir una imagen desde tu equipo"
        className="inline-flex h-full items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-lb-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
        {busy ? 'Subiendo…' : label}
      </button>
      {error && (
        <span role="alert" className="absolute right-0 top-full z-10 mt-1 w-64 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-lb-2xs font-semibold text-rose-700 shadow">
          {error}
        </span>
      )}
    </span>
  )
}
