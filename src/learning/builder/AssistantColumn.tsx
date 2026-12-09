/**
 * Learning Builder — la columna del asistente.
 *
 * Arriba los insumos del experto disciplinar (de ahí sale el contenido), en el
 * medio la conversación con la IA y su propuesta pendiente, abajo la petición.
 * La IA nunca escribe directo: propone, y quien edita decide si lo aplica.
 */
import { useRef } from 'react'
import { Check, ClipboardCheck, FileText, PanelLeftClose, Paperclip, RotateCcw, Sparkles, Trash2 } from 'lucide-react'
import { folderSpec } from '../lib/folders'
import { kindNoun } from '../lib/resources'
import type { LbDirectives } from '../lib/directives'
import type { SourceRow } from '../lib/api'
import { fieldCls } from '../editor/ui'
import { Button, IconButton } from '../ui'

const SOURCE_ACCEPT = '.docx,.pdf,.md,.markdown,.txt,.html,.htm'

export type AiEntry = { role: 'user' | 'assistant'; text: string }

export function AssistantColumn({
  workspaceName, directives, kindLabel, usesBlocks, hasGuion, planning, sources, uploading, onUpload, onRemoveSource,
  log, busy, busyText, hasProposal, onApply, onDiscard, instruction, onInstruction, onAsk, piece, onHide, proposalNote,
}: {
  /**
   * Si lo que hay delante es la pieza ya producida. Entonces el asistente no
   * produce desde el guion: propone retoques sobre la página abierta.
   */
  piece?: boolean
  /** Ocultar la columna; quien edita la vuelve a abrir desde «Asistente». */
  onHide?: () => void
  /** Qué trae la propuesta pendiente, dicho en una línea. */
  proposalNote?: string
  workspaceName: string
  directives: LbDirectives
  /** El tipo de recurso, para decir qué se produce: «video», «pódcast»… */
  kindLabel: string
  /** Si el formato es de bloques (OVA, lectura): solo entonces aplican sus secciones. */
  usesBlocks: boolean
  /** Si hay Guion del que producir. */
  hasGuion: boolean
  /** Las planeaciones de las que parte el recurso: la IA ya las recibe. */
  planning: Array<{ folderId: string; name: string; type: string }>
  sources: SourceRow[]
  uploading: boolean
  onUpload: (file: File) => void
  onRemoveSource: (id: string) => void
  log: AiEntry[]
  busy: boolean
  /** Qué está pasando mientras se espera, cuando lo atiende la Mac. */
  busyText?: string
  hasProposal: boolean
  onApply: () => void
  onDiscard: () => void
  instruction: string
  onInstruction: (value: string) => void
  onAsk: (mode: 'draft' | 'revise') => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const required = directives.instructional.sections.filter((section) => section.required).map((section) => section.title)

  return (
    <section aria-label="Asistente" className="flex min-h-[50vh] flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2.5">
        <Sparkles size={15} className="text-lb-accent-600" />
        <div className="min-w-0 flex-1">
          <div className="text-lb-sm font-black tracking-tight text-slate-800">Asistente</div>
          <div className="truncate text-lb-2xs text-slate-500">{piece ? 'Ajusta la pieza producida contigo' : 'Produce el recurso desde el guion'}</div>
        </div>
        {onHide && <IconButton icon={PanelLeftClose} label="Ocultar el asistente" size="xs" onClick={onHide} />}
      </div>
      {!piece && <div className="border-b border-slate-200 p-4">
        <div className="flex items-center gap-2 text-lb-sm font-bold text-slate-700">
          <Paperclip size={14} className="text-slate-500" /> Insumos del experto disciplinar
          {sources.length > 0 && <span className="text-lb-2xs font-semibold text-slate-500">· {sources.length}</span>}
        </div>
        <p className="mt-1 text-lb-xs leading-snug text-slate-500">
          De aquí sale el contenido. La IA no inventa: reorganiza lo que subas según las directivas de {workspaceName}.
        </p>
        {planning.length > 0 && (
          <div className="mt-3 rounded-lg border border-lb-accent-100 bg-lb-accent-50/60 px-2.5 py-2 text-lb-xs text-lb-accent-900">
            <div className="flex items-center gap-1.5 font-semibold"><ClipboardCheck size={13} /> Parte de la planeación</div>
            <p className="mt-0.5 leading-snug text-lb-accent-900/80">
              {planning.map((row) => `${folderSpec(row.type).label} «${row.name}»`).join(' y ')}. La IA la tiene en cuenta al proponer.
            </p>
          </div>
        )}
        {sources.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {sources.map((source) => (
              <li key={source.id} className="group flex items-center gap-2 rounded-lg border border-slate-200 py-1 pl-2.5 pr-1 text-lb-sm">
                <FileText size={13} className="shrink-0 text-slate-500" />
                <span className="min-w-0 flex-1 truncate" title={source.name}>{source.name}</span>
                <span className="shrink-0 text-lb-2xs text-slate-500">{Math.round(source.charCount / 1000)}k</span>
                <IconButton icon={Trash2} label="Quitar insumo" tone="danger" size="xs" onClick={() => onRemoveSource(source.id)} />
              </li>
            ))}
          </ul>
        )}
        <input
          ref={fileRef}
          type="file"
          accept={SOURCE_ACCEPT}
          className="hidden"
          onChange={(e) => { const file = e.target.files?.[0]; if (file) onUpload(file); e.target.value = '' }}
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
      </div>}

      <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {log.length === 0 && piece && (
          <div className="rounded-2xl border border-lb-accent-100 bg-gradient-to-b from-lb-accent-50/80 to-white p-4">
            <div className="flex items-center gap-2 text-lb-sm font-bold text-lb-accent-700"><Sparkles size={15} /> Ajustemos la pieza</div>
            <p className="mt-2 text-lb-sm leading-relaxed text-slate-600">
              Dime qué cambiar en la página que tienes abierta y te propongo los retoques: corregir o acortar un texto,
              quitar un bloque, añadir una nota, una lista o una comprobación. Nada se aplica hasta que lo aceptes, y se puede deshacer.
            </p>
            <ul className="mt-2 space-y-1 text-lb-xs text-slate-500">
              {['Corrige la ortografía y la puntuación de esta página', 'Acorta el segundo párrafo sin perder la idea', 'Añade una comprobación de opción única al final'].map((example) => (
                <li key={example}>
                  <button type="button" onClick={() => onInstruction(example)} className="text-left underline decoration-dotted underline-offset-2 hover:text-lb-accent-600">«{example}»</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {log.length === 0 && !piece && (
          <div className="rounded-2xl border border-lb-accent-100 bg-gradient-to-b from-lb-accent-50/80 to-white p-4">
            <div className="flex items-center gap-2 text-lb-sm font-bold text-lb-accent-700"><Sparkles size={15} /> Produzcamos el recurso</div>
            <p className="mt-2 text-lb-sm leading-relaxed text-slate-600">
              {hasGuion
                ? `El asistente produce el recurso (${kindNoun(kindLabel)}) a partir del Guion aprobado${sources.length ? ' y de los insumos' : ''}.`
                : `Sin Guion todavía: el asistente produce el recurso (${kindNoun(kindLabel)}) a partir de los insumos del experto.`}
              {usesBlocks
                ? ` Respeta los bloques habilitados de ${workspaceName}${required.length ? ` y sus secciones obligatorias (${required.join(', ')})` : ''}.`
                : ' Conserva el audio, el video y las imágenes que ya tenga.'}
            </p>
            <Button
              onClick={() => onAsk('draft')}
              disabled={!sources.length && !hasGuion}
              loading={busy}
              variant="primary"
              icon={Sparkles}
              className="mt-3"
              title={sources.length || hasGuion ? undefined : 'Sube al menos un insumo o escribe el Guion'}
            >
              {hasGuion ? 'Producir desde el guion' : 'Proponer el recurso completo'}
            </Button>
          </div>
        )}
        {log.map((entry, index) => (
          <div
            key={index}
            className={`rounded-2xl px-3.5 py-2.5 text-lb-sm leading-relaxed ${
              entry.role === 'user' ? 'ml-8 rounded-br-md bg-lb-accent-600 text-white' : 'mr-8 rounded-bl-md border border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            {entry.text}
          </div>
        ))}
        {busy && log.length > 0 && (
          <div className="mr-8 flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50 px-3.5 py-3" aria-label="La IA está trabajando">
            {[0, 150, 300].map((delay) => (
              <span key={delay} className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${delay}ms` }} />
            ))}
            {busyText && <span className="ml-1.5 text-lb-xs text-slate-500">{busyText}</span>}
          </div>
        )}
        {hasProposal && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5">
            <div className="text-lb-sm font-bold text-emerald-800">Propuesta pendiente</div>
            {proposalNote && <p className="mt-1 text-lb-xs font-semibold text-emerald-900">{proposalNote}</p>}
            <p className="mt-1 text-lb-xs text-emerald-900/80">
              {piece
                ? 'Al aplicarla se retoca la página abierta de la pieza. Se guarda como cualquier edición y «Deshacer» la revierte.'
                : 'Al aplicarla se reemplaza el contenido actual. Queda una versión guardada para volver atrás.'}
            </p>
            <div className="mt-2.5 flex gap-2">
              <Button variant="success" icon={Check} onClick={onApply}>{piece ? 'Aplicar a la pieza' : 'Aplicar al recurso'}</Button>
              <Button variant="ghost" onClick={onDiscard} className="text-emerald-900/70 hover:bg-emerald-100">Descartar</Button>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 p-3">
        <textarea
          value={instruction}
          onChange={(e) => onInstruction(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onAsk('revise') }}
          rows={3}
          aria-label="Pide un cambio a la IA"
          placeholder={piece ? 'Pide un ajuste sobre esta página: «corrige la ortografía», «acorta el segundo párrafo»…' : 'Pide un cambio: «añade una comprobación al cierre», «acorta la lección 2»…'}
          className={`${fieldCls} resize-none rounded-xl`}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button variant="primary" icon={Sparkles} loading={busy} disabled={!instruction.trim()} onClick={() => onAsk('revise')}>
            {piece ? 'Pedir el ajuste' : 'Pedir el cambio'}
          </Button>
          {!piece && <Button
            icon={RotateCcw}
            disabled={busy || (!sources.length && !hasGuion)}
            onClick={() => onAsk('draft')}
            title={hasGuion ? 'Vuelve a producir el recurso completo desde el guion' : 'Vuelve a producir el recurso completo desde los insumos'}
          >
            {hasGuion ? 'Rehacer desde el guion' : 'Rehacer desde insumos'}
          </Button>}
          <span className="ml-auto hidden text-lb-2xs text-slate-500 xl:inline">⌘ + Enter</span>
        </div>
      </div>
    </section>
  )
}
