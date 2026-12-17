/**
 * Cotizador — carpetas del listado: barra para elegir carpeta y diálogo para
 * mover una o varias cotizaciones. Una cotización está en una carpeta o en ninguna.
 */
import { useEffect, useRef, useState } from 'react'
import { Folder, FolderOpen, FolderPlus, Inbox, Layers, Loader2, X } from 'lucide-react'
import type { QuoteFolderRow } from './api'

/** Valor de «Sin carpeta» en la URL y en la barra. */
export const FOLDER_NONE = 'sin-carpeta'

export function FolderBar({ folders, active, counts, onPick, onCreate }: {
  folders: QuoteFolderRow[]
  /** '' = todas · FOLDER_NONE = sin carpeta · id de carpeta */
  active: string
  counts: Record<string, number>
  onPick: (folder: string) => void
  onCreate: () => void
}) {
  const entries: Array<[string, string, typeof Folder]> = [
    ['', 'Todas', Layers],
    ...folders.map((f): [string, string, typeof Folder] => [f.id, f.name, active === f.id ? FolderOpen : Folder]),
    ...(folders.length ? [[FOLDER_NONE, 'Sin carpeta', Inbox] as [string, string, typeof Folder]] : []),
  ]
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Carpetas">
      {entries.map(([key, label, Icon]) => {
        const on = active === key
        return (
          <button
            key={key || 'todas'}
            type="button"
            onClick={() => onPick(key)}
            aria-current={on ? 'true' : undefined}
            className={`inline-flex max-w-full items-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold transition ${on ? 'border-indigo-500 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-500' : 'border-slate-200 bg-white text-slate-600 shadow-sm hover:border-slate-300'}`}
          >
            <Icon size={15} className={`shrink-0 ${on ? 'text-indigo-600' : 'text-slate-400'}`} />
            <span className="truncate">{label}</span>
            <span className={`rounded-full px-1.5 text-[10.5px] ${on ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>{counts[key || 'ALL'] ?? 0}</span>
          </button>
        )
      })}
      <button
        type="button"
        onClick={onCreate}
        className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-[13px] font-semibold text-slate-500 hover:border-indigo-400 hover:text-indigo-600"
      >
        <FolderPlus size={15} /> Nueva carpeta
      </button>
    </nav>
  )
}

/** Etiqueta con la carpeta de una cotización; abre esa carpeta. */
export function FolderTag({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick() }}
      title={`Abrir la carpeta ${name}`}
      className="inline-flex max-w-[160px] items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-500 hover:border-indigo-300 hover:text-indigo-600"
    >
      <Folder size={11} className="shrink-0" /> <span className="truncate">{name}</span>
    </button>
  )
}

export function MoveDialog({ what, current, folders, onMove, onCreateAndMove, onClose }: {
  /** Lo que se mueve: «Ediciones de la U» o «3 cotizaciones». */
  what: string
  /** Carpeta en la que ya están todas; null si hay varias. '' = sin carpeta. */
  current: string | null
  folders: QuoteFolderRow[]
  onMove: (folderId: string) => Promise<void>
  onCreateAndMove: (name: string) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => { boxRef.current?.focus() }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await action() } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  const option = (id: string, label: string, Icon: typeof Folder) => {
    const here = current === id
    return (
      <li key={id || 'none'}>
        <button
          type="button"
          disabled={busy || here}
          onClick={() => void run(() => onMove(id))}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-default disabled:bg-transparent disabled:text-slate-400"
        >
          <Icon size={16} className="shrink-0 text-slate-400" />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {here && <span className="shrink-0 text-[11px] font-normal">Está aquí</span>}
        </button>
      </li>
    )
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={onClose} role="presentation">
      <div
        ref={boxRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Mover a una carpeta"
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl bg-white shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-black tracking-tight">Mover a una carpeta</h2>
            <p className="truncate text-[12.5px] text-slate-500">{what}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {folders.map((f) => option(f.id, f.name, Folder))}
          {option('', 'Sin carpeta', Inbox)}
        </ul>
        <form
          className="flex gap-2 border-t border-slate-100 p-3"
          onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run(() => onCreateAndMove(name.trim())) }}
        >
          <input
            value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
            placeholder="Nueva carpeta" aria-label="Nombre de la carpeta nueva"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          <button type="submit" disabled={busy || !name.trim()} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-40">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <FolderPlus size={14} />} Crear y mover
          </button>
        </form>
        {error && <p className="px-4 pb-3 text-[13px] text-rose-600" role="alert">{error}</p>}
      </div>
    </div>
  )
}
