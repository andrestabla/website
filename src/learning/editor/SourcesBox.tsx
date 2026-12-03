/**
 * Learning Builder — los insumos del recurso, donde se escribe.
 *
 * El autor y el diseñador instruccional escriben la Escritura y el Guion con
 * el asistente, y el asistente parte de los insumos del experto: sus apuntes,
 * la guía, un artículo. Esos insumos se subían solo desde el asistente del
 * recurso producido, que ellos no ven; aquí están junto al documento que
 * escriben. Son los mismos insumos del recurso: lo que se sube aquí lo usa
 * también quien produce.
 */
import { useEffect, useRef, useState } from 'react'
import { FileText, Paperclip, Trash2 } from 'lucide-react'
import { useDialogs } from '../../cotizador/ui/dialogs'
import { learningApi, readAsDataUrl, type SourceRow } from '../lib/api'
import { Button, IconButton } from '../ui'

const ACCEPT = '.docx,.pdf,.md,.markdown,.txt,.html,.htm'
const MAX_BYTES = 3.5 * 1024 * 1024

export function SourcesBox({ resourceId }: { resourceId: string }) {
  const { confirm, dialogs } = useDialogs()
  const fileRef = useRef<HTMLInputElement>(null)
  const [sources, setSources] = useState<SourceRow[] | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    learningApi.sources.list(resourceId)
      .then((payload) => { if (alive) setSources(payload.sources || []) })
      .catch(() => { if (alive) setSources([]) })
    return () => { alive = false }
  }, [resourceId])

  const upload = async (file: File) => {
    setError('')
    if (file.size > MAX_BYTES) { setError(`«${file.name}» supera 3,5 MB.`); return }
    setUploading(true)
    try {
      const payload = await learningApi.sources.upload(resourceId, { fileBase64: await readAsDataUrl(file), fileName: file.name, mimeType: file.type })
      setSources((prev) => [payload.source, ...(prev || [])])
    } catch (e: any) { setError(e.message) } finally { setUploading(false) }
  }

  const remove = async (source: SourceRow) => {
    const ok = await confirm(`¿Quitar el insumo «${source.name}»?\n\nEl asistente dejará de tenerlo en cuenta, aquí y al producir el recurso.`, { okLabel: 'Quitar', danger: true })
    if (!ok) return
    try {
      await learningApi.sources.remove(resourceId, source.id)
      setSources((prev) => (prev || []).filter((row) => row.id !== source.id))
    } catch (e: any) { setError(e.message) }
  }

  return (
    <div className="border-b border-slate-200 p-4">
      {dialogs}
      <div className="flex items-center gap-2 text-lb-sm font-bold text-slate-700">
        <Paperclip size={14} className="text-slate-400" /> Insumos del experto
        {!!sources?.length && <span className="text-lb-2xs font-semibold text-slate-400">· {sources.length}</span>}
      </div>
      <p className="mt-1 text-lb-xs leading-snug text-slate-500">
        Apuntes, guías o artículos de los que el asistente parte. Se comparten con quien produce el recurso.
      </p>
      {!!sources?.length && (
        <ul className="mt-2.5 space-y-1.5">
          {sources.map((source) => (
            <li key={source.id} className="flex items-center gap-2 rounded-lg border border-slate-200 py-1 pl-2.5 pr-1 text-lb-sm">
              <FileText size={13} className="shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1 truncate" title={source.name}>{source.name}</span>
              <span className="shrink-0 text-lb-2xs text-slate-400">{Math.round(source.charCount / 1000)}k</span>
              <IconButton icon={Trash2} label={`Quitar el insumo ${source.name}`} tone="danger" size="xs" onClick={() => void remove(source)} />
            </li>
          ))}
        </ul>
      )}
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); event.target.value = '' }}
      />
      <Button
        onClick={() => fileRef.current?.click()}
        loading={uploading}
        icon={Paperclip}
        variant="ghost"
        className="mt-2 w-full border border-dashed border-slate-300 hover:border-lb-accent-400 hover:text-lb-accent-600"
      >
        Subir DOCX, PDF o texto
      </Button>
      {error && <p className="mt-2 text-lb-xs font-semibold text-rose-600">{error}</p>}
    </div>
  )
}
