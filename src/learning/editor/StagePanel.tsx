/**
 * Learning Builder — panel de una etapa de documento: texto plano o guion.
 *
 * A la izquierda, el documento tal como se lee (su Word o su PowerPoint
 * convertido a página); a la derecha, lo que se ha dicho de él. Arriba, lo que
 * se hace con él: subir una versión nueva, descargar el original, publicarlo
 * por su enlace y abrir la revisión para señalar el párrafo o la caja exacta.
 *
 * Los hilos se abren señalando sobre el documento, en la página de revisión
 * —la misma que recibe el cliente—; aquí el equipo los lee, responde y los da
 * por atendidos, y puede dejar además un comentario general.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2, Copy, CornerDownRight, Crosshair, Download, ExternalLink, FileText, Globe, Loader2,
  GitCompare, MapPin, MessageSquare, PenLine, Sparkles, Presentation, RefreshCw, RotateCcw, Trash2, Upload, UserRound,
} from 'lucide-react'
import { useDialogs } from '../../cotizador/ui/dialogs'
import { AssigneeControl, MentionField, VerdictBadge, type TeamMember } from '../CommentBits'
import { learningApi, timeAgo, toBase64, type CommentRow, type StagesPayload } from '../lib/api'
import { commentPlace, queueAiFix, type AiFixItem } from '../lib/ai-fix'
import type { LbReviewTarget } from '../lib/review'
import { useFillHeight } from '../lib/useFillHeight'
import { can, canEditStage, stagesOf, LB_ROLE_LABEL, LB_STAGE_WRITERS, type LbRole } from '../lib/roles'
import {
  LB_DOC_STAGE_FORMATS, stageAnchor, stageFormatOf, type LbDocStage, type LbStageSpec, type LbStageState,
  LB_STAGE_SPECS,
} from '../lib/stages'

const MAX_DOC_MB = 40

type Props = {
  resourceId: string
  spec: LbStageSpec
  state: LbStageState | undefined
  role: LbRole
  /** Los hilos de esta etapa, raíces y respuestas. */
  comments: CommentRow[]
  onStages: (payload: StagesPayload) => void
  reloadComments: () => Promise<void> | void
  archived: boolean
  /** Abre el editor en línea de esta etapa (solo para quien la escribe). */
  onWrite?: () => void
  /** Quien mira puede pedirle al asistente que atienda los comentarios. */
  canAi?: boolean
  /** El equipo del workspace, para mencionar y asignar. */
  team?: TeamMember[]
}

export function StagePanel({ resourceId, spec, state, role, comments, onStages, reloadComments, archived, onWrite, canAi = false, team = [] }: Props) {
  const stage = spec.doc as LbDocStage
  const { confirm, prompt, dialogs } = useDialogs()
  const fileRef = useRef<HTMLInputElement>(null)
  const fill = useFillHeight<HTMLDivElement>(420, 0)
  // Escriben en la Escritura y el Guion el gestor, el autor y el diseñador
  // instruccional; los demás miembros la leen y la comentan.
  const editable = canEditStage(role, spec.key)
  const maySeeComments = can(role, 'comment.view')
  const mayComment = can(role, 'comment.create')
  const mayResolve = can(role, 'comment.resolve')
  // Para el estado vacío: quién escribe esta etapa y, si no es quien mira, dónde está lo suyo.
  const firstWriters = LB_STAGE_WRITERS[spec.key].map((value) => `el ${LB_ROLE_LABEL[value].toLowerCase()}`)
  const whoWrites = firstWriters.length > 1 ? `${firstWriters.slice(0, -1).join(', ')} y ${firstWriters[firstWriters.length - 1]}` : firstWriters[0]
  const ownKey = role ? stagesOf(role)[0] : undefined
  const ownStage = ownKey && ownKey !== spec.key ? LB_STAGE_SPECS[ownKey] : null
  const mayShare = editable || can(role, 'resource.share')

  const docs = state?.docs || []
  const live = docs[0]
  const [viewing, setViewing] = useState(0) // 0 = la vigente
  const doc = docs.find((row) => row.version === viewing) || live

  const [uploading, setUploading] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState(false)
  const [general, setGeneral] = useState('')
  const [replies, setReplies] = useState<Record<string, string>>({})
  const [onlyOpen, setOnlyOpen] = useState(false)
  /** En vez del documento, lo que cambió en él respecto a la versión anterior. */
  const [showDiff, setShowDiff] = useState(false)

  const formatsLabel = LB_DOC_STAGE_FORMATS[stage].map((format) => (format === 'docx' ? 'Word (.docx)' : 'PowerPoint (.pptx)')).join(' o ')
  const reviewUrl = state?.reviewToken ? `${window.location.origin}/revision/${state.reviewToken}` : ''

  const roots = useMemo(() => comments.filter((row) => !row.parentId), [comments])
  const repliesOf = useMemo(() => {
    const map = new Map<string, CommentRow[]>()
    for (const row of comments) if (row.parentId) map.set(row.parentId, [...(map.get(row.parentId) || []), row])
    return map
  }, [comments])
  // El cierre de una revisión no es un hilo: es una constancia, y va aparte.
  const verdicts = roots.filter((row) => row.verdict && doc && (row.version ?? doc.version) === doc.version)
  const threads = roots.filter((row) => !row.verdict)
  const shown = threads
    .filter((row) => !doc || (row.version ?? doc.version) === doc.version)
    .filter((row) => !onlyOpen || row.status === 'OPEN')
  const openHere = threads.filter((row) => doc && (row.version ?? doc.version) === doc.version && row.status === 'OPEN').length
  // Lo que quedó sin atender en versiones anteriores sigue pendiente en la
  // vigente: se trae aquí para que subir una versión nueva no lo entierre.
  const carried = doc && live && doc.version === live.version
    ? threads.filter((row) => row.status === 'OPEN' && typeof row.version === 'number' && row.version < doc.version)
    : []
  const hasPrevious = !!doc && docs.some((row) => row.version < doc.version)

  // ── Dónde se hizo cada comentario ──
  // Cada hilo abierto que señala algo lleva un número; el mismo número se
  // pinta sobre el bloque del documento, y pulsar el lugar lleva hasta él.
  const frame = useRef<HTMLIFrameElement>(null)
  const numbered = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of [...carried, ...shown]) if (row.target && row.status === 'OPEN' && !map.has(row.id)) map.set(row.id, map.size + 1)
    return map
  }, [carried, shown])

  const locate = useCallback((target: LbReviewTarget | null | undefined): HTMLElement | null => {
    const page = frame.current?.contentDocument
    if (!page || !target) return null
    const flat = (value: string) => value.replace(/\s+/g, ' ').trim()
    const want = flat(target.text || '').slice(0, 48)
    let found: HTMLElement | null = null
    try { found = page.querySelector<HTMLElement>(target.selector) } catch { /* el selector venía de otra página */ }
    // Si el documento cambió de forma, el texto señalado sigue diciendo cuál era.
    if (want && (!found || !flat(found.textContent || '').includes(want))) {
      found = [...page.querySelectorAll<HTMLElement>('p,li,h1,h2,h3,h4,h5,td,th,blockquote,figcaption')]
        .find((node) => flat(node.textContent || '').startsWith(want)) || found
    }
    return found
  }, [])

  const paint = useCallback(() => {
    const page = frame.current?.contentDocument
    if (!page?.body) return
    if (!page.getElementById('lb-cmark-css')) {
      const style = page.createElement('style')
      style.id = 'lb-cmark-css'
      style.textContent = '[data-lb-c]{position:relative;outline:2px solid rgba(245,158,11,.55);outline-offset:5px;border-radius:3px;scroll-margin:96px}'
        + '[data-lb-c]::before{content:attr(data-lb-c);position:absolute;left:-34px;top:-2px;min-width:22px;height:22px;padding:0 5px;box-sizing:border-box;border-radius:11px;background:#f59e0b;color:#fff;font:800 11px/22px system-ui,sans-serif;text-align:center}'
        + '[data-lb-c].lb-c-on{outline-color:#4f46e5;outline-width:3px;background:rgba(79,70,229,.08)}'
      page.head.appendChild(style)
    }
    page.querySelectorAll('[data-lb-c]').forEach((node) => node.removeAttribute('data-lb-c'))
    for (const row of [...carried, ...shown]) {
      const n = numbered.get(row.id)
      const node = n ? locate(row.target) : null
      if (!node) continue
      const had = node.getAttribute('data-lb-c')
      node.setAttribute('data-lb-c', had ? `${had}·${n}` : String(n))
    }
  }, [carried, shown, numbered, locate])
  useEffect(() => { paint() }, [paint])

  const goTo = (row: CommentRow) => {
    const node = locate(row.target)
    if (!node) { setError('Ese punto ya no está en esta versión del documento.'); return }
    node.scrollIntoView({ behavior: 'smooth', block: 'center' })
    node.classList.add('lb-c-on')
    window.setTimeout(() => node.classList.remove('lb-c-on'), 2200)
  }

  // ── Atender con el asistente ──
  const mayFix = !!onWrite && canAi && !!doc && !!live && doc.version === live.version
  const fixable = [...carried, ...shown].filter((row) => row.status === 'OPEN')
  const fixWithAi = (rows: CommentRow[]) => {
    if (!onWrite || !rows.length) return
    const items: AiFixItem[] = rows.map((row) => {
      const place = commentPlace(row.target)
      const where = place.scope === 'documento' ? 'Comentario general, sobre todo el documento'
        : place.scope === 'unidad' ? `Sobre la unidad «${place.unit}», entera`
        : `${place.label}${place.unit ? ` de la unidad «${place.unit}»` : ''}`
      const thread = [row.body, ...(repliesOf.get(row.id) || []).map((child) => `(respuesta de ${child.authorName || 'alguien'}) ${child.body}`)].join(' · ')
      return { id: row.id, where, quote: place.scope === 'bloque' ? row.target?.text || '' : '', body: thread }
    })
    queueAiFix(resourceId, stage, items)
    onWrite()
  }

  const upload = async (file: File) => {
    setError('')
    if (!LB_DOC_STAGE_FORMATS[stage].includes(stageFormatOf(file.name))) {
      setError(`«${file.name}» no es un formato admitido: sube un ${formatsLabel}.`)
      return
    }
    if (file.size > MAX_DOC_MB * 1024 * 1024) {
      setError(`«${file.name}» pesa más de ${MAX_DOC_MB} MB.`)
      return
    }
    // A partir de la segunda versión conviene decir qué cambió: es lo primero
    // que lee quien vuelve a revisar.
    let notes = ''
    if (live) {
      const answer = await prompt(
        `Se abrirá la V${live.version + 1} y la V${live.version} quedará guardada con sus comentarios.\n\n¿Qué cambió en esta versión?`,
        '',
        { title: 'Nueva versión', placeholder: 'p. ej. Se atendieron las observaciones del experto', okLabel: 'Subir versión' }
      )
      if (answer === null) return
      notes = answer
    }
    setUploading('Preparando…')
    try {
      const buffer = new Uint8Array(await file.arrayBuffer())
      const begin = await learningApi.importPkg.begin(resourceId, buffer.length)
      const size = begin.maxPartBytes
      const parts = Math.ceil(buffer.length / size)
      for (let index = 0; index < parts; index += 1) {
        setUploading(`Subiendo ${index + 1} de ${parts}…`)
        await learningApi.importPkg.part(resourceId, begin.uploadId, index, toBase64(buffer.subarray(index * size, (index + 1) * size)))
      }
      setUploading('Convirtiendo el documento…')
      onStages(await learningApi.stages.ingest(resourceId, stage, begin.uploadId, parts, file.name, notes))
      setViewing(0)
    } catch (caught: any) {
      setError(caught?.message || 'No se pudo subir el documento')
    } finally {
      setUploading('')
    }
  }

  const run = async (key: string, task: () => Promise<unknown>) => {
    setBusy(key); setError('')
    try { await task() } catch (caught: any) { setError(caught?.message || 'No se pudo completar') } finally { setBusy('') }
  }

  const setPublished = async (published: boolean, rotate = false) => {
    if (rotate) {
      const ok = await confirm(
        '¿Generar otro enlace?\n\nEl enlace actual deja de funcionar para todos los que ya lo recibieron.',
        { title: 'Generar otro enlace', okLabel: 'Generar otro', danger: true }
      )
      if (!ok) return
    }
    await run('publish', async () => onStages(await learningApi.stages.publish(resourceId, stage, published, rotate)))
  }

  const removeVersion = async () => {
    if (!doc) return
    const ok = await confirm(
      `¿Eliminar la V${doc.version} de ${spec.label.toLowerCase()}?\n\nSe elimina el documento «${doc.fileName}» y los comentarios hechos sobre esa versión. No se puede deshacer.`,
      { title: 'Eliminar versión', okLabel: 'Eliminar', danger: true }
    )
    if (!ok) return
    await run('remove', async () => {
      onStages(await learningApi.stages.remove(resourceId, stage, doc.version))
      setViewing(0)
      await reloadComments()
    })
  }

  const comment = (key: string, body: string, parentId?: string) =>
    run(key, async () => {
      if (!body.trim()) return
      await learningApi.comments.create(resourceId, { anchor: stageAnchor(stage), body: body.trim(), parentId })
      if (parentId) setReplies((prev) => ({ ...prev, [parentId]: '' }))
      else setGeneral('')
      await reloadComments()
    })

  const assign = (row: CommentRow, assigneeId: string | null) =>
    run(row.id, async () => { await learningApi.comments.assign(resourceId, row.id, assigneeId); await reloadComments() })

  const resolve = (row: CommentRow) =>
    run(row.id, async () => { await learningApi.comments.resolve(resourceId, row.id, row.status === 'OPEN'); await reloadComments() })

  const remove = async (row: CommentRow) => {
    const ok = await confirm(row.parentId ? '¿Eliminar esta respuesta?' : '¿Eliminar este comentario y sus respuestas?', { okLabel: 'Eliminar', danger: true })
    if (!ok) return
    await run(row.id, async () => { await learningApi.comments.remove(resourceId, row.id); await reloadComments() })
  }

  const picker = (
    <input
      ref={fileRef}
      type="file"
      // Sin filtro de tipos: en macOS el selector dejaba en gris documentos de Word
      // válidos (los de carpetas de OneDrive). El formato se comprueba al elegir.
      className="hidden"
      onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); event.target.value = '' }}
    />
  )

  // ── Sin documento todavía ──
  if (!doc) {
    return (
      <div className="grid h-full min-h-[60vh] place-items-center p-6">
        {dialogs}{picker}
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-500">
            <FileText size={24} />
          </div>
          <div className="text-lb-2xs font-black uppercase tracking-[0.16em] text-lb-accent-600">
            Etapa {spec.n}{spec.optional ? ' · opcional' : ''}
          </div>
          <h3 className="mt-1 text-lb-lg font-black tracking-tight">{spec.label}</h3>
          <p className="mt-2 text-lb-base leading-relaxed text-slate-500">{spec.hint}</p>
          {spec.optional && (
            <p className="mt-2 text-lb-sm leading-relaxed text-slate-500">
              No todos los recursos la tienen: aplica cuando hubo una primera fase de escritura del contenido. Si este
              recurso empezó en el guion, déjala vacía.
            </p>
          )}
          {editable ? (
            <>
              {/* Primer uso: qué hace quien escribe, y qué pasa después. */}
              <p className="mx-auto mt-4 max-w-sm rounded-xl bg-lb-accent-50 px-3.5 py-2.5 text-left text-lb-sm leading-relaxed text-lb-accent-900">
                <span className="font-black">Empieza por aquí.</span> {onWrite ? 'Escribe' : 'Sube'} {spec.key === 'texto' ? 'la escritura' : 'el guion'}
                {onWrite ? ' en línea o sube el documento' : ''}. Cuando esté para leer, pulsa «Pedir revisión»: el gestor lo
                aprueba y el recurso pasa a la etapa siguiente.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {onWrite && (
                  <button
                    onClick={onWrite}
                    className="inline-flex items-center gap-2 rounded-xl bg-lb-accent-600 px-4 py-2.5 text-lb-base font-bold text-white hover:bg-lb-accent-500"
                  >
                    <PenLine size={15} /> Escribir en línea
                  </button>
                )}
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={!!uploading}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-lb-base font-bold disabled:opacity-60 ${
                    onWrite ? 'border border-slate-300 text-slate-700 hover:bg-slate-50' : 'bg-lb-accent-600 text-white hover:bg-lb-accent-500'
                  }`}
                >
                  {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                  {uploading || 'Subir el documento'}
                </button>
              </div>
              <p className="mt-3 text-lb-xs text-slate-500">
                {onWrite ? 'Escríbelo aquí, con el asistente, o sube un archivo: ' : ''}{formatsLabel}. Hasta {MAX_DOC_MB} MB.
              </p>
            </>
          ) : (
            <p className="mx-auto mt-4 max-w-sm rounded-xl bg-slate-100 px-3.5 py-2.5 text-left text-lb-sm leading-relaxed text-slate-600">
              <span className="font-black text-slate-800">Todavía no hay documento.</span> Lo escribe{firstWriters.length > 1 ? 'n' : ''} {whoWrites}.
              {' '}Cuando lo suban{mayComment ? ' podrás leerlo y comentarlo aquí' : ' podrás leerlo aquí'}; por ahora no tienes nada pendiente en esta etapa.
              {ownStage && <> Tu trabajo está en la etapa {ownStage.n}, {ownStage.label}.</>}
            </p>
          )}
          {error && <p className="mt-3 text-lb-sm font-semibold text-rose-600">{error}</p>}
        </div>
      </div>
    )
  }

  const isLive = doc.version === live.version
  const unitLabel = doc.format === 'pptx' || /\.pptx$/i.test(doc.fileName) ? `${doc.units} pantalla(s)` : doc.units ? `${doc.units} apartado(s)` : ''
  const DocIcon = doc.format === 'pptx' ? Presentation : FileText

  const renderComment = (row: CommentRow) => (
    <div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="text-lb-sm font-bold text-slate-800">{row.authorName || 'Sin nombre'}</span>
        {row.guest && (
          <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-px text-lb-2xs font-semibold text-sky-700" title={row.guest.email}>
            <UserRound size={10} /> {row.guest.org || 'Revisión externa'}
          </span>
        )}
        <span className="text-lb-2xs text-slate-500">{timeAgo(row.createdAt)}</span>
        <div className="flex-1" />
        {row.canDelete && (
          <button onClick={() => remove(row)} className="text-slate-300 hover:text-rose-600" aria-label="Eliminar comentario">
            <Trash2 size={12} />
          </button>
        )}
      </div>
      <p className="mt-1 whitespace-pre-wrap text-lb-base leading-relaxed text-slate-700">{row.body}</p>
    </div>
  )

  const renderThread = (root: CommentRow) => (
                <div key={root.id} className={`rounded-xl border p-3 ${root.status === 'RESOLVED' ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200'}`}>
                  <div className="mb-1.5 flex items-start gap-2 text-lb-xs leading-snug text-slate-500">
                    <span className="min-w-0 flex-1">
                      {doc && typeof root.version === 'number' && root.version !== doc.version && (
                        <button onClick={() => { setShowDiff(false); setViewing(root.version === live.version ? 0 : root.version!) }} className="mr-1 rounded bg-slate-100 px-1 py-px text-lb-2xs font-bold text-slate-600 hover:bg-slate-200" title="Ver la versión en que se comentó">
                          V{root.version}
                        </button>
                      )}
                      {(() => {
                        const place = commentPlace(root.target)
                        const n = numbered.get(root.id)
                        const where = (
                          <>
                            {n && <span className="mr-1.5 inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-amber-500 px-1 text-lb-2xs font-black text-white">{n}</span>}
                            <span className="font-bold text-slate-700">{place.label}</span>
                            {place.unit && <span> · {place.scope === 'unidad' ? '' : 'en '}«{place.unit}»</span>}
                            {place.scope === 'bloque' && root.target?.slide && <span> · {root.target.slide}</span>}
                          </>
                        )
                        return (
                          <>
                            {root.target ? (
                              <button onClick={() => goTo(root)} title="Ver este punto en el documento" className="inline-flex max-w-full flex-wrap items-center rounded text-left hover:text-lb-accent-700">
                                <MapPin size={11} className="mr-1 shrink-0" />{where}
                              </button>
                            ) : where}
                            {place.scope === 'bloque' && root.target?.text && (
                              <span className="mt-1 block border-l-2 border-amber-300 pl-2 italic text-slate-500">«{root.target.text.length > 110 ? `${root.target.text.slice(0, 110)}…` : root.target.text}»</span>
                            )}
                          </>
                        )
                      })()}
                      <span className="mt-1 block"><AssigneeControl root={root} team={team} canAssign={mayResolve} busy={busy === root.id} onAssign={(id) => void assign(root, id)} /></span>
                    </span>
                    {mayResolve || root.canEdit ? (
                      <button
                        onClick={() => resolve(root)}
                        disabled={busy === root.id}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-lb-2xs font-bold ${
                          root.status === 'RESOLVED' ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-100' : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <CheckCircle2 size={11} /> {root.status === 'RESOLVED' ? 'Atendido · reabrir' : 'Dar por atendido'}
                      </button>
                    ) : root.status === 'RESOLVED' ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-lb-2xs font-bold text-emerald-700"><CheckCircle2 size={11} /> Atendido</span>
                    ) : null}
                  </div>
                  {renderComment(root)}
                  {(repliesOf.get(root.id) || []).map((child) => (
                    <div key={child.id} className="mt-2 flex gap-2 border-l-2 border-slate-100 pl-2.5">
                      <CornerDownRight size={12} className="mt-1 shrink-0 text-slate-300" />
                      <div className="min-w-0 flex-1">{renderComment(child)}</div>
                    </div>
                  ))}
                  {mayFix && root.status === 'OPEN' && (
                    <button
                      onClick={() => fixWithAi([root])}
                      title="El asistente propone el cambio en el editor; tú decides si se queda"
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-lb-accent-200 bg-lb-accent-50 px-2.5 py-1 text-lb-xs font-bold text-lb-accent-700 hover:bg-lb-accent-100"
                    >
                      <Sparkles size={12} /> Atender con el asistente
                    </button>
                  )}
                  {mayComment && (
                    <div className="mt-2 flex gap-1.5">
                      <MentionField
                        team={team}
                        value={replies[root.id] || ''}
                        onChange={(next) => setReplies((prev) => ({ ...prev, [root.id]: next }))}
                        onSubmit={() => { if (busy !== root.id) void comment(root.id, replies[root.id] || '', root.id) }}
                        placeholder="Responder… (@ para mencionar)"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-lb-sm"
                      />
                      <button
                        onClick={() => comment(root.id, replies[root.id] || '', root.id)}
                        disabled={busy === root.id || !(replies[root.id] || '').trim()}
                        className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-lb-xs font-bold text-white disabled:opacity-40"
                      >
                        Enviar
                      </button>
                    </div>
                  )}
                </div>
  )

  return (
    <div ref={fill.ref} style={fill.style} className="flex min-h-[420px] flex-col">
      {dialogs}{picker}

      {/* Qué documento es y qué se hace con él */}
      <div className="shrink-0 space-y-2 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <DocIcon size={16} className="shrink-0 text-slate-500" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-lb-base font-bold text-slate-800" title={doc.fileName}>{doc.fileName}</div>
            <div className="truncate text-lb-xs text-slate-500">
              {[unitLabel, `${(doc.bytes / 1024 / 1024).toFixed(1)} MB`, `${doc.format === 'online' ? 'escrito en línea' : 'subido'} ${timeAgo(doc.createdAt)}`, doc.createdByName ? `por ${doc.createdByName}` : '']
                .filter(Boolean).join(' · ')}
            </div>
          </div>
          {docs.length > 1 ? (
            <select
              value={doc.version}
              onChange={(event) => { setShowDiff(false); setViewing(Number(event.target.value) === live.version ? 0 : Number(event.target.value)) }}
              aria-label="Versión del documento"
              className={`rounded-lg border px-2.5 py-1.5 text-lb-sm font-bold ${isLive ? 'border-slate-300 text-slate-700' : 'border-amber-400 bg-amber-50 text-amber-900'}`}
            >
              {docs.map((row) => <option key={row.version} value={row.version}>V{row.version}{row.live ? ' · vigente' : ''}</option>)}
            </select>
          ) : (
            <span className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-lb-sm font-bold text-slate-600">V{doc.version}</span>
          )}
          {hasPrevious && (
            <button
              onClick={() => setShowDiff((value) => !value)}
              aria-pressed={showDiff}
              title="Lo añadido, quitado y modificado respecto a la versión anterior"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-lb-sm font-semibold ${showDiff ? 'border-lb-accent-500 bg-lb-accent-50 text-lb-accent-700' : 'border-slate-300 text-slate-600 hover:bg-slate-100'}`}
            >
              <GitCompare size={13} /> {showDiff ? 'Ver el documento' : 'Qué cambió'}
            </button>
          )}
          <a
            href={learningApi.stages.downloadUrl(resourceId, stage, doc.version)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-sm font-semibold text-slate-600 hover:bg-slate-100"
          >
            <Download size={13} /> {doc.format === 'online' ? (/\.pptx$/i.test(doc.fileName) ? 'PowerPoint' : 'Word') : 'Original'}
          </a>
          {editable && (
            <button
              onClick={() => fileRef.current?.click()}
              disabled={!!uploading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
            >
              {uploading ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} {uploading || 'Nueva versión'}
            </button>
          )}
          {reviewUrl && mayComment && (
            <a
              href={reviewUrl}
              target="_blank"
              rel="noreferrer"
              title="Abre el documento para señalar el párrafo, la celda o la caja exacta que quieres comentar"
              className="inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-3 py-1.5 text-lb-sm font-bold text-white hover:bg-lb-accent-500"
            >
              <Crosshair size={13} /> Señalar y comentar
            </a>
          )}
          {editable && (
            <button onClick={removeVersion} disabled={busy === 'remove'} className="grid h-8 w-8 place-items-center rounded-lg text-slate-300 hover:bg-rose-50 hover:text-rose-600" aria-label="Eliminar esta versión">
              <Trash2 size={14} />
            </button>
          )}
        </div>

        {mayShare && !archived && (
          <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${state?.published ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-slate-50'}`}>
            <Globe size={14} className={state?.published ? 'text-emerald-600' : 'text-slate-500'} />
            <label className="inline-flex items-center gap-2 text-lb-sm font-bold text-slate-700">
              <input
                type="checkbox"
                checked={!!state?.published}
                disabled={busy === 'publish'}
                onChange={(event) => setPublished(event.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              {state?.published ? 'Enlace abierto' : 'Abrir enlace de comentarios'}
            </label>
            {state?.published && reviewUrl ? (
              <>
                <code className="min-w-0 flex-1 truncate rounded-lg bg-white px-2.5 py-1 text-lb-xs text-slate-600">{reviewUrl}</code>
                <button
                  onClick={() => { void navigator.clipboard.writeText(reviewUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1600) }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-lb-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  {copied ? <CheckCircle2 size={13} className="text-emerald-600" /> : <Copy size={13} />} Copiar
                </button>
                <a href={reviewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-lb-xs font-semibold text-slate-600 hover:bg-slate-100">
                  <ExternalLink size={13} /> Abrir
                </a>
                <button
                  onClick={() => setPublished(true, true)}
                  disabled={busy === 'publish'}
                  title="El enlace anterior deja de funcionar"
                  className="inline-flex items-center gap-1 text-lb-xs font-semibold text-slate-500 hover:text-slate-800 hover:underline"
                >
                  <RefreshCw size={11} /> Generar otro
                </button>
              </>
            ) : (
              <span className="min-w-0 flex-1 text-lb-xs leading-snug text-slate-500">
                Abre un enlace propio de {spec.label.toLowerCase()}: quien lo recibe se identifica, lo lee y comenta sobre él.
                Es distinto del enlace del recurso, que lleva siempre a la pieza final.
              </span>
            )}
          </div>
        )}

        {!isLive && (
          <div className="rounded-lg bg-amber-100 px-3 py-1.5 text-lb-sm font-semibold text-amber-900">
            Estás viendo la V{doc.version}, una versión anterior, con sus comentarios.{' '}
            <button onClick={() => setViewing(0)} className="underline">Ir a la V{live.version}</button>
          </div>
        )}
        {isLive && doc.notes && docs.length > 1 && (
          <div className="rounded-lg bg-lb-accent-50 px-3 py-1.5 text-lb-sm text-lb-accent-900"><b>Novedades de la V{doc.version}:</b> {doc.notes}</div>
        )}
        {doc.warnings.length > 0 && (
          <div className="rounded-lg bg-amber-50 px-3 py-1.5 text-lb-xs leading-snug text-amber-800">
            {doc.warnings.join(' ')} El original se descarga completo.
          </div>
        )}
        {error && <div className="rounded-lg bg-rose-50 px-3 py-1.5 text-lb-sm font-semibold text-rose-700">{error}</div>}
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <iframe
          ref={frame}
          onLoad={paint}
          key={`${stage}-${doc.version}-${showDiff ? 'cambios' : 'doc'}`}
          src={learningApi.stages.previewUrl(resourceId, stage, doc.version, showDiff && hasPrevious)}
          title={`${spec.label} · V${doc.version}`}
          className="min-h-[50vh] w-full flex-1 border-0 bg-slate-100 lg:min-h-0"
        />

        {maySeeComments && (
          <aside className="flex max-h-[50vh] w-full shrink-0 flex-col border-t border-slate-200 bg-white [overflow-wrap:anywhere] lg:max-h-none lg:w-[360px] lg:border-l lg:border-t-0">
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
              <MessageSquare size={14} className="text-slate-500" />
              <span className="text-lb-sm font-bold text-slate-700">Comentarios de la V{doc.version}</span>
              <div className="flex-1" />
              <button
                onClick={() => setOnlyOpen((value) => !value)}
                className={`rounded-full border px-2.5 py-0.5 text-lb-xs font-semibold ${onlyOpen ? 'border-amber-500 bg-amber-500 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
              >
                {openHere} abierto(s)
              </button>
            </div>

            {mayFix && fixable.length > 0 && (
              <div className="flex items-center gap-2 border-b border-slate-100 bg-lb-accent-50/60 px-3 py-2">
                <span className="min-w-0 flex-1 text-lb-xs leading-snug text-slate-600">El asistente propone los ajustes en el editor y tú decides.</span>
                <button
                  onClick={() => fixWithAi(fixable)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-lb-accent-600 px-2.5 py-1.5 text-lb-xs font-bold text-white hover:bg-lb-accent-500"
                >
                  <Sparkles size={12} /> {fixable.length === 1 ? 'Atender con el asistente' : `Atender los ${fixable.length} con el asistente`}
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {shown.length === 0 && carried.length === 0 && verdicts.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-lb-sm leading-relaxed text-slate-500">
                  {onlyOpen ? 'No queda ningún hilo abierto en esta versión.' : (
                    <>Nadie ha comentado esta versión. Con <b className="text-slate-600">Señalar y comentar</b> se marca el punto exacto del documento.</>
                  )}
                </div>
              )}
              {verdicts.map((row) => (
                <div key={row.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <VerdictBadge verdict={row.verdict!} />
                    <span className="text-lb-xs font-semibold text-slate-700">{row.authorName}{row.guest?.org ? ` · ${row.guest.org}` : ''}</span>
                    <span className="text-lb-2xs text-slate-500">{timeAgo(row.createdAt)}</span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-lb-sm leading-relaxed text-slate-600">{row.body}</p>
                </div>
              ))}
              {carried.length > 0 && !onlyOpen && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-2.5">
                  <div className="mb-2 px-0.5 text-lb-xs font-bold text-amber-900">
                    Sin atender de versiones anteriores · {carried.length}
                    <span className="block font-normal text-amber-800/80">Se abrieron antes de la V{doc.version}. Si esta versión ya los resuelve, dalos por atendidos.</span>
                  </div>
                  <div className="space-y-2">{carried.map((root) => renderThread(root))}</div>
                </div>
              )}
              {shown.map((root) => renderThread(root))}
            </div>

            {mayComment && isLive && (
              <div className="border-t border-slate-100 p-3">
                <MentionField
                  multiline
                  team={team}
                  value={general}
                  onChange={setGeneral}
                  onSubmit={() => void comment('general', general)}
                  placeholder={`Comentario general sobre ${spec.label.toLowerCase()}… (@ para mencionar)`}
                  className="w-full resize-none rounded-lg border border-slate-300 px-2.5 py-1.5 text-lb-sm focus:border-lb-accent-500 focus:outline-none"
                />
                <button
                  onClick={() => comment('general', general)}
                  disabled={busy === 'general' || !general.trim()}
                  className="mt-1.5 rounded-lg bg-lb-accent-600 px-3 py-1.5 text-lb-sm font-bold text-white disabled:opacity-40"
                >
                  Comentar
                </button>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
