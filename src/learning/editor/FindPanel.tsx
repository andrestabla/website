/**
 * Learning Builder — buscar y reemplazar en todo el recurso.
 *
 * Cada coincidencia se enseña con lo que tiene alrededor y, al tocarla, el
 * editor va hasta ella. Se puede reemplazar una o todas: cuenta como un solo
 * paso y se deshace con el botón de siempre.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { findInContent, replaceInContent, type Found } from '../lib/find'
import { fieldCls } from './ui'

/** Ctrl/Cmd+F abre la búsqueda del recurso, con el foco en la página o dentro del recurso. */
export function useFind() {
  const [open, setOpen] = useState(false)
  const [nonce, setNonce] = useState(0)
  const show = useCallback(() => { setOpen(true); setNonce((n) => n + 1) }, [])
  const hide = useCallback(() => setOpen(false), [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || (event.key || '').toLowerCase() !== 'f') return
      // Con un diálogo delante, la búsqueda es la del navegador.
      if (document.querySelector('[aria-modal="true"]')) return
      event.preventDefault()
      show()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [show])
  return { open, nonce, show, hide }
}

export function FindButton({ onClick, className = '' }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} title="Buscar y reemplazar en todo el recurso (Ctrl/Cmd+F)" className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-lb-xs font-bold text-slate-700 hover:bg-slate-50 ${className}`}>
      <Search size={13} /> Buscar y reemplazar
    </button>
  )
}

export function FindPanel<T extends object>({ content, nonce, onChange, onGo, onClose }: {
  content: T
  /** Cambia cada vez que se vuelve a pedir la búsqueda: el foco regresa al campo. */
  nonce: number
  onChange: (next: T) => void
  onGo: (anchor: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [put, setPut] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [whole, setWhole] = useState(false)
  const [done, setDone] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus(); input.current?.select() }, [nonce])

  const options = useMemo(() => ({ matchCase, whole }), [matchCase, whole])
  // Con una sola letra saldría medio recurso.
  const ready = query.trim().length >= 2
  const found = useMemo(() => (ready ? findInContent(content, query, options) : []), [ready, content, query, options])
  const total = found.reduce((sum, row) => sum + row.count, 0)
  const replace = (only?: Found) => {
    const result = replaceInContent(content, query, put, options, only?.path)
    if (!result.count) return
    onChange(result.content)
    setDone(`${result.count === 1 ? '1 reemplazo hecho' : `${result.count} reemplazos hechos`}. Se puede deshacer.`)
    if (only?.anchor) onGo(only.anchor)
  }
  const type = (value: string) => { setQuery(value); setDone('') }

  return (
    <section aria-label="Buscar y reemplazar" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}
      className="absolute right-3 top-3 z-30 flex max-h-[calc(100%-1.5rem)] w-[360px] max-w-[calc(100%-1.5rem)] flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
      <header className="flex items-center gap-2 px-3.5 pb-1 pt-3">
        <h3 className="flex-1 text-lb-sm font-black text-slate-900">Buscar y reemplazar</h3>
        <button type="button" onClick={onClose} aria-label="Cerrar la búsqueda" className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X size={15} /></button>
      </header>
      <div className="space-y-2 px-3.5 pb-3">
        <input ref={input} value={query} onChange={(event) => type(event.target.value)} aria-label="Texto que se busca" placeholder="Buscar en todo el recurso" className={fieldCls} />
        <input value={put} onChange={(event) => setPut(event.target.value)} aria-label="Texto que lo reemplaza" placeholder="Reemplazar por" className={fieldCls} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-lb-xs text-slate-700">
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={whole} onChange={(event) => setWhole(event.target.checked)} /> Palabra completa</label>
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={matchCase} onChange={(event) => setMatchCase(event.target.checked)} /> Distinguir mayúsculas</label>
        </div>
        <div className="flex items-center gap-2">
          <p role="status" className="min-w-0 flex-1 text-lb-xs font-semibold text-slate-700">
            {done || (!ready ? 'Escribe al menos dos letras.' : total ? `${total} en ${found.length} ${found.length === 1 ? 'texto' : 'textos'}` : 'No está en el recurso.')}
          </p>
          <button type="button" onClick={() => replace()} disabled={!total} className="rounded-lg bg-lb-accent-600 px-3 py-2 text-lb-xs font-bold text-white hover:bg-lb-accent-700 disabled:opacity-50">
            {put ? 'Reemplazar' : 'Quitar'} {total > 1 ? `las ${total}` : ''}
          </button>
        </div>
      </div>
      {found.length > 0 && (
        <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto border-t border-slate-200">
          {found.slice(0, 200).map((row) => (
            <li key={row.path} className="flex items-start gap-1 px-2 py-1 hover:bg-slate-50">
              <button type="button" onClick={() => row.anchor && onGo(row.anchor)} className="min-w-0 flex-1 px-1.5 py-1 text-left text-lb-xs leading-relaxed text-slate-700">
                {row.before}<mark className="rounded bg-amber-200 px-0.5 font-bold text-slate-900">{row.hit}</mark>{row.after}
                {row.count > 1 && <span className="ml-1 font-bold text-slate-500">+{row.count - 1}</span>}
              </button>
              <button type="button" onClick={() => replace(row)} className="mt-0.5 shrink-0 rounded-md px-2 py-1 text-lb-2xs font-bold text-lb-accent-700 hover:bg-lb-accent-50">{put ? 'Cambiar' : 'Quitar'}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
