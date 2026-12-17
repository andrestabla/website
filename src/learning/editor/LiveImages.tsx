/**
 * Learning Builder — las imágenes se ponen sobre el recurso.
 *
 * Se suelta un archivo encima de una imagen y la cambia; se suelta entre dos
 * componentes y nace ahí; se pega lo que hay en el portapapeles; o se elige
 * desde la barra del componente. Este archivo recibe ese gesto, sube o crea la
 * imagen y la pone, esté donde esté el contenido en ese momento: mientras
 * tanto se puede seguir editando.
 *
 * Al terminar pregunta, ahí mismo, qué muestra la imagen. El texto alternativo
 * es obligatorio en casi todos los workspaces y, si se deja para después,
 * aparece como un error al publicar.
 */
import { useContext, useRef, useState } from 'react'
import { AlertTriangle, Check, Loader2, X } from 'lucide-react'
import { altFromBrief } from '../lib/issue-fix'
import type { LbMedia } from '../lib/blocks'
import { ImageChooser } from './ImageChooser'
import { ResourceIdContext, createImage, uploadImage, type ImageChoice } from './ImageUpload'
import { fieldCls } from './ui'

export type ImageMessage =
  | { type: 'image'; op: 'upload'; anchor: string; file: File; at: 'replace' | 'before' | 'after' }
  | { type: 'image'; op: 'choose'; anchor: string }
  /** Solo en la portada: volver a las formas de la marca. */
  | { type: 'image'; op: 'shapes'; anchor: string }

type Job = { key: number; status: 'busy' | 'done' | 'error' | 'note'; label: string; anchor?: string; url?: string; alt?: string }

export function useLiveImages({ look, put, insert }: {
  /** La imagen que hay en una parte y lo que se sabe de la que debería haber. */
  look: (anchor: string) => { media?: LbMedia; brief: string; source?: 'stock' } | null
  /** Pone la imagen en el contenido del momento; false si la parte ya no existe. */
  put: (anchor: string, media: LbMedia) => boolean
  /** Crea un componente de imagen junto a otro y devuelve su ancla. */
  insert?: (anchor: string, before: boolean, media: LbMedia) => string | null
}) {
  const resourceId = useContext(ResourceIdContext)
  const [jobs, setJobs] = useState<Job[]>([])
  const [choosing, setChoosing] = useState<{ anchor: string; brief: string; source?: 'stock' } | null>(null)
  const count = useRef(0)
  const patch = (key: number, next: Partial<Job>) => setJobs((rows) => rows.map((row) => (row.key === key ? { ...row, ...next } : row)))
  const close = (key: number) => setJobs((rows) => rows.filter((row) => row.key !== key))

  const run = async (label: string, work: () => Promise<{ anchor: string; media: LbMedia }>) => {
    const key = (count.current += 1)
    // De las ya puestas solo se sigue preguntando por la última.
    setJobs((rows) => [...rows.filter((row) => row.status === 'busy'), { key, status: 'busy', label }])
    try {
      const { anchor, media } = await work()
      patch(key, { status: 'done', anchor, url: media.url, alt: media.alt || '' })
    } catch (e: any) {
      patch(key, { status: 'error', label: e?.message || 'No se pudo poner la imagen' })
    }
  }
  /** Un aviso breve en el mismo sitio. */
  const say = (label: string, status: 'note' | 'error' = 'note') => {
    const key = (count.current += 1)
    setJobs((rows) => [...rows.filter((row) => row.status === 'busy'), { key, status, label }])
    if (status === 'note') window.setTimeout(() => close(key), 3500)
  }
  const gone = () => new Error('Esa parte ya no está en el recurso: la imagen no se puso.')

  const onImage = (message: ImageMessage) => {
    if (!resourceId || message.op === 'shapes') return
    if (message.op === 'choose') {
      const at = look(message.anchor)
      if (at) setChoosing({ anchor: message.anchor, brief: at.brief, source: at.source })
      return
    }
    void run('Subiendo la imagen…', async () => {
      const url = await uploadImage(resourceId, message.file)
      if (message.at === 'replace') {
        const was = look(message.anchor)
        const media = { url, alt: was?.media?.alt || '' }
        if (!was || !put(message.anchor, media)) throw gone()
        return { anchor: message.anchor, media }
      }
      const media = { url, alt: '' }
      const anchor = insert?.(message.anchor, message.at === 'before', media)
      if (!anchor) throw gone()
      return { anchor, media }
    })
  }
  const decide = (choice: ImageChoice | undefined) => {
    const target = choosing
    setChoosing(null)
    if (!target || !choice) return
    void run(choice.source === 'draw' ? 'Dibujando la imagen. Puedes seguir editando…' : 'Trayendo la imagen del banco…', async () => {
      const made = await createImage(resourceId, target.brief, choice)
      const media = { url: made.url, alt: made.alt || altFromBrief(target.brief) }
      if (!put(target.anchor, media)) throw gone()
      return { anchor: target.anchor, media }
    })
  }

  const dock = (
    <>
      {jobs.length > 0 && (
        <div className="pointer-events-auto absolute bottom-4 left-4 z-20 flex w-[340px] max-w-[calc(100%-2rem)] flex-col gap-2">
          {jobs.map((job) => (
            <div key={job.key} role={job.status === 'error' ? 'alert' : 'status'} className={`rounded-xl border bg-white p-3 shadow-xl ${job.status === 'error' ? 'border-rose-300' : 'border-slate-200'}`}>
              {job.status === 'done' ? (
                <Described job={job} onSave={(alt) => { if (job.anchor && look(job.anchor)?.media?.url === job.url) put(job.anchor, { url: job.url!, ...(alt ? { alt } : {}) }) }} onClose={() => close(job.key)} />
              ) : (
                <div className="flex items-start gap-2 text-lb-sm font-semibold text-slate-800">
                  {job.status === 'busy' ? <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin" /> : job.status === 'note' ? <Check size={16} className="mt-0.5 shrink-0 text-emerald-700" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-600" />}
                  <span className="flex-1">{job.label}</span>
                  {job.status === 'error' && <button type="button" onClick={() => close(job.key)} aria-label="Cerrar" className="text-slate-500 hover:text-slate-800"><X size={15} /></button>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {choosing && (
        <ImageChooser resourceId={resourceId} items={[{ key: 'una', brief: choosing.brief, source: choosing.source }]} onClose={() => setChoosing(null)} onDecide={(choices) => decide(choices.una)} />
      )}
    </>
  )
  return { onImage, say, dock, enabled: !!resourceId }
}

function Described({ job, onSave, onClose }: { job: Job; onSave: (alt: string) => void; onClose: () => void }) {
  const [alt, setAlt] = useState(job.alt || '')
  const saved = useRef(job.alt || '')
  const save = () => {
    const next = alt.trim()
    if (next === saved.current) return
    saved.current = next
    onSave(next)
  }
  return (
    <form onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); save(); onClose() }}>
      <div className="flex items-start gap-2.5">
        <img src={job.url} alt="" className="h-12 w-16 shrink-0 rounded-md border border-slate-200 object-cover" />
        <label className="min-w-0 flex-1 text-lb-sm">
          <span className="block font-bold text-slate-900">Imagen puesta</span>
          <span className="block text-lb-xs leading-snug text-slate-600">Di qué muestra, para quien no puede verla.</span>
        </label>
        <button type="button" onClick={() => { save(); onClose() }} aria-label="Cerrar" className="text-slate-500 hover:text-slate-800"><X size={15} /></button>
      </div>
      <div className="mt-2 flex gap-1.5">
        <input value={alt} onChange={(event) => setAlt(event.target.value)} onBlur={save} maxLength={300} aria-label="Texto alternativo de la imagen" placeholder="Ej.: dos docentes revisan una rúbrica" className={`${fieldCls} text-lb-sm`} />
        <button type="submit" aria-label="Guardar la descripción" className="grid w-10 shrink-0 place-items-center rounded-lg bg-lb-accent-600 text-white hover:bg-lb-accent-700"><Check size={16} /></button>
      </div>
    </form>
  )
}
