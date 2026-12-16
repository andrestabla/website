/**
 * Learning Builder — de qué va vestida la portada: formas de la marca o imagen.
 *
 * Es una decisión de quien produce, y se toma a la vista: las formas se
 * dibujan con los colores del workspace y la imagen sale del banco de Magnific
 * o del equipo. Cambiar a las formas no borra la imagen: queda guardada por si
 * se quiere volver a ella.
 */
import { useRef } from 'react'
import { Check, ImagePlus, Images, Shapes } from 'lucide-react'
import type { LbCover } from '../lib/blocks'
import { coverMedia } from '../lib/common'
import type { LbDirectives } from '../lib/directives'

export type CoverArtActions = {
  /** Puede poner imágenes: hay un recurso donde guardarlas. */
  enabled: boolean
  shapes: () => void
  /** Vuelve a la imagen que ya estaba guardada. */
  image: () => void
  bank: () => void
  upload: (file: File) => void
}

export function CoverArt({ cover, graphic, actions }: { cover: LbCover; graphic: LbDirectives['graphic']; actions: CoverArtActions }) {
  const input = useRef<HTMLInputElement>(null)
  const shown = coverMedia(cover)
  const kept = cover.media?.url
  const card = (on: boolean) => `relative overflow-hidden rounded-xl border-2 text-left ${on ? 'border-lb-accent-600' : 'border-slate-200 hover:border-slate-300'}`
  const tick = <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-lb-accent-600 text-white"><Check size={14} strokeWidth={3} /></span>
  const small = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-lb-xs font-bold text-slate-700 hover:bg-slate-50'

  return (
    <div className="text-lb-sm">
      <span className="mb-1.5 block font-semibold text-slate-600">Fondo de la portada</span>
      <div role="radiogroup" aria-label="Fondo de la portada" className="grid grid-cols-2 gap-2.5">
        <button type="button" role="radio" aria-checked={!shown} onClick={actions.shapes} className={card(!shown)}>
          <span className="relative block aspect-[16/9] overflow-hidden" style={{ background: graphic.accent }}>
            <i className="absolute -right-3 -top-5 h-20 w-20 rounded-full border-2 border-white/60" />
            <i className="absolute left-1/4 top-1/4 h-9 w-9 rounded-full bg-white/30" />
            <i className="absolute -bottom-4 right-6 h-14 w-14 rounded-full" style={{ background: graphic.highlight || '#fff' }} />
          </span>
          <span className="block px-3 py-2"><b className="block text-slate-900">Formas de la marca</b><span className="text-lb-xs text-slate-600">Con los colores del workspace</span></span>
          {!shown && tick}
        </button>
        <button type="button" role="radio" aria-checked={!!shown} disabled={!kept && !actions.enabled} onClick={kept ? actions.image : actions.bank} className={`${card(!!shown)} disabled:opacity-50`}>
          <span className="grid aspect-[16/9] place-items-center overflow-hidden bg-slate-100 text-slate-500">
            {kept ? <img src={kept} alt="" className="h-full w-full object-cover" /> : <Images size={26} />}
          </span>
          <span className="block px-3 py-2"><b className="block text-slate-900">Imagen</b><span className="text-lb-xs text-slate-600">{kept ? (shown ? 'La que se ve ahora' : 'Volver a la que tenía') : 'Del banco de Magnific'}</span></span>
          {shown && tick}
        </button>
      </div>
      {actions.enabled && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" onClick={actions.bank} className={small}><Images size={14} /> {kept ? 'Elegir otra del banco' : 'Elegir en el banco'}</button>
          <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) actions.upload(file) }} />
          <button type="button" onClick={() => input.current?.click()} className={small}><ImagePlus size={14} /> Subir una</button>
        </div>
      )}
    </div>
  )
}

/** Mientras nadie ha decidido, la portada lleva las formas y aquí se pregunta. */
export function CoverDecision({ actions }: { actions: CoverArtActions }) {
  return (
    <div className="mt-4 rounded-lg border border-lb-accent-200 bg-white p-2.5">
      <div className="text-lb-xs font-bold text-slate-900">¿Cómo va la portada?</div>
      <p className="mt-0.5 text-lb-2xs leading-snug text-slate-600">Ahora lleva las formas de la marca. Déjalas o cámbialas por una imagen.</p>
      <div className="mt-2 grid gap-1.5">
        <button type="button" onClick={actions.shapes} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-lb-xs font-bold text-slate-700 hover:bg-slate-50"><Shapes size={13} /> Dejar las formas</button>
        <button type="button" onClick={actions.bank} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-violet-700 px-2.5 py-2 text-lb-xs font-bold text-white hover:bg-violet-800"><Images size={13} /> Imagen del banco</button>
      </div>
    </div>
  )
}
