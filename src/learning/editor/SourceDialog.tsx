/**
 * Learning Builder — el código de la pieza, editable en línea.
 *
 * Es la puerta de «todo lo demás»: lo que no es un texto, una imagen, una
 * regla ni un color está en el HTML, el CSS o el JavaScript de la pieza, y
 * aquí se abre tal cual, se cambia y se guarda sobre el paquete vigente.
 *
 * No hay red debajo salvo una: cada guardado deja copia del archivo anterior
 * y «Deshacer el último guardado» lo devuelve. Lo incrustado en base64
 * (imágenes, tipografías) llega como marcas cortas `data:lb-incrustado/N`,
 * porque nadie edita a mano medio megabyte de letras; al guardar vuelve a su
 * sitio.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Code2, Loader2, RotateCcw, Save, X } from 'lucide-react'
import { learningApi } from '../lib/api'

type FileRow = { path: string; label: string; bytes: number; edits: number }

export function SourceDialog({ resourceId, initialPath, patchCount, onClose, onSaved }: {
  resourceId: string
  /** El archivo de la página abierta, si es uno de los editables. */
  initialPath: string
  /** Retoques hechos sobre la página abierta: su posición depende del código. */
  patchCount: number
  onClose: () => void
  /** Tras guardar o deshacer: la pieza se recarga con el código nuevo. */
  onSaved: () => void
}) {
  const [files, setFiles] = useState<FileRow[]>([])
  const [path, setPath] = useState('')
  const [text, setText] = useState('')
  const [saved, setSaved] = useState('')
  const [hash, setHash] = useState('')
  const [inline, setInline] = useState(0)
  const [edits, setEdits] = useState(0)
  const [busy, setBusy] = useState<'' | 'open' | 'save' | 'undo'>('open')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const dirty = text !== saved

  const open = useCallback(async (wanted: string) => {
    setBusy('open'); setError(''); setNote('')
    try {
      const payload = await learningApi.source.get(resourceId, wanted)
      setPath(wanted); setText(payload.text); setSaved(payload.text); setHash(payload.hash); setInline(payload.inline); setEdits(payload.edits)
    } catch (caught: any) { setError(caught?.message || 'No se pudo abrir el archivo') } finally { setBusy('') }
  }, [resourceId])

  useEffect(() => {
    let alive = true
    learningApi.source.list(resourceId).then((payload) => {
      if (!alive) return
      setFiles(payload.files)
      const first = payload.files.find((row) => row.path === initialPath) || payload.files.find((row) => /\.x?html?$/i.test(row.path)) || payload.files[0]
      if (first) void open(first.path)
      else { setBusy(''); setError('Esta pieza no tiene archivos de código que se editen aquí.') }
    }).catch((caught: any) => { if (alive) { setBusy(''); setError(caught?.message || 'No se pudo leer el paquete') } })
    return () => { alive = false }
  }, [resourceId, initialPath, open])

  const save = async () => {
    setBusy('save'); setError(''); setNote('')
    try {
      const payload = await learningApi.source.save(resourceId, path, text, hash)
      setSaved(text); setHash(payload.hash); setEdits(payload.edits)
      setNote(payload.unchanged ? 'No había cambios que guardar.' : 'Guardado. La pieza se recargó con el código nuevo.')
      if (!payload.unchanged) onSaved()
    } catch (caught: any) { setError(caught?.message || 'No se pudo guardar') } finally { setBusy('') }
  }

  const undo = async () => {
    if (!window.confirm('Se devuelve el archivo a como estaba antes del último guardado. ¿Continuar?')) return
    setBusy('undo'); setError(''); setNote('')
    try {
      await learningApi.source.undo(resourceId, path)
      await open(path)
      setNote('Se deshizo el último guardado.')
      onSaved()
    } catch (caught: any) { setError(caught?.message || 'No se pudo deshacer') } finally { setBusy('') }
  }

  const change = (next: string) => {
    if (dirty && !window.confirm('Hay cambios sin guardar en este archivo. ¿Abrir otro y perderlos?')) return
    void open(next)
  }
  const close = () => {
    if (dirty && !window.confirm('Hay cambios sin guardar. ¿Cerrar y perderlos?')) return
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-slate-900/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Código de la pieza">
      <div className="flex w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-4 py-3">
          <Code2 size={17} className="text-lb-accent-600" />
          <div className="mr-auto">
            <div className="text-lb-base font-black tracking-tight">Código de la pieza</div>
            <div className="text-lb-2xs text-slate-500">Lo que no se cambia con un retoque: estructura, lógica y estilos. Se guarda sobre la versión vigente.</div>
          </div>
          <select
            value={path}
            onChange={(event) => change(event.target.value)}
            disabled={!!busy || files.length < 2}
            aria-label="Archivo"
            className="max-w-[22rem] rounded-lg border border-slate-300 px-2.5 py-1.5 text-lb-xs"
          >
            {files.map((row) => (
              <option key={row.path} value={row.path}>{row.label || row.path}{row.edits ? ` · ${row.edits} guardado${row.edits === 1 ? '' : 's'}` : ''}</option>
            ))}
          </select>
          <button onClick={close} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><X size={16} /></button>
        </div>

        {(patchCount > 0 || inline > 0) && (
          <div className="shrink-0 space-y-1 border-b border-amber-100 bg-amber-50 px-4 py-2 text-lb-xs leading-snug text-amber-900">
            {patchCount > 0 && (
              <p className="flex items-start gap-1.5">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                Esta página lleva {patchCount} retoque{patchCount === 1 ? '' : 's'} hecho{patchCount === 1 ? '' : 's'} por posición sobre este código. Si mueves, añades o
                quitas elementos, alguno puede caer en otro sitio: revísalos después o deshazlos antes.
              </p>
            )}
            {inline > 0 && (
              <p>
                {inline} imagen{inline === 1 ? '' : 'es'} o tipografía{inline === 1 ? '' : 's'} incrustada{inline === 1 ? '' : 's'} aparece{inline === 1 ? '' : 'n'} como <code className="font-mono">data:lb-incrustado/N</code>:
                déjalas así para conservarlas; al guardar vuelven a su sitio.
              </p>
            )}
          </div>
        )}

        <div className="relative min-h-0 flex-1 bg-slate-950">
          {busy === 'open' && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-slate-950/70 text-slate-200"><Loader2 className="animate-spin" /></div>
          )}
          <textarea
            ref={area}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); if (dirty && !busy) void save() }
              // El tabulador escribe sangría en vez de sacar el foco del código.
              if (event.key === 'Tab' && !event.shiftKey) {
                event.preventDefault()
                const el = event.currentTarget
                const { selectionStart: from, selectionEnd: to } = el
                setText(`${text.slice(0, from)}  ${text.slice(to)}`)
                requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = from + 2 })
              }
            }}
            spellCheck={false}
            wrap="off"
            aria-label={`Código de ${path}`}
            className="h-full w-full resize-none bg-slate-950 p-4 font-mono text-[12.5px] leading-relaxed text-slate-100 outline-none"
          />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-200 px-4 py-3">
          <button
            onClick={save}
            disabled={!dirty || !!busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-3.5 py-2 text-lb-sm font-bold text-white disabled:opacity-40"
          >
            {busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Guardar
          </button>
          <button
            onClick={undo}
            disabled={!edits || !!busy}
            title={edits ? 'Devuelve el archivo a como estaba antes del último guardado' : 'Este archivo no tiene guardados que deshacer'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-lb-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            {busy === 'undo' ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Deshacer el último guardado
          </button>
          <span className="text-lb-2xs text-slate-500">⌘/Ctrl + S guarda · {text.length.toLocaleString('es-CO')} caracteres{dirty ? ' · sin guardar' : ''}</span>
          <div className="flex-1" />
          {error && <span className="text-lb-xs font-semibold text-rose-600">{error}</span>}
          {note && !error && <span className="text-lb-xs font-semibold text-emerald-700">{note}</span>}
        </div>
      </div>
    </div>
  )
}
