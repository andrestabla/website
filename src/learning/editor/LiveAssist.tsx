/**
 * Learning Builder — ajustar con IA solo lo que se tocó.
 *
 * Desde la barra de un componente se pide el cambio, y vuelve como propuesta:
 * cada texto con lo que entra y lo que sale. Nada cambia hasta aceptarlo, se
 * puede dejar fuera cualquier texto y todo cuenta como un solo paso para
 * «Deshacer». Mientras se espera, el recurso se sigue editando.
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Loader2, Sparkles, X } from 'lucide-react'
import { learningApi } from '../lib/api'
import { partTexts, putTexts, wordDiff } from '../lib/find'
import { ResourceIdContext } from './ImageUpload'
import { textareaCls } from './ui'

/** Si quien edita puede usar el asistente en este recurso. */
export const AssistContext = createContext(false)

const QUICK = [
  ['Más claro', 'Dilo más claro y directo, con frases más cortas, sin perder ninguna idea.'],
  ['Más breve', 'Déjalo en la mitad de extensión, o menos, conservando lo esencial.'],
  ['Más desarrollado', 'Desarróllalo un poco más: explica la idea con mayor detalle, sin inventar datos.'],
  ['Corregir redacción', 'Corrige solo ortografía, puntuación y redacción. No cambies el sentido ni el tono.'],
  ['Más cercano', 'Háblale de tú a quien estudia, con un tono cercano y respetuoso.'],
] as const

type Change = { path: string; label: string; from: string; to: string; on: boolean }
type Phase = { at: 'ask' } | { at: 'wait'; queued: boolean } | { at: 'review'; changes: Change[]; summary: string } | { at: 'error'; text: string }

export function useAssist<T extends object>({ latest, onChange, onGo }: {
  /** El contenido del momento: la respuesta puede tardar y entre tanto se sigue editando. */
  latest: { current: T }
  onChange: (next: T) => void
  onGo: (anchor: string) => void
}) {
  const [target, setTarget] = useState<{ anchor: string; n: number } | null>(null)
  const count = useRef(0)
  const open = (anchor: string) => setTarget({ anchor, n: (count.current += 1) })
  const close = () => setTarget(null)
  const panel = target && <AssistPanel key={target.n} anchor={target.anchor} latest={latest} onChange={onChange} onGo={onGo} onClose={close} />
  return { open, close, panel }
}

function AssistPanel<T extends object>({ anchor, latest, onChange, onGo, onClose }: {
  anchor: string; latest: { current: T }; onChange: (next: T) => void; onGo: (anchor: string) => void; onClose: () => void
}) {
  const resourceId = useContext(ResourceIdContext)
  const [ask, setAsk] = useState('')
  const [phase, setPhase] = useState<Phase>({ at: 'ask' })
  const alive = useRef(true)
  const turn = useRef(0)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    alive.current = true
    // Al tocar el botón, el texto que se escribía se guarda un instante después.
    const focus = setTimeout(() => input.current?.focus(), 80)
    return () => { alive.current = false; clearTimeout(focus) }
  }, [])
  const part = partTexts(latest.current, anchor)

  const run = async (instruction: string) => {
    const now = partTexts(latest.current, anchor)
    if (!now.texts.length) { setPhase({ at: 'error', text: 'Esta parte no tiene textos que ajustar.' }); return }
    const mine = (turn.current += 1)
    const current = () => alive.current && turn.current === mine
    setPhase({ at: 'wait', queued: false })
    try {
      const answer = await learningApi.ai.part(resourceId, instruction, now.texts.map(({ label, text }, n) => ({ n, label, text })), now.around, (status) => { if (current()) setPhase({ at: 'wait', queued: status === 'QUEUED' }) })
      if (!current()) return
      const changes = answer.changes.flatMap(({ n, value }) => {
        const row = now.texts[n]
        return row && value !== row.text ? [{ path: row.path, label: row.label, from: row.text, to: value, on: true }] : []
      })
      setPhase(changes.length ? { at: 'review', changes, summary: answer.summary } : { at: 'error', text: answer.summary || 'La IA no encontró nada que cambiar con esa indicación.' })
    } catch (e: any) {
      if (current()) setPhase({ at: 'error', text: e?.message || 'El asistente no pudo completar el ajuste' })
    }
  }
  const accept = (changes: Change[]) => {
    const result = putTexts(latest.current, changes.filter((row) => row.on))
    if (!result.put) { setPhase({ at: 'error', text: 'Estos textos cambiaron mientras tanto: no se tocó nada. Pide el ajuste de nuevo.' }); return }
    onChange(result.content)
    onGo(anchor)
    const left = changes.filter((row) => row.on).length - result.put
    if (left) setPhase({ at: 'error', text: `${left === 1 ? 'Un texto cambió' : `${left} textos cambiaron`} mientras tanto y se ${left === 1 ? 'quedó' : 'quedaron'} como ${left === 1 ? 'está' : 'están'}. Lo demás ya está puesto.` })
    else onClose()
  }
  const review = phase.at === 'review' ? phase : null
  const chosen = review?.changes.filter((row) => row.on).length || 0

  return (
    <section aria-label="Mejorar con IA" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}
      className="absolute right-3 top-3 z-30 flex max-h-[calc(100%-1.5rem)] w-[400px] max-w-[calc(100%-1.5rem)] flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
      <header className="flex items-center gap-2 px-3.5 pb-1 pt-3">
        <Sparkles size={15} className="text-lb-accent-600" />
        <h3 className="flex-1 text-lb-sm font-black text-slate-900">Mejorar con IA</h3>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X size={15} /></button>
      </header>

      {(phase.at === 'ask' || phase.at === 'error') && (
        <div className="space-y-2.5 overflow-y-auto px-3.5 pb-3.5">
          <p className="text-lb-xs leading-snug text-slate-600">Solo cambia lo que tocaste. Verás la propuesta antes de aceptarla.{part.approved ? ' La locución no se toca: es la del guion aprobado.' : ''}</p>
          {phase.at === 'error' && <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-lb-xs font-semibold text-amber-900"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {phase.text}</p>}
          <div className="flex flex-wrap gap-1.5">
            {QUICK.map(([name, instruction]) => (
              <button key={name} type="button" onClick={() => void run(instruction)} className="rounded-full border border-slate-300 px-3 py-1.5 text-lb-xs font-bold text-slate-700 hover:border-lb-accent-400 hover:text-lb-accent-700">{name}</button>
            ))}
          </div>
          <form onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); if (ask.trim()) void run(ask.trim()) }} className="space-y-2">
            <textarea ref={input} value={ask} onChange={(event) => setAsk(event.target.value)} rows={2} maxLength={2000} aria-label="Qué quieres cambiar" placeholder="O dilo con tus palabras: agrega un ejemplo de una panadería…" className={textareaCls}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (ask.trim()) void run(ask.trim()) } }} />
            <button type="submit" disabled={!ask.trim()} className="w-full rounded-lg bg-lb-accent-600 px-3 py-2 text-lb-sm font-bold text-white hover:bg-lb-accent-700 disabled:opacity-50">Proponer el cambio</button>
          </form>
        </div>
      )}

      {phase.at === 'wait' && (
        <div className="space-y-3 px-3.5 pb-3.5">
          <p role="status" className="flex items-start gap-2 text-lb-sm font-semibold text-slate-800">
            <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin" />
            <span>{phase.queued ? 'En la cola de Claude.' : 'Escribiendo la propuesta.'} Puedes seguir editando.</span>
          </p>
          <button type="button" onClick={() => { turn.current += 1; setPhase({ at: 'ask' }) }} className="text-lb-xs font-bold text-slate-600 hover:underline">Cancelar</button>
        </div>
      )}

      {review && (
        <>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 pb-3">
            {review.summary && <p className="text-lb-xs leading-snug text-slate-600">{review.summary}</p>}
            {review.changes.map((row) => (
              <div key={row.path} className={`rounded-lg border p-3 ${row.on ? 'border-slate-200' : 'border-slate-200 bg-slate-50 opacity-60'}`}>
                <label className="mb-1.5 flex items-center gap-2 text-lb-xs font-bold text-slate-700">
                  <input type="checkbox" checked={row.on} onChange={(event) => setPhase({ ...review, changes: review.changes.map((other) => (other.path === row.path ? { ...other, on: event.target.checked } : other)) })} /> {row.label}
                </label>
                <p className="whitespace-pre-wrap text-lb-sm leading-relaxed text-slate-800 [overflow-wrap:anywhere]">
                  {wordDiff(row.from, row.to).map((bit, i) => bit.kind === 'same' ? bit.text
                    : bit.kind === 'new' ? <ins key={i} className="rounded bg-emerald-100 text-emerald-900 no-underline">{bit.text}</ins>
                      : <del key={i} className="text-rose-700/80">{bit.text}</del>)}
                </p>
              </div>
            ))}
          </div>
          <footer className="flex items-center gap-2 border-t border-slate-200 px-3.5 py-2.5">
            <button type="button" onClick={() => setPhase({ at: 'ask' })} className="rounded-lg px-2.5 py-2 text-lb-xs font-bold text-slate-600 hover:bg-slate-100">Pedir otra cosa</button>
            <button type="button" disabled={!chosen} onClick={() => accept(review.changes)} className="ml-auto rounded-lg bg-lb-accent-600 px-3.5 py-2 text-lb-sm font-bold text-white hover:bg-lb-accent-700 disabled:opacity-50">{chosen === review.changes.length ? 'Aceptar' : `Aceptar ${chosen}`}</button>
          </footer>
        </>
      )}
    </section>
  )
}
