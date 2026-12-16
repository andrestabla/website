/**
 * Learning Builder — dibujo o banco: de dónde sale cada imagen que falta.
 *
 * Antes de crear nada se pregunta. Cada imagen se puede pedir como dibujo (la
 * figura a la medida de su indicación, con la paleta del workspace) o elegir
 * del banco de Magnific viendo las candidatas. Aquí solo se decide; quien abre
 * el diálogo las crea y las pone en su sitio.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ImageIcon, Loader2, PenTool, Search, X } from 'lucide-react'
import { learningApi, type StockItem } from '../lib/api'
import type { ImageChoice } from './ImageUpload'
import { fieldCls } from './ui'

export type ImageRequest = { key: string; brief: string; where?: string; /** De dónde se propone, cuando ya se sabe. */ source?: 'stock' }

type Row = { source: 'draw' | 'stock'; query: string; items: StockItem[] | null; picked: StockItem | null; busy: boolean; error: string }

/** Lo que lleva datos o rótulos se dibuja; una escena real se busca. */
const DRAWN = /esquema|diagrama|infograf|gr[áa]fic|figura|mapa|tabla|flujo|pir[áa]mide|matriz|l[íi]nea de tiempo|ciclo|organigrama|r[óo]tulo|[íi]conos?/i
const plain = (brief: string) => brief.replace(/Texto alternativo:\s*«[^»]*»\.?/gi, '').replace(/\s+/g, ' ').trim()

export function ImageChooser({ resourceId, items, onClose, onDecide }: {
  resourceId: string
  items: ImageRequest[]
  onClose: () => void
  onDecide: (choices: Record<string, ImageChoice>) => void
}) {
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(items.map((item) => [item.key, {
    source: item.source || 'draw', query: '', items: null, picked: null, busy: false, error: '',
  }])))
  const box = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  // De una en una: la Mac atiende dos trabajos a la vez y no se acapara su cola.
  const line = useRef<Promise<void>>(Promise.resolve())
  const patch = (key: string, value: Partial<Row>) => { if (alive.current) setRows((prev) => ({ ...prev, [key]: { ...prev[key], ...value } })) }

  useEffect(() => {
    alive.current = true
    const before = document.activeElement as HTMLElement | null
    box.current?.focus()
    for (const item of items) if (item.source === 'stock') search(item, '')
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    document.addEventListener('keydown', onKey, true)
    return () => { alive.current = false; document.removeEventListener('keydown', onKey, true); before?.focus?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const search = (item: ImageRequest, query: string) => {
    patch(item.key, { busy: true, error: '' })
    line.current = line.current.then(async () => {
      if (!alive.current) return
      try {
        const found = await learningApi.media.stockSearch(resourceId, plain(item.brief), query)
        patch(item.key, { busy: false, items: found.items, picked: null, ...(query ? {} : { query: found.query }) })
      } catch (e: any) { patch(item.key, { busy: false, error: e?.message || 'No se pudo buscar en el banco' }) }
    })
  }
  const choose = (item: ImageRequest, source: Row['source']) => {
    const row = rows[item.key]
    patch(item.key, { source })
    if (source === 'stock' && !row.items && !row.busy) search(item, row.query)
  }

  const fromStock = items.filter((item) => rows[item.key].source === 'stock')
  const pending = fromStock.filter((item) => !rows[item.key].picked).length
  const decide = () => onDecide(Object.fromEntries(items.map((item) => {
    const row = rows[item.key]
    return [item.key, row.source === 'stock' && row.picked ? { source: 'stock', item: row.picked } : { source: 'draw' }]
  })))

  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-900/50 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Dibujo o banco de imágenes" className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white text-left shadow-2xl outline-none">
        <header className="flex items-start gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h3 className="text-lb-lg font-black tracking-tight text-slate-900">{items.length === 1 ? '¿De dónde sale la imagen?' : `¿De dónde salen las ${items.length} imágenes?`}</h3>
            <p className="mt-0.5 text-lb-sm text-slate-600">Un dibujo se hace a la medida de la indicación. Del banco de Magnific eliges una foto o ilustración ya hecha.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X size={16} /></button>
        </header>

        {items.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-lb-xs font-bold">
            <span className="text-slate-600">Para todas:</span>
            <button type="button" onClick={() => items.forEach((item) => choose(item, 'draw'))} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-700 hover:bg-slate-100">Dibujo</button>
            <button type="button" onClick={() => items.forEach((item) => choose(item, 'stock'))} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-700 hover:bg-slate-100">Banco de Magnific</button>
          </div>
        )}

        <div className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto">
          {items.map((item, index) => {
            const row = rows[item.key]
            const drawn = DRAWN.test(item.brief)
            return (
              <section key={item.key} className="space-y-3 px-5 py-4">
                <p className="text-lb-sm leading-relaxed text-slate-700">
                  {items.length > 1 && <strong className="mr-1.5 text-slate-900">{index + 1}.</strong>}
                  {item.where && <span className="font-semibold text-slate-900">{item.where}: </span>}
                  <span className="line-clamp-3">{plain(item.brief)}</span>
                </p>
                <div role="radiogroup" aria-label="Origen de la imagen" className="grid gap-2 sm:grid-cols-2">
                  {([
                    { key: 'draw', label: 'Dibujo', hint: 'Claude la dibuja con la paleta del workspace. Tarda un par de minutos.', icon: PenTool, fits: drawn },
                    { key: 'stock', label: 'Banco de Magnific', hint: 'Eliges entre las que encuentre. Gasta una descarga del día.', icon: ImageIcon, fits: !drawn },
                  ] as const).map((option) => {
                    const on = row.source === option.key
                    return (
                      <button key={option.key} type="button" role="radio" aria-checked={on} onClick={() => choose(item, option.key)}
                        className={`flex items-start gap-2.5 rounded-xl border-2 px-3.5 py-3 text-left ${on ? 'border-violet-700 bg-violet-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                        <option.icon size={17} className={`mt-0.5 shrink-0 ${on ? 'text-violet-700' : 'text-slate-500'}`} />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5 text-lb-sm font-bold text-slate-900">
                            {option.label}
                            {option.fits && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-lb-2xs font-bold text-slate-700">Sugerido</span>}
                          </span>
                          <span className="mt-0.5 block text-lb-xs leading-relaxed text-slate-600">{option.hint}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>

                {row.source === 'stock' && (
                  <div className="space-y-2.5">
                    <form className="flex gap-2" onSubmit={(event: FormEvent) => { event.preventDefault(); event.stopPropagation(); if (!row.busy) search(item, row.query.trim()) }}>
                      <input value={row.query} onChange={(event) => patch(item.key, { query: event.target.value })} className={fieldCls} placeholder="Busca con otras palabras" aria-label="Buscar en el banco" />
                      <button type="submit" disabled={row.busy} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-lb-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                        <Search size={14} /> Buscar
                      </button>
                    </form>
                    {row.busy && <p role="status" className="flex items-center gap-2 py-3 text-lb-sm text-slate-600"><Loader2 size={15} className="animate-spin" /> Buscando en el banco…</p>}
                    {row.error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-lb-sm font-semibold text-rose-700">{row.error}</p>}
                    {!row.busy && row.items && (row.items.length ? (
                      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {row.items.map((option) => {
                          const on = row.picked?.id === option.id
                          return (
                            <li key={option.id}>
                              <button type="button" aria-pressed={on} title={option.title} onClick={() => patch(item.key, { picked: on ? null : option })}
                                className={`relative block aspect-[4/3] w-full overflow-hidden rounded-lg bg-slate-100 outline-offset-2 ${on ? 'ring-[3px] ring-violet-700' : 'ring-1 ring-slate-200 hover:ring-slate-400'}`}>
                                <img src={option.preview} alt={option.title} loading="lazy" className="h-full w-full object-cover" />
                                {on && <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-violet-700 text-white"><Check size={14} strokeWidth={3} /></span>}
                                {option.ai && <span className="absolute bottom-1.5 left-1.5 rounded bg-slate-900/80 px-1.5 py-0.5 text-lb-2xs font-bold text-white">Hecha con IA</span>}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    ) : <p className="py-2 text-lb-sm text-slate-600">No hubo resultados. Prueba con otras palabras.</p>)}
                  </div>
                )}
              </section>
            )
          })}
        </div>

        <footer className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-5 py-3.5">
          <p className="min-w-0 flex-1 text-lb-xs text-slate-600">
            {pending ? `Falta elegir ${pending === 1 ? 'la imagen' : `${pending} imágenes`} del banco.` : fromStock.length ? `Se ${fromStock.length === 1 ? 'usará 1 descarga' : `usarán ${fromStock.length} descargas`} del cupo diario de Magnific.` : ''}
          </p>
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-lb-sm font-bold text-slate-600 hover:bg-slate-100">Cancelar</button>
          <button type="button" onClick={decide} disabled={pending > 0} className="rounded-lg bg-violet-700 px-4 py-2 text-lb-sm font-bold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50">
            {items.length > 1 ? `Poner las ${items.length}` : rows[items[0].key].source === 'draw' ? 'Dibujarla' : 'Usar esta imagen'}
          </button>
        </footer>
      </div>
    </div>,
    document.body
  )
}
