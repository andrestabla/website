/**
 * Learning Builder — escribir la Escritura o el Guion en línea.
 *
 * El documento a la izquierda, con su barra de formato; el asistente a la
 * derecha. Lo escrito se guarda solo como borrador cada pocos segundos; volverlo
 * una versión (V1, V2…) es un gesto explícito, porque una versión es lo que se
 * publica, se comenta y se descarga en Word.
 *
 * El asistente propone el documento —o el cambio pedido— a partir de la
 * planeación, los insumos, lo ya escrito y, si se le permite, la web. La
 * propuesta se ve aparte y se decide: reemplazar, añadir al final o descartar.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useEditor, EditorContent, Node, mergeAttributes, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Highlight } from '@tiptap/extension-highlight'
import { Placeholder } from '@tiptap/extension-placeholder'
import { TableKit } from '@tiptap/extension-table'
import { Image } from '@tiptap/extension-image'
import {
  Bold, Check, Globe, Heading2, Heading3, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, Quote, Redo2,
  Save, Sparkles, Table2, Underline as UnderlineIcon, Undo2, X,
} from 'lucide-react'
import { useDialogs } from '../../cotizador/ui/dialogs'
import { aiJobKey, forgetAiJob, learningApi, timeAgo, type StagesPayload } from '../lib/api'
import { docIsEmpty, type LbDocNode } from '../lib/doc'
import { LB_NOTE_SPECS, LB_NOTE_TONES, noteTone, notesCss } from '../lib/doc-notes'
import { aiFixInstruction, takeAiFix, type AiFixItem } from '../lib/ai-fix'
import type { LbDocStage, LbStageSpec } from '../lib/stages'
import { textareaCls } from './ui'
import { Segmented } from '../ui'
import { Presentation, Rows3 } from 'lucide-react'
import { useFillHeight } from '../lib/useFillHeight'
import { kindNoun } from '../lib/resources'
import { Button, IconButton, Notice, Skeleton } from '../ui'
import { SourcesBox } from './SourcesBox'
import { uploadImage } from './ImageUpload'

const AUTOSAVE_MS = 2500

/**
 * La nota de color de un guion: instrucción, producción, imagen, esquema…
 * Viaja como <aside data-nota="…"> y su rótulo lo pone la hoja de estilos.
 */
const Nota = Node.create({
  name: 'nota',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      tono: {
        default: 'produccion',
        parseHTML: (element: HTMLElement) => noteTone(element.getAttribute('data-nota')),
        renderHTML: (attrs: { tono?: string }) => ({ 'data-nota': noteTone(attrs.tono) }),
      },
    }
  },
  parseHTML() { return [{ tag: 'aside[data-nota]' }] },
  renderHTML({ HTMLAttributes }) { return ['aside', mergeAttributes(HTMLAttributes), 0] },
})

const NOTES_CSS = notesCss('.lb-prose')

const extensions = (placeholder: string) => [
  Nota,
  StarterKit.configure({ heading: { levels: [1, 2, 3, 4] }, link: { openOnClick: false, autolink: true } }),
  Highlight,
  TableKit.configure({ table: { resizable: false } }),
  // Las imágenes entran por su dirección en el almacenamiento, nunca incrustadas.
  Image.configure({ allowBase64: false }),
  Placeholder.configure({ placeholder }),
]

function ToolButton({ onClick, active, label, children }: { onClick: () => void; active?: boolean; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`grid h-8 w-8 place-items-center rounded-md transition ${active ? 'bg-lb-accent-100 text-lb-accent-700' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}
    >
      {children}
    </button>
  )
}

function Toolbar({ editor, onLink, onImage }: { editor: Editor; onLink: () => void; onImage: () => void }) {
  const chain = () => editor.chain().focus()
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-white px-3 py-1.5" role="toolbar" aria-label="Formato">
      <ToolButton label="Título" active={editor.isActive('heading', { level: 2 })} onClick={() => chain().toggleHeading({ level: 2 }).run()}><Heading2 size={16} /></ToolButton>
      <ToolButton label="Subtítulo" active={editor.isActive('heading', { level: 3 })} onClick={() => chain().toggleHeading({ level: 3 }).run()}><Heading3 size={16} /></ToolButton>
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <ToolButton label="Negrita" active={editor.isActive('bold')} onClick={() => chain().toggleBold().run()}><Bold size={15} /></ToolButton>
      <ToolButton label="Cursiva" active={editor.isActive('italic')} onClick={() => chain().toggleItalic().run()}><Italic size={15} /></ToolButton>
      <ToolButton label="Subrayado" active={editor.isActive('underline')} onClick={() => chain().toggleUnderline().run()}><UnderlineIcon size={15} /></ToolButton>
      <ToolButton label="Resaltar" active={editor.isActive('highlight')} onClick={() => chain().toggleHighlight().run()}><Highlighter size={15} /></ToolButton>
      <ToolButton label="Enlace" active={editor.isActive('link')} onClick={onLink}><Link2 size={15} /></ToolButton>
      <ToolButton label="Imagen (súbela desde tu equipo)" onClick={onImage}><ImagePlus size={15} /></ToolButton>
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <ToolButton label="Lista" active={editor.isActive('bulletList')} onClick={() => chain().toggleBulletList().run()}><List size={15} /></ToolButton>
      <ToolButton label="Lista numerada" active={editor.isActive('orderedList')} onClick={() => chain().toggleOrderedList().run()}><ListOrdered size={15} /></ToolButton>
      <ToolButton label="Cita" active={editor.isActive('blockquote')} onClick={() => chain().toggleBlockquote().run()}><Quote size={15} /></ToolButton>
      <ToolButton label="Tabla" active={editor.isActive('table')} onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 size={15} /></ToolButton>
      {editor.isActive('table') && (
        <span className="ml-1 inline-flex items-center gap-1 text-lb-2xs">
          <button type="button" onClick={() => chain().addRowAfter().run()} className="rounded px-1.5 py-1 font-semibold text-slate-500 hover:bg-slate-100">+ fila</button>
          <button type="button" onClick={() => chain().addColumnAfter().run()} className="rounded px-1.5 py-1 font-semibold text-slate-500 hover:bg-slate-100">+ columna</button>
          <button type="button" onClick={() => chain().deleteRow().run()} className="rounded px-1.5 py-1 font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600">− fila</button>
          <button type="button" onClick={() => chain().deleteTable().run()} className="rounded px-1.5 py-1 font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600">quitar tabla</button>
        </span>
      )}
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <select
        aria-label="Nota de color"
        title="Recuadro de color: instrucción, producción, imagen, esquema…"
        value={editor.isActive('nota') ? noteTone(editor.getAttributes('nota').tono) : ''}
        onChange={(event) => {
          const value = event.target.value
          if (value === 'quitar') chain().lift('nota').run()
          else if (editor.isActive('nota')) chain().updateAttributes('nota', { tono: value }).run()
          else if (value) chain().wrapIn('nota', { tono: value }).run()
        }}
        className="h-8 max-w-[150px] rounded-md border border-slate-200 bg-white px-1.5 text-lb-xs font-semibold text-slate-600"
      >
        <option value="">Nota de color…</option>
        {LB_NOTE_TONES.map((tone) => <option key={tone} value={tone} title={LB_NOTE_SPECS[tone].hint}>{LB_NOTE_SPECS[tone].label}</option>)}
        {editor.isActive('nota') && <option value="quitar">Quitar el recuadro</option>}
      </select>
      <div className="flex-1" />
      <ToolButton label="Deshacer" onClick={() => chain().undo().run()}><Undo2 size={15} /></ToolButton>
      <ToolButton label="Rehacer" onClick={() => chain().redo().run()}><Redo2 size={15} /></ToolButton>
    </div>
  )
}

type Proposal = { html: string; notes: string; sources: Array<{ title: string; url: string }>; web: boolean; providerUsed?: string }

/** Lo que el builder necesita del editor para preguntar antes de salir. */
export type WriterGuard = { pending: () => boolean; save: () => Promise<void>; discard: () => void }

export function StageWriter({ resourceId, stage, spec, kindLabel, canAi, onSaved, guard, layout, onLayout, onCommentsChanged }: {
  /** Se dieron por atendidos comentarios: el panel debe volver a leerlos. */
  onCommentsChanged?: () => void | Promise<void>
  /** Solo en el guion de un OVA: su diseño, que decide la forma del guion. */
  layout?: 'rise' | 'slides'
  onLayout?: (layout: 'rise' | 'slides') => void
  /** Donde el editor deja cómo saber si tiene algo pendiente, guardarlo o soltarlo. */
  guard?: { current: WriterGuard | null }
  resourceId: string
  stage: LbDocStage
  spec: LbStageSpec
  kindLabel: string
  canAi: boolean
  /** Se guardó una versión: el panel de la etapa debe recargarse y mostrarla. */
  onSaved: (payload: StagesPayload) => void
}) {
  const { prompt, dialogs } = useDialogs()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [from, setFrom] = useState('')
  const [draftAt, setDraftAt] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'pending' | 'saving'>('idle')
  const [busy, setBusy] = useState<'' | 'version' | 'ai'>('')
  const [aiWait, setAiWait] = useState<'' | 'QUEUED' | 'RUNNING'>('')
  const [instruction, setInstruction] = useState('')
  const [web, setWeb] = useState(stage === 'TEXTO')
  const [proposal, setProposal] = useState<Proposal | null>(null)
  /**
   * Lo que había en el documento antes de poner la propuesta en el área de
   * trabajo. Mientras exista, lo que se ve es la propuesta: se puede editar,
   * pero no se guarda en el borrador hasta que se decida qué hacer con ella.
   */
  const before = useRef<LbDocNode | null>(null)
  const [reviewing, setReviewing] = useState<null | { hadContent: boolean }>(null)
  /** Los comentarios que esta propuesta atiende, cuando se pidió desde ellos. */
  const [fixing, setFixing] = useState<AiFixItem[]>([])
  const timer = useRef<number | null>(null)
  const ready = useRef(false)
  /** El borrador del que se partió; si otra persona guarda después, el servidor lo dice. */
  const base = useRef<string | null>(null)
  const [conflict, setConflict] = useState('')
  const conflicted = useRef(false)
  const fill = useFillHeight<HTMLDivElement>(420)

  const editor = useEditor({
    extensions: extensions(stage === 'TEXTO' ? 'Escribe el contenido o pídeselo al asistente…' : 'Escribe el guion o pídeselo al asistente…'),
    editorProps: {
      attributes: { class: 'lb-prose min-h-[50vh] px-5 py-6 sm:px-14 sm:py-10', 'aria-label': spec.label },
      // Pegar o soltar una imagen la sube: no se queda incrustada en el documento.
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files || [])].filter((file) => file.type.startsWith('image/'))
        if (!files.length) return false
        event.preventDefault()
        void insertRef.current(files)
        return true
      },
      handleDrop: (view, event) => {
        const files = [...(event.dataTransfer?.files || [])].filter((file) => file.type.startsWith('image/'))
        if (!files.length) return false
        event.preventDefault()
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        void insertRef.current(files, at)
        return true
      },
    },
    onUpdate: () => {
      if (!ready.current || before.current) return
      setSaveState('pending')
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void saveDraft(), AUTOSAVE_MS)
    },
  })

  /** Quien sale eligió no guardar: el guardado de despedida no corre. */
  const discarded = useRef(false)
  const imageInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(0)
  /** Sube las imágenes al almacenamiento del workspace y las pone en el documento, por su dirección. */
  const insertImages = async (files: File[], at?: number) => {
    if (!editor || !files.length) return
    setError('')
    for (const file of files) {
      setUploading((value) => value + 1)
      try {
        const src = await uploadImage(resourceId, file, stage === 'TEXTO' ? 'texto' : 'guion')
        const node = { type: 'image', attrs: { src, alt: file.name.replace(/\.[a-z0-9]+$/i, '') } }
        if (typeof at === 'number') editor.chain().focus().insertContentAt(at, node).run()
        else editor.chain().focus().insertContent(node).run()
      } catch (e: any) {
        setError(e?.message || 'No se pudo subir la imagen')
      } finally {
        setUploading((value) => value - 1)
      }
    }
  }
  const insertRef = useRef(insertImages)
  insertRef.current = insertImages

  /** Guarda el borrador; dice si quedó guardado. */
  const saveDraft = useCallback(async (): Promise<boolean> => {
    if (!editor || conflicted.current || discarded.current || before.current) return false
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null }
    setSaveState('saving')
    try {
      const payload = await learningApi.stages.draftSave(resourceId, stage, editor.getJSON() as LbDocNode, base.current)
      base.current = payload.draftAt
      setDraftAt(payload.draftAt)
      setSaveState('idle')
      return true
    } catch (e: any) {
      // Otra persona guardó este mismo borrador: no se insiste encima del suyo.
      if (e.conflict) { conflicted.current = true; setConflict(e.message) } else setError(e.message)
      setSaveState('pending')
      return false
    }
  }, [editor, resourceId, stage])

  // Al abrir: el borrador, o la versión vigente convertida para editar.
  useEffect(() => {
    if (!editor) return
    let alive = true
    learningApi.stages.draftGet(resourceId, stage)
      .then((payload) => {
        if (!alive) return
        if (payload.doc) editor.commands.setContent(payload.doc, { emitUpdate: false })
        else if (payload.html) editor.commands.setContent(payload.html, { emitUpdate: false })
        setFrom(payload.from)
        setDraftAt(payload.draftAt ?? null)
        base.current = payload.draftAt ?? null
      })
      .catch((e) => { if (alive) setError(e.message) })
      .finally(() => { if (alive) { setLoading(false); ready.current = true } })
    // Una propuesta que quedó en curso (la página se recargó a mitad) se retoma.
    const pending = canAi ? learningApi.stages.resumeWrite(resourceId, stage, (status) => { if (alive) setAiWait(status) }) : null
    if (pending) {
      setBusy('ai')
      pending
        .then((answer) => { if (alive && answer.html.trim()) setProposal(answer) })
        .catch((e) => { if (alive) setError(e.message) })
        .finally(() => { if (alive) { setBusy(''); setAiWait('') } })
    }
    return () => { alive = false }
  }, [editor, resourceId, stage, canAi])

  // Lo pendiente se guarda al salir, sin preguntar.
  useEffect(() => () => {
    if (timer.current) { window.clearTimeout(timer.current); void saveDraft() }
  }, [saveDraft])

  const pendingNow = useRef(false)
  pendingNow.current = saveState !== 'idle'
  useEffect(() => {
    if (!guard) return
    guard.current = {
      pending: () => pendingNow.current,
      save: async () => { await saveDraft() },
      discard: () => { discarded.current = true; if (timer.current) { window.clearTimeout(timer.current); timer.current = null } },
    }
    return () => { guard.current = null }
  }, [guard, saveDraft])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (saveState !== 'idle') event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveState])

  const setLink = async () => {
    if (!editor) return
    const current = editor.getAttributes('link').href || ''
    const url = await prompt('Dirección del enlace (déjala vacía para quitarlo)', current, { title: 'Enlace', placeholder: 'https://…', okLabel: 'Aplicar' })
    if (url === null) return
    if (!url.trim()) { editor.chain().focus().unsetLink().run(); return }
    if (!/^https?:\/\//i.test(url.trim())) { setError('El enlace debe empezar por https://'); return }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run()
  }

  const saveVersion = async () => {
    if (!editor) return
    if (before.current) { setError('Decide primero qué hacer con la propuesta del asistente: dejarla o descartarla.'); return }
    const doc = editor.getJSON() as LbDocNode
    if (docIsEmpty(doc)) { setError('No hay nada escrito que guardar'); return }
    const notes = await prompt('Qué cambia en esta versión (opcional)', '', { title: 'Guardar como versión nueva', placeholder: 'Ajustes del experto al tema 2…', okLabel: 'Guardar versión' })
    if (notes === null) return
    if (timer.current) window.clearTimeout(timer.current)
    setBusy('version'); setError('')
    try {
      const payload = await learningApi.stages.saveVersion(resourceId, stage, doc, notes.trim() || undefined, layout)
      setSaveState('idle')
      onSaved(payload)
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const ask = async (mode: 'draft' | 'revise', fix?: AiFixItem[]) => {
    if (!editor || before.current) return
    const asked = fix ? aiFixInstruction(fix) : instruction.trim()
    if (mode === 'revise' && !asked) return
    setBusy('ai'); setError(''); setProposal(null); setAiWait(''); setFixing(fix || [])
    try {
      const doc = editor.getJSON() as LbDocNode
      const answer = await learningApi.stages.write(resourceId, stage, { mode, instruction: asked, web: fix ? false : web, doc: docIsEmpty(doc) ? null : doc, layout }, setAiWait)
      if (!answer.html.trim()) { setError(answer.notes || 'El asistente no devolvió un documento. Precisa la indicación y reintenta.'); return }
      setProposal(answer)
    } catch (e: any) { setError(e.message) } finally { setBusy(''); setAiWait('') }
  }

  /** La propuesta, con sus fuentes al final si trajo y no las incluyó ya. */
  const proposalHtml = (value: Proposal) => {
    const missing = value.sources.filter((source) => !value.html.includes(source.url))
    if (!missing.length) return value.html
    const items = missing.map((source) => `<li><a href="${source.url.replace(/"/g, '%22')}">${source.title.replace(/</g, '&lt;')}</a></li>`).join('')
    return `${value.html}<h2>Fuentes consultadas</h2><ul>${items}</ul>`
  }

  // La propuesta llega al área de trabajo: ahí se lee entera, se edita y se decide.
  useEffect(() => {
    if (!editor || loading || !proposal || before.current) return
    const current = editor.getJSON() as LbDocNode
    before.current = current
    setReviewing({ hadContent: !docIsEmpty(current) })
    editor.commands.setContent(proposalHtml(proposal), { emitUpdate: false })
    editor.commands.focus('start')
  }, [editor, loading, proposal])

  // Se llegó desde los comentarios: en cuanto el documento carga, se le pide el cambio al asistente.
  const askRef = useRef(ask)
  askRef.current = ask
  useEffect(() => {
    if (!editor || loading || !canAi) return
    const fix = takeAiFix(resourceId, stage)
    if (!fix) return
    if (docIsEmpty(editor.getJSON() as LbDocNode)) { setError('No hay documento sobre el que aplicar los comentarios.'); return }
    void askRef.current('revise', fix)
  }, [editor, loading, canAi, resourceId, stage])

  const closeReview = () => {
    before.current = null
    setReviewing(null)
    setProposal(null)
    forgetAiJob(aiJobKey.write(resourceId, stage))
  }

  /** Dejar la propuesta, tal como quedó tras editarla: sola, o después de lo que había. */
  const apply = async (how: 'replace' | 'append') => {
    if (!editor || !before.current) return
    const kept = before.current
    const edited = editor.getJSON() as LbDocNode
    const attended = fixing
    closeReview()
    setInstruction('')
    setFixing([])
    if (how === 'append') {
      editor.commands.setContent({ type: 'doc', content: [...(kept.content || []), ...(edited.content || [])] } as any, { emitUpdate: false })
    }
    // Se guarda ya: la propuesta estaba a la vista, y el editor no avisa de un
    // cambio cuando el documento queda igual que como se veía.
    const saved = await saveDraft()
    if (!attended.length) return
    // Un hilo solo queda atendido si el cambio que lo atiende quedó guardado.
    if (!saved) { setError((previous) => previous || 'El borrador no se guardó, así que los comentarios siguen abiertos.'); return }
    const results = await Promise.allSettled(attended.map((item) => learningApi.comments.resolve(resourceId, item.id, true)))
    const failed = results.filter((result) => result.status === 'rejected').length
    if (failed) setError(`${failed} comentario(s) no se pudieron dar por atendidos: márcalos en «Versiones y comentarios».`)
    await onCommentsChanged?.()
  }

  /** Eliminar la propuesta: vuelve lo que había. */
  const discard = () => {
    if (!editor || !before.current) { setProposal(null); forgetAiJob(aiJobKey.write(resourceId, stage)); return }
    const kept = before.current
    closeReview()
    setFixing([])
    editor.commands.setContent(kept as any, { emitUpdate: false })
  }

  const status = saveState === 'saving' ? 'Guardando el borrador…'
    : saveState === 'pending' ? 'Cambios por guardar…'
    : reviewing ? 'Propuesta del asistente sin decidir: todavía no está en el borrador'
    : draftAt ? `Borrador guardado ${timeAgo(draftAt)}`
    : from && from !== 'empty' && from !== 'draft' ? `Partiendo de la ${from}`
    : 'Sin guardar todavía'

  return (
    <div ref={fill.ref} style={fill.style} className="grid grid-cols-1 lg:min-h-[420px] lg:grid-cols-[minmax(0,1fr)_360px]">
      {dialogs}
      <style>{NOTES_CSS}</style>
      <section className="flex min-h-0 flex-col bg-slate-100">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
          <span className="min-w-0 flex-1 truncate text-lb-xs text-slate-500" aria-live="polite">{status}</span>
          <Button variant="primary" icon={Save} loading={busy === 'version'} disabled={loading || !!reviewing} onClick={() => void saveVersion()}>
            Guardar como versión
          </Button>
        </div>
        {editor && <Toolbar editor={editor} onLink={() => void setLink()} onImage={() => imageInput.current?.click()} />}
        <input
          ref={imageInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => { void insertImages([...(event.target.files || [])]); event.target.value = '' }}
        />
        {uploading > 0 && <Notice tone="info" variant="band">Subiendo {uploading === 1 ? 'la imagen' : `${uploading} imágenes`}…</Notice>}
        {error && <Notice tone="danger" variant="band" onClose={() => setError('')}>{error}</Notice>}
        {conflict && <Notice tone="warning" variant="band" title="El borrador dejó de guardarse">{conflict}</Notice>}
        {reviewing && (
          <div role="region" aria-label="Propuesta del asistente" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-2.5">
            <Sparkles size={15} className="shrink-0 text-emerald-700" />
            <div className="min-w-0 flex-1 text-lb-sm leading-snug text-emerald-900">
              <b>Propuesta del asistente{fixing.length ? ` para ${fixing.length === 1 ? 'el comentario' : `los ${fixing.length} comentarios`}` : ''}.</b>{' '}
              Léela y edítala aquí mismo. No entra al borrador hasta que la dejes{reviewing.hadContent ? '; lo que tenías escrito se conserva hasta entonces' : ''}.
              {fixing.length > 0 && ` Al dejarla, ${fixing.length === 1 ? 'el comentario queda atendido' : 'los comentarios quedan atendidos'}; guarda después una versión nueva para que quien revisó la vea.`}
            </div>
            <Button variant="success" icon={Check} onClick={() => apply('replace')}>
              {reviewing.hadContent ? 'Reemplazar lo que había' : 'Dejar en el documento'}
            </Button>
            {reviewing.hadContent && !fixing.length && <Button onClick={() => apply('append')}>Añadir al final de lo que había</Button>}
            <Button icon={X} onClick={discard}>Descartar</Button>
          </div>
        )}
        <div className="min-h-0 flex-1 p-3 sm:p-6 lg:overflow-y-auto">
          <div className={`mx-auto max-w-[860px] rounded-md border bg-white shadow-sm ${reviewing ? 'border-emerald-300 ring-2 ring-emerald-100' : 'border-slate-200'}`}>
            {loading ? (
              <div className="space-y-3 p-10">
                <Skeleton className="h-7 w-2/3" />
                {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-4 w-full" />)}
              </div>
            ) : (
              <EditorContent editor={editor} />
            )}
          </div>
        </div>
      </section>

      {/* El asistente */}
      <aside className="flex min-h-0 flex-col border-t border-slate-200 bg-white lg:border-l lg:border-t-0" aria-label="Asistente de escritura">
        <div className="border-b border-slate-200 p-4">
          <div className="flex items-center gap-2 text-lb-sm font-bold text-slate-800"><Sparkles size={15} className="text-lb-accent-600" /> Asistente de {spec.label.toLowerCase()}</div>
          <p className="mt-1 text-lb-xs leading-snug text-slate-500">
            {stage === 'TEXTO'
              ? `Escribe el contenido del recurso (${kindNoun(kindLabel)}) a partir de la planeación del curso, los insumos del experto y lo que ya está aquí.`
              : `Adecúa el contenido —la Escritura, si la hay, y los insumos— a la forma del recurso (${kindNoun(kindLabel)}): narrativa, pantallas o escenas, interacciones y notas de producción.`}
          </p>
        </div>
        {stage === 'GUION' && layout && onLayout && (
          <div className="border-b border-slate-200 p-4 text-lb-sm">
            <span className="mb-1 block font-semibold text-slate-600">Diseño del OVA</span>
            <Segmented
              items={[
                { key: 'rise', label: 'Lecciones (tipo Rise)', icon: Rows3 },
                { key: 'slides', label: 'Por pantallas', icon: Presentation },
              ]}
              value={layout}
              onChange={(next) => onLayout(next === 'slides' ? 'slides' : 'rise')}
            />
            <p className="mt-1.5 text-lb-xs leading-snug text-slate-500">
              {layout === 'slides'
                ? 'El guion va por pantallas y se guarda en PowerPoint, una diapositiva por pantalla.'
                : 'El guion es una hoja vertical en Word: el documento es el texto del recurso, lección por lección.'}
            </p>
          </div>
        )}
        {canAi && <SourcesBox resourceId={resourceId} />}

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!canAi ? (
            <p className="text-lb-sm text-slate-500">Tu rol no usa el asistente.</p>
          ) : proposal ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="flex items-center gap-1.5 text-lb-sm font-bold text-emerald-800"><Check size={14} /> Propuesta en el área de trabajo</div>
                <p className="mt-1 text-lb-xs leading-snug text-emerald-900/80">Está en el documento, a la izquierda: revísala y edítala allí, y decide si se queda.</p>
                {proposal.notes && <p className="mt-1 text-lb-xs leading-snug text-emerald-900/80">{proposal.notes}</p>}
                {!proposal.web && web && <p className="mt-1 text-lb-xs text-amber-800">Sin búsqueda web esta vez: se escribió solo con la planeación y los insumos.</p>}
              </div>
              {/* Con el asistente principal caído responde el de respaldo, que suele quedarse corto: se dice. */}
              {proposal.providerUsed && !/claude|anthropic/i.test(proposal.providerUsed) && (
                <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-lb-xs leading-snug text-amber-900">
                  <b>La escribió el asistente de respaldo</b>, porque el principal no estaba disponible. Suele quedar incompleta: revísala entera antes de usarla o vuelve a pedirla más tarde.
                </div>
              )}
              {proposal.sources.length > 0 && (
                <div>
                  <div className="mb-1 text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500">Fuentes · {proposal.sources.length}</div>
                  <ul className="space-y-1">
                    {proposal.sources.map((source) => (
                      <li key={source.url} className="truncate text-lb-xs">
                        <a href={source.url} target="_blank" rel="noreferrer" className="text-lb-accent-700 hover:underline" title={source.url}>{source.title}</a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="success" icon={Check} onClick={() => apply('replace')}>
                  {reviewing?.hadContent ? 'Reemplazar lo que había' : 'Dejar en el documento'}
                </Button>
                {reviewing?.hadContent && !fixing.length && <Button onClick={() => apply('append')}>Añadir al final</Button>}
                <IconButton icon={X} label="Descartar la propuesta" onClick={discard} />
              </div>
              <p className="text-lb-2xs text-slate-500">Mientras no decidas, la propuesta no se guarda en el borrador. Si la descartas, vuelve lo que tenías.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2.5 text-lb-sm">
                <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} className="mt-0.5 h-4 w-4 accent-lb-accent-600" />
                <span>
                  <span className="flex items-center gap-1 font-semibold text-slate-700"><Globe size={13} /> Buscar en la web</span>
                  <span className="block text-lb-xs text-slate-500">Para actualizar datos, normas y ejemplos. Cita lo que consulte.</span>
                </span>
              </label>
              <textarea
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void ask(editor && !docIsEmpty(editor.getJSON() as LbDocNode) ? 'revise' : 'draft') }}
                rows={4}
                aria-label="Indicación para el asistente"
                placeholder={stage === 'TEXTO'
                  ? 'Opcional: «enfoca los ejemplos en MiPymes de Bogotá», «añade un apartado sobre la Ley 2195»…'
                  : 'Opcional: «máximo 8 pantallas», «escenas de 30 segundos», «4 preguntas de análisis»…'}
                className={`${textareaCls} resize-none`}
              />
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" icon={Sparkles} loading={busy === 'ai'} disabled={loading} onClick={() => void ask('draft')}>
                  {stage === 'TEXTO' ? 'Escribir el documento' : 'Guionizar'}
                </Button>
                <Button icon={Sparkles} disabled={busy === 'ai' || loading || !instruction.trim()} onClick={() => void ask('revise')} title="Aplica la indicación sobre lo que ya está escrito">
                  Pedir el cambio
                </Button>
              </div>
              {busy === 'ai' && fixing.length > 0 && (
                <p className="rounded-lg bg-lb-accent-50 px-2.5 py-2 text-lb-xs leading-snug text-lb-accent-900" aria-live="polite">
                  Atendiendo {fixing.length === 1 ? 'un comentario' : `${fixing.length} comentarios`} de la revisión. La propuesta aparecerá en el documento.
                </p>
              )}
              {busy === 'ai' && (
                <p className="text-lb-xs text-slate-500" aria-live="polite">
                  {aiWait === 'QUEUED' ? 'En la cola del asistente…'
                    : aiWait === 'RUNNING' ? `El asistente está escribiendo${web ? ' y buscando fuentes' : ''}; puede tardar unos minutos…`
                    : 'Escribiendo; puede tardar un par de minutos…'}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 p-3 text-lb-2xs leading-snug text-slate-500">
          La IA propone y tú decides. Nada se publica hasta que guardes una versión y la publiques para comentarios.
        </div>
      </aside>
    </div>
  )
}
