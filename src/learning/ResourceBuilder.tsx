/**
 * Learning Builder — builder de un recurso: los insumos y el asistente a la
 * izquierda, el guion vivo a la derecha (edición, vista previa, revisión y
 * entrega). Misma disposición que el builder del Cotizador, porque es el mismo
 * gesto de trabajo: conversar con la IA mientras la pieza se arma al lado.
 *
 * Lo que se ve depende del rol en el workspace: un invitado solo recibe la
 * vista previa de lo publicado, y la API aplica la misma regla.
 *
 * Este archivo guarda el estado y las acciones del recurso; lo que se pinta
 * vive en ./builder (cabecera, etapas, asistente, revisión y entrega).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Eye, FileText, History, MessageSquare, Package, PenLine, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react'
import { useDialogs } from '../cotizador/ui/dialogs'
import type { LbIssue } from './lib/blocks'
import {
  LB_STAT_LABELS, aiWritesFor, contentStats, deliveryIssues, familyOf, servesOriginal, validateResourceContent, type LbResourceContent,
} from './lib/content'
import { pendingPages, type LbFinal } from './lib/final'
import type { LbInteractiveContent } from './lib/interactive'
import type { LbMirrorContent } from './lib/mirror'
import type { LbPodcastContent } from './lib/podcast'
import type { LbRouteContent } from './lib/route'
import type { LbVideoContent } from './lib/video'
import { scriptDoc } from './lib/video-script'
import type { LbContent } from './lib/blocks'
import type { LbDirectives } from './lib/directives'
import { can, canEditStage, type LbRole } from './lib/roles'
import { kindSpec, LB_STATUS_LABEL, type LbShareMode } from './lib/resources'
import {
  aiJobKey, forgetAiJob, learningApi, readAsDataUrl,
  type ResourceDetail, type SourceRow, type VersionRow,
} from './lib/api'
import { GuionEditor } from './editor/GuionEditor'
import { ProducedEditor } from './editor/ProducedEditor'
import { FinalPanel } from './editor/FinalPanel'
import { MirrorEditor } from './editor/MirrorEditor'
import { PodcastEditor } from './editor/PodcastEditor'
import { RouteEditor } from './editor/RouteEditor'
import { SceneEditor } from './editor/SceneEditor'
import { VideoEditor } from './editor/VideoEditor'
import { VideoWorkspace } from './editor/VideoStudio'
import { CommentsPanel } from './CommentsPanel'
import type { AiPieceChange, CommentRow, StagesPayload } from './lib/api'
import type { PieceAssist } from './editor/PackagePanel'
import { StagePanel } from './editor/StagePanel'
import type { TeamMember } from './CommentBits'
import { StageWriter } from './editor/StageWriter'
import { createImage, ResourceIdContext, type ImageChoice } from './editor/ImageUpload'
import { AssistContext } from './editor/LiveAssist'
import { UnsavedDialog } from './builder/UnsavedDialog'
import { useTrail } from './builder/useTrail'
import type { WriterGuard } from './editor/StageWriter'
import { ActivityView } from './builder/ActivityView'
import { usePoll } from './lib/usePoll'
import { LB_STAGE_KEYS, LB_STAGE_SPECS, currentFlowStage, stageFormatOf, stageOfAnchor, type LbDocStage, type LbStageKey, type LbStageStatus } from './lib/stages'
import { StageStatusBar } from './builder/StageStatusBar'
import { stageRow, type ReadinessRow } from './lib/readiness'
import { BuilderHeader, type BuilderLayout } from './builder/BuilderHeader'
import { StageBar, type StageStatus } from './builder/StageBar'
import { flowState } from './lib/flow'
import { AssistantColumn, type AiEntry } from './builder/AssistantColumn'
import { ReviewView, issueKey, type AiFixState } from './builder/ReviewView'
import { aiFixFor, altFromBrief, fixInstruction, withMedia } from './lib/issue-fix'
import { DeliveryView } from './builder/DeliveryView'
import { ImageChooser, type ImageRequest } from './editor/ImageChooser'
import { PendingKindView } from './builder/PendingKindView'
import { BuilderSkeleton, Notice, Segmented, Tabs, type TabItem } from './ui'
import { useFillHeight } from './lib/useFillHeight'

/**
 * La vista previa ocupa justo lo que queda de pantalla. Restarle una altura
 * fija a ojo dejaba un hueco o dos barras de desplazamiento según cuántas
 * barras hubiera encima, que cambian con el rol y la etapa.
 */
function PreviewFrame({ src }: { src: string }) {
  const fill = useFillHeight<HTMLIFrameElement>(420, 0)
  return <iframe ref={fill.ref} style={fill.style} src={src} title="Vista previa del recurso" className="block min-h-[420px] w-full border-0 bg-white" />
}

/** Qué trae una propuesta sobre la pieza, en una frase: «3 textos, 1 bloque nuevo». */
function describePiece(changes: AiPieceChange[]): string {
  const count = (op: AiPieceChange['op']) => changes.filter((change) => change.op === op).length
  const parts = [
    count('text') ? `${count('text')} texto(s) retocados` : '',
    count('insert') ? `${count('insert')} bloque(s) nuevos` : '',
    count('remove') ? `${count('remove')} bloque(s) que se quitan` : '',
  ].filter(Boolean)
  return parts.join(', ')
}

/**
 * 'texto' y 'documento' son las etapas 1 y 2 (el texto plano y el guion, como
 * documentos). 'guion' es el editor en línea: conserva el nombre de cuando el
 * guion se escribía aquí, pero en pantalla ya es el «Recurso producido».
 */
// 'vista-producido' es la vista previa de la etapa 3 para quien no produce; 'vista', la de la entrega.
// Son dos pestañas y no una porque la etapa abierta se deduce de la pestaña.
type Tab = 'texto' | 'texto-escribir' | 'documento' | 'documento-escribir' | 'guion' | 'final' | 'ficha' | 'vista-producido' | 'vista' | 'comentarios' | 'actividad' | 'revision' | 'entrega'
type Layout = BuilderLayout

const LAYOUT_KEY = 'learning:layout'
const AUTOSAVE_MS = 1200
const SOURCE_MAX_BYTES = 3.5 * 1024 * 1024

const readLayout = (): Layout => {
  try {
    const value = localStorage.getItem(LAYOUT_KEY)
    return value === 'chat' || value === 'panel' ? value : 'both'
  } catch { return 'both' }
}

function useDesktop() {
  const query = '(min-width: 1024px)'
  const [desktop, setDesktop] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(query).matches : true))
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setDesktop(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return desktop
}

export function ResourceBuilder() {
  const { workspaceCode = '', resourceCode = '' } = useParams()
  // La URL trae el código legible; el id interno llega con el recurso.
  const [resourceId, setResourceId] = useState('')
  const navigate = useNavigate()
  const desktop = useDesktop()
  const { confirm, dialogs } = useDialogs()

  const [resource, setResource] = useState<ResourceDetail | null>(null)
  const [workspaceName, setWorkspaceName] = useState('')
  const [directives, setDirectives] = useState<LbDirectives | null>(null)
  const [role, setRole] = useState<LbRole | null>(null)
  const [content, setContent] = useState<LbResourceContent | null>(null)
  const [final, setFinal] = useState<LbFinal | null>(null)
  const [issues, setIssues] = useState<LbIssue[]>([])
  const [sources, setSources] = useState<SourceRow[]>([])
  const [versions, setVersions] = useState<VersionRow[]>([])
  const [shareCode, setShareCode] = useState<string | null>(null)
  const [reviewToken, setReviewToken] = useState<string | null>(null)
  const [comments, setComments] = useState<CommentRow[]>([])
  /** Etapas 1 y 2: el texto plano y el guion, con sus versiones. */
  const [stages, setStages] = useState<StagesPayload | null>(null)
  const [focusAnchor, setFocusAnchor] = useState('')
  /** El equipo del workspace: a quién se puede mencionar o asignar un hilo. */
  const [team, setTeam] = useState<TeamMember[]>([])
  /** El curso y el programa con planeación de los que parte el recurso. */
  const [planningContext, setPlanningContext] = useState<Array<{ folderId: string; name: string; type: string }>>([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState('')
  const [tab, setTab] = useState<Tab>('guion')
  const [layout, setLayout] = useState<Layout>(readLayout)
  const [mobilePane, setMobilePane] = useState<'chat' | 'panel'>('panel')
  const [previewNonce, setPreviewNonce] = useState(0)

  const [instruction, setInstruction] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiWait, setAiWait] = useState<'' | 'QUEUED' | 'RUNNING'>('')
  const [aiLog, setAiLog] = useState<AiEntry[]>([])
  const [proposal, setProposal] = useState<LbResourceContent | null>(null)
  /** Por aquí el asistente lee y retoca la pieza producida que está abierta. */
  const pieceAssist = useRef<PieceAssist | null>(null)
  /** Los retoques que el asistente propone sobre una página de la pieza. */
  const [pieceProposal, setPieceProposal] = useState<{ page: string; changes: AiPieceChange[] } | null>(null)

  const dirty = useRef(false)
  const timer = useRef<number | null>(null)
  /** La huella del contenido guardado del que parte lo que se edita aquí. */
  const rev = useRef('')
  /** Otra persona guardó antes: se deja de guardar hasta que quien edita decida. */
  const [conflict, setConflict] = useState('')
  const conflicted = useRef(false)
  /** El contenido cambió por debajo y aquí no hay nada sin guardar: se ofrece verlo. */
  const [stale, setStale] = useState(false)
  /** Publicado y con cambios que el enlace público todavía no enseña. */
  const [pendingPublish, setPendingPublish] = useState(false)
  /** Lo último que se hizo con esos cambios, para confirmarlo en pantalla. */
  const [publishNote, setPublishNote] = useState<'' | 'updated' | 'discarded'>('')
  /** Al descartar, el editor se vuelve a montar con el contenido publicado. */
  const [editorNonce, setEditorNonce] = useState(0)

  const editable = can(role, 'resource.edit')
  // El recurso producido —sus editores, la pieza final y el asistente— es del
  // gestor y del diseñador gráfico; el autor y el diseñador instruccional
  // escriben la Escritura y el Guion (src/learning/lib/roles.ts).
  const editProduced = canEditStage(role, 'producido')
  const maySeeComments = can(role, 'comment.view')

  const loadComments = useCallback(async (id: string) => {
    if (!id) return
    try {
      const payload = await learningApi.comments.list(id)
      setComments(payload.comments || [])
    } catch {
      // La revisión es accesoria: si falla, el builder sigue funcionando.
    }
  }, [])

  /** Recarga los hilos del recurso ya abierto; la usa el panel de revisión. */
  const reloadComments = useCallback(() => loadComments(resourceId), [loadComments, resourceId])

  const load = useCallback(async () => {
    try {
      const payload = await learningApi.resources.get(resourceCode)
      setResourceId(payload.resource.id)
      setResource(payload.resource)
      setWorkspaceName(payload.workspace.name)
      setDirectives(payload.directives)
      setRole(payload.role)
      setContent(payload.resource.content)
      resetTrail(payload.resource.content)
      rev.current = payload.contentRev || ''
      conflicted.current = false
      dirty.current = false
      setConflict('')
      setStale(false)
      setFinal(payload.resource.final ?? null)
      setPendingPublish(!!payload.pendingPublish)
      setIssues(payload.issues || [])
      setShareCode(payload.shareCode)
      setReviewToken(payload.reviewToken ?? null)
      setPlanningContext(payload.planning ?? [])
      const kind = kindSpec(payload.resource.kind)
      const ready = kind.available !== false
      // Cada rol abre el recurso por la etapa que le toca escribir.
      const writesProduced = canEditStage(payload.role, 'producido')
      if (!writesProduced && canEditStage(payload.role, 'guion')) setTab('documento')
      else if (!ready) setTab(kind.draftable && payload.resource.final && writesProduced ? 'final' : 'ficha')
      // Un recurso ya producido se abre por lo producido: su pieza, lista para
      // verla y retocarla, y no por el editor de bloques que quedó detrás.
      else if (writesProduced && payload.resource.final && familyOf(payload.resource.kind) !== 'mirror') setTab('final')
      else if (!writesProduced) setTab(can(payload.role, 'comment.view') ? 'comentarios' : 'vista')
      // Quien no produce y abre un tipo sin editor propio ve la pieza, si ya la hay, y no una ficha.
      if (!ready && !writesProduced && kind.draftable && payload.resource.final) setTab('vista')
      if (can(payload.role, 'sources.manage')) {
        const sourcesPayload = await learningApi.sources.list(payload.resource.id)
        setSources(sourcesPayload.sources || [])
      }
      if (can(payload.role, 'comment.view')) {
        await loadComments(payload.resource.id)
        // Accesorio: si falla, se comenta igual, solo que sin mencionar ni asignar.
        learningApi.workspaces.team(payload.resource.workspaceId)
          .then((result) => setTeam((result.members || []).filter((member) => member.role !== 'GUEST').map((member) => ({ userId: member.userId, displayName: member.displayName, role: member.role }))))
          .catch(() => setTeam([]))
      }
      // Las etapas de documento son accesorias al abrir: si fallan, el builder sigue.
      const stagesPayload = await learningApi.stages.list(payload.resource.id).catch(() => null)
      setStages(stagesPayload)
      // Si el recurso lleva flujo de etapas, se abre por la etapa en la que va
      // —la primera sin aprobar— y no siempre por la misma: el auditor llega
      // al documento que hay que revisar, y el gestor, a lo que espera su visto bueno.
      const statuses = Object.fromEntries(
        Object.entries(stagesPayload?.progress || {}).map(([key, value]) => [key, value?.status])
      ) as Partial<Record<LbStageKey, LbStageStatus>>
      if (payload.role !== 'GUEST' && Object.values(statuses).some(Boolean)) {
        const hasTexto = !!stagesPayload?.stages.find((row) => row.stage === 'TEXTO')?.docs.length
        const flow = currentFlowStage(statuses, !hasTexto)
        if (flow === 'texto') setTab('texto')
        else if (flow === 'guion') setTab('documento')
        else if (flow === 'entregado' && ready) {
          setTab(can(payload.role, 'resource.edit') ? 'entrega' : can(payload.role, 'comment.view') ? 'comentarios' : 'vista')
          // La entrega enseña el historial del contenido: se trae ya, que aquí no pasó por la pestaña.
          if (can(payload.role, 'resource.edit')) {
            void learningApi.resources.versions(payload.resource.id).then((result) => setVersions(result.versions || [])).catch(() => undefined)
          }
        }
      }
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [resourceCode, loadComments])
  useEffect(() => { void load() }, [load])

  useEffect(() => { try { localStorage.setItem(LAYOUT_KEY, layout) } catch { /* sin persistencia */ } }, [layout])

  /**
   * La pieza final se guarda aparte del guion. Son dos cosas distintas —el
   * original entregado y el texto que lo describe— y mezclarlas haría que
   * corregir una palabra sobre el HTML reescribiera el guion entero.
   */
  const saveFinal = useCallback(
    async (next: LbFinal | null): Promise<boolean> => {
      setFinal(next)
      setSaving('saving')
      try {
        await learningApi.resources.update(resourceId, { final: next })
        setSaving('saved')
        setPreviewNonce((value) => value + 1)
        window.setTimeout(() => setSaving((state) => (state === 'saved' ? 'idle' : state)), 2000)
        return true
      } catch (e: any) {
        setError(e.message)
        setSaving('idle')
        return false
      }
    },
    [resourceId]
  )

  const save = useCallback(
    async (next: LbResourceContent) => {
      setSaving('saving')
      try {
        if (conflicted.current) { setSaving('idle'); return }
        const payload = await learningApi.resources.update(resourceId, { content: next, baseContentRev: rev.current || undefined })
        if (payload.contentRev) rev.current = payload.contentRev
        if (payload.pendingPublish !== undefined) { setPendingPublish(payload.pendingPublish); if (payload.pendingPublish) setPublishNote('') }
        setStale(false)
        setIssues(payload.issues || [])
        setResource((prev) => (prev ? { ...prev, ...payload.resource, content: next } : prev))
        setSaving('saved')
        setPreviewNonce((value) => value + 1)
        dirty.current = false
        window.setTimeout(() => setSaving((state) => (state === 'saved' ? 'idle' : state)), 2000)
      } catch (e: any) {
        // Un conflicto no es un error que se cierra: se queda a la vista y
        // no se vuelve a intentar guardar encima de lo de la otra persona.
        if (e.conflict) {
          conflicted.current = true
          if (timer.current) window.clearTimeout(timer.current)
          setConflict(e.message)
        } else setError(e.message)
        setSaving('idle')
      }
    },
    [resourceId]
  )

  // El contenido de este instante, para lo que termina después de haberlo pedido.
  const latest = useRef<LbResourceContent | null>(null)
  latest.current = content

  /** El guion se guarda solo: se acumulan las pulsaciones y se envía una vez. */
  const applyContent = useCallback(
    (next: LbResourceContent) => {
      latest.current = next
      setContent(next)
      dirty.current = true
      if (directives && resource) setIssues(validateResourceContent(resource.kind, next, directives))
      if (timer.current) window.clearTimeout(timer.current)
      if (!conflicted.current) timer.current = window.setTimeout(() => void save(next), AUTOSAVE_MS)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [directives, resource?.kind, save]
  )

  /** Deshacer y rehacer lo editado en el recurso producido; cada paso se guarda solo, como cualquier cambio. */
  const history = useTrail<LbResourceContent>(applyContent, tab === 'guion' && editProduced)
  const onContentChange = history.record
  const updateVideo = (change: (now: LbVideoContent) => LbVideoContent) => {
    if (latest.current) onContentChange(change(latest.current as LbVideoContent))
  }
  const resetTrail = history.reset

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  /**
   * Lo que hacen los demás se ve sin recargar: cada medio minuto se traen los
   * comentarios y el estado de las etapas, y se comprueba si alguien guardó el
   * contenido. Si aquí no hay nada sin guardar, se ofrece ver lo nuevo; si lo
   * hay, el guardado siguiente es el que avisa del cruce.
   */
  usePoll(async () => {
    if (!resourceId || !role || role === 'GUEST') return
    if (maySeeComments) void loadComments(resourceId)
    try {
      const [fresh, head] = await Promise.all([learningApi.stages.list(resourceId), learningApi.resources.rev(resourceId)])
      setStages((prev) => (JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh))
      setResource((prev) => (prev && prev.status !== head.status ? { ...prev, status: head.status } : prev))
      // Otra persona, u otra pestaña, dejó cambios sin publicar o actualizó la publicación.
      if (head.pendingPublish !== undefined && !dirty.current) setPendingPublish(head.pendingPublish)
      if (rev.current && head.contentRev !== rev.current && !dirty.current && saving !== 'saving') setStale(true)
    } catch {
      // Sin red un momento: se vuelve a intentar en el siguiente turno.
    }
  }, 30_000, !!resourceId)

  const flush = useCallback(async () => {
    if (!dirty.current || !content) return
    if (timer.current) window.clearTimeout(timer.current)
    await save(content)
  }, [content, save])

  /**
   * Deja el recurso listo para descargarse: guarda lo pendiente, ofrece
   * confirmar los cambios de la pieza que aún son borrador y pone al día los
   * PDF que la acompañan. Devuelve false si no se debe descargar todavía.
   */
  const prepareDownload = async (href: string): Promise<boolean> => {
    await flush()
    if (dirty.current) { setError('No se pudo guardar lo último que escribiste, así que no se descargó. Inténtalo de nuevo.'); return false }
    if (!/format=(html|scorm)/.test(href)) return true
    if (final?.draft && final.deliver && pendingPages(final) > 0) {
      const ok = await confirm(
        resource?.status === 'PUBLISHED'
          ? 'Hay cambios en «Recurso producido» que no has confirmado y la descarga solo lleva los confirmados.\n\nComo el recurso está publicado, al confirmarlos también se actualiza la publicación.'
          : 'Hay cambios en «Recurso producido» que no has confirmado y la descarga solo lleva los confirmados.',
        { title: 'Confirmar los cambios y descargar', okLabel: 'Confirmar y descargar' }
      )
      if (!ok) return false
      const { draft, ...rest } = final
      if (!(await saveFinal({ ...rest, patches: draft }))) return false
    }
    try {
      const stale = (await learningApi.piecePdfs(resourceId)).filter((row) => !row.updated)
      if (!stale.length) return true
      return await confirm(
        `${stale.map((row) => `«${row.path}»`).join(', ')} no dice lo mismo que la página: trae otro contenido, así que no se puede generar desde aquí y va como se entregó. La página sí lleva tus cambios.\n\nSi ese PDF también hay que corregirlo, sube el paquete con el PDF nuevo.`,
        { title: 'Hay un PDF que no sale de esta página', okLabel: 'Descargar de todos modos' }
      )
    } catch {
      return confirm(
        'No se pudo comprobar que el PDF que acompaña a la pieza lleve tus últimos cambios. Puedes intentarlo de nuevo en un momento.',
        { title: 'El PDF no se pudo actualizar', okLabel: 'Descargar de todos modos' }
      )
    }
  }

  /**
   * Antes de salir de donde se edita —otra pestaña, otra etapa, otra página—
   * con algo sin guardar, se pregunta. Lo pendiente puede ser el contenido del
   * recurso o el borrador del documento que se está escribiendo.
   */
  const writerGuard = useRef<WriterGuard | null>(null)
  const [leaving, setLeaving] = useState<null | { go: () => void; saving: boolean; error: string }>(null)
  const hasPending = () => dirty.current || !!writerGuard.current?.pending()
  const leave = (go: () => void) => {
    if (!hasPending()) { go(); return }
    setLeaving({ go, saving: false, error: '' })
  }
  const leaveRef = useRef(leave)
  leaveRef.current = leave
  const saveAndLeave = async () => {
    if (!leaving) return
    setLeaving({ ...leaving, saving: true, error: '' })
    await flush()
    await writerGuard.current?.save()
    // Un instante para que el editor refleje su estado ya guardado.
    await new Promise((resolve) => window.setTimeout(resolve, 60))
    if (hasPending()) {
      setLeaving({ ...leaving, saving: false, error: 'No se pudieron guardar los cambios. Revisa el aviso de la página y vuelve a intentarlo, o sal sin guardar.' })
      return
    }
    setLeaving(null)
    leaving.go()
  }
  const discardAndLeave = () => {
    if (!leaving) return
    if (timer.current) window.clearTimeout(timer.current)
    dirty.current = false
    writerGuard.current?.discard()
    setLeaving(null)
    leaving.go()
  }
  // Los enlaces de la página (volver a la biblioteca, una novedad) también salen del editor.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link || link.target === '_blank' || link.hasAttribute('download') || link.origin !== window.location.origin) return
      if (!(dirty.current || writerGuard.current?.pending())) return
      event.preventDefault()
      event.stopPropagation()
      const to = link.pathname + link.search + link.hash
      leaveRef.current(() => navigate(to))
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [navigate])

  // Los hilos del texto plano y del guion se leen en su etapa; los demás son
  // del recurso producido y entregado, y van a la pestaña de comentarios.
  const resourceComments = useMemo(() => comments.filter((comment) => !stageOfAnchor(comment.anchor)), [comments])
  const stageComments = useCallback(
    (stage: LbDocStage) => comments.filter((comment) => stageOfAnchor(comment.anchor) === stage),
    [comments]
  )
  const openThreads = useMemo(
    () => resourceComments.filter((comment) => !comment.parentId && comment.status === 'OPEN').length,
    [resourceComments]
  )
  /** Cuántos hilos tiene cada pieza, para pintar el globo junto al bloque. */
  const commentsByAnchor = useMemo(() => {
    const map = new Map<string, { total: number; open: number }>()
    for (const comment of resourceComments) {
      if (comment.parentId) continue
      const entry = map.get(comment.anchor) || { total: 0, open: 0 }
      entry.total += 1
      if (comment.status === 'OPEN') entry.open += 1
      map.set(comment.anchor, entry)
    }
    return map
  }, [resourceComments])

  const errors = useMemo(() => issues.filter((issue) => issue.level === 'error'), [issues])
  /**
   * Lo que de verdad impide entregar. Cuando el recurso entrega su pieza
   * original, lo que le falte al editor de bloques no la detiene: se sigue
   * viendo en Revisión, pero no se anuncia en la cabecera ni frena la descarga.
   */
  const blocking = useMemo(
    () => (resource && directives && content
      ? deliveryIssues(resource.kind, content, final, directives).filter((issue) => issue.level === 'error')
      : []),
    [resource, directives, content, final]
  )
  const warnings = useMemo(() => issues.filter((issue) => issue.level === 'warning'), [issues])
  const published = resource?.status === 'PUBLISHED'
  const publicUrl = resource ? `${window.location.origin}${learningApi.publicUrl(resource.publicId)}` : ''
  const reviewUrl = reviewToken ? `${window.location.origin}/revision/${reviewToken}` : ''

  const copy = (value: string, key: string) => {
    void navigator.clipboard.writeText(value)
    setCopied(key)
    window.setTimeout(() => setCopied(''), 1600)
  }

  // ── Acciones ──
  const togglePublish = async () => {
    if (!resource) return
    await flush()
    setBusy('publish'); setError('')
    try {
      const payload = published
        ? await learningApi.resources.unpublish(resource.id)
        : await learningApi.resources.publish(resource.id)
      setResource((prev) => (prev ? { ...prev, ...payload.resource } : prev))
      if (payload.issues) setIssues(payload.issues)
      // Publicar o retirar deja el enlace igual que el contenido: nada pendiente.
      setPendingPublish(false); setPublishNote('')
    } catch (e: any) {
      setError(e.message)
      if (e.issues) { setIssues(e.issues); setTab('revision') }
    } finally { setBusy('') }
  }

  /** Lleva al enlace público lo editado desde que se publicó, previa confirmación. */
  const updatePublication = async () => {
    if (!resource) return
    const ok = await confirm(
      `¿Actualizar la publicación de «${resource.title}»?\n\nQuien tenga el enlace o el incrustado pasará a ver los cambios que hiciste desde que se publicó.`,
      { title: 'Actualizar la publicación', okLabel: 'Actualizar la publicación' }
    )
    if (!ok) return
    await flush()
    setBusy('republish'); setError('')
    try {
      const payload = await learningApi.resources.republish(resource.id)
      setResource((prev) => (prev ? { ...prev, ...payload.resource } : prev))
      setPendingPublish(false); setPublishNote('updated')
    } catch (e: any) {
      setError(e.message)
      if (e.issues) { setIssues(e.issues); setTab('revision') }
    } finally { setBusy('') }
  }

  /** Descarta lo editado desde que se publicó: el contenido vuelve a ser el publicado. */
  const discardUnpublished = async () => {
    if (!resource) return
    const ok = await confirm(
      'Se descartan los cambios hechos desde que se publicó y el recurso vuelve a como está publicado.\n\nAntes se guarda una versión, así que se pueden recuperar desde el historial de la entrega.',
      { title: 'Descartar los cambios sin publicar', okLabel: 'Descartar', danger: true }
    )
    if (!ok) return
    if (timer.current) window.clearTimeout(timer.current)
    dirty.current = false
    setBusy('republish'); setError('')
    try {
      const payload = await learningApi.resources.revertPublished(resource.id)
      setContent(payload.content)
      resetTrail(payload.content)
      if (payload.contentRev) rev.current = payload.contentRev
      setIssues(payload.issues || [])
      setPreviewNonce((value) => value + 1)
      setEditorNonce((value) => value + 1)
      setPendingPublish(false); setPublishNote('discarded')
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const setShare = async (mode: LbShareMode, options: { embedEnabled?: boolean; rotateCode?: boolean } = {}) => {
    if (!resource) return
    if (options.rotateCode) {
      const ok = await confirm(
        '¿Generar otro código de acceso?\n\nEl código actual deja de servir: quien ya lo tenga necesitará el nuevo para entrar.',
        { title: 'Generar otro código', okLabel: 'Generar otro', danger: true }
      )
      if (!ok) return
    }
    setBusy('share'); setError('')
    try {
      const payload = await learningApi.resources.share(resource.id, {
        mode,
        embedEnabled: options.embedEnabled ?? resource.embedEnabled,
        rotateCode: options.rotateCode,
      })
      setResource((prev) => (prev ? { ...prev, ...payload.resource } : prev))
      setShareCode(payload.shareCode)
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const setReview = async (enabled: boolean, rotate = false) => {
    if (!resource) return
    if (rotate) {
      const ok = await confirm(
        '¿Generar otro enlace de revisión?\n\nEl enlace actual deja de funcionar para todos los que ya lo recibieron, y tendrán que identificarse de nuevo con el que les envíes.',
        { title: 'Generar otro enlace', okLabel: 'Generar otro', danger: true }
      )
      if (!ok) return
    }
    setBusy('review'); setError('')
    try {
      const payload = await learningApi.resources.review(resource.id, { enabled, rotate })
      setResource((prev) => (prev ? { ...prev, ...payload.resource } : prev))
      setReviewToken(payload.reviewToken)
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const duplicate = async () => {
    if (!resource) return
    await flush()
    try {
      const payload = await learningApi.resources.duplicate(resource.id)
      navigate(`/ecosistema/learning/${payload.resource.workspaceCode}/${payload.resource.code}`)
    } catch (e: any) { setError(e.message) }
  }

  const archive = async () => {
    if (!resource) return
    // Archivar apaga el enlace público: quien ya lo tenga deja de poder abrirlo.
    if (resource.status !== 'ARCHIVED' && resource.shareMode !== 'OFF') {
      const ok = await confirm(
        `¿Archivar «${resource.title}»?\n\nSu enlace público dejará de abrir. Al reactivarlo vuelve como borrador y habrá que publicarlo y compartirlo otra vez.`,
        { title: 'Archivar', okLabel: 'Archivar', danger: true }
      )
      if (!ok) return
    }
    try {
      const payload = await learningApi.resources.archive(resource.id)
      setResource((prev) => (prev ? { ...prev, ...payload.resource } : prev))
    } catch (e: any) { setError(e.message) }
  }

  const remove = async () => {
    if (!resource) return
    const ok = await confirm(
      `¿Mover «${resource.title}» a la papelera?\n\nDeja de verse en la biblioteca, en su enlace público y en la revisión. Podrás restaurarlo desde la Papelera durante 30 días; después se borra del todo.`,
      { title: 'Mover a la papelera', okLabel: 'Mover a la papelera', danger: true }
    )
    if (!ok) return
    try {
      await learningApi.resources.remove(resource.id)
      navigate(`/ecosistema/learning/${workspaceCode}${resource.folderId ? `?carpeta=${encodeURIComponent(resource.folderId)}` : ''}`)
    } catch (e: any) { setError(e.message) }
  }

  const loadVersions = async () => {
    try {
      const payload = await learningApi.resources.versions(resourceId)
      setVersions(payload.versions || [])
    } catch (e: any) { setError(e.message) }
  }

  const restore = async (versionId: string) => {
    const ok = await confirm('¿Restaurar esta versión?\n\nEl contenido actual se guarda antes, así que puedes volver.')
    if (!ok) return
    try {
      const payload = await learningApi.resources.restore(resourceId, versionId)
      setContent(payload.content)
      resetTrail(payload.content)
      if (payload.contentRev) rev.current = payload.contentRev
      setIssues(payload.issues || [])
      setPreviewNonce((value) => value + 1)
    } catch (e: any) { setError(e.message) }
  }

  // ── Insumos ──
  const uploadSource = async (file: File) => {
    if (file.size > SOURCE_MAX_BYTES) { setError(`«${file.name}» supera 3,5 MB`); return }
    setBusy('source'); setError('')
    try {
      const base64 = await readAsDataUrl(file)
      const payload = await learningApi.sources.upload(resourceId, { fileBase64: base64, fileName: file.name, mimeType: file.type })
      setSources((prev) => [payload.source, ...prev])
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const removeSource = async (id: string) => {
    const name = sources.find((source) => source.id === id)?.name || 'este insumo'
    const ok = await confirm(`¿Quitar el insumo «${name}»?\n\nEl asistente dejará de tenerlo en cuenta al producir y al escribir.`, { okLabel: 'Quitar', danger: true })
    if (!ok) return
    try {
      await learningApi.sources.remove(resourceId, id)
      setSources((prev) => prev.filter((source) => source.id !== id))
    } catch (e: any) { setError(e.message) }
  }

  // ── IA ──
  /** Si hay Guion del que producir: el asistente lo toma como fuente principal. */
  const hasGuion = !!stages?.stages.find((row) => row.stage === 'GUION')?.docs.length

  /** Un ajuste sobre la pieza producida: el asistente ve la página abierta y propone retoques. */
  const askPiece = async () => {
    const asked = instruction.trim()
    if (!asked || aiBusy) return
    setAiLog((prev) => [...prev, { role: 'user', text: asked }])
    setInstruction('')
    setAiBusy(true); setError('')
    try {
      const outline = await pieceAssist.current?.outline()
      if (!outline || !outline.rows.length) throw new Error('No pude leer la página abierta. Espera a que termine de cargar y vuelve a pedirlo.')
      const payload = await learningApi.ai.piece(resourceId, asked, outline.rows, setAiWait)
      const changes = payload.changes || []
      if (!changes.length) {
        setAiLog((prev) => [...prev, { role: 'assistant', text: payload.summary || 'No encontré qué cambiar con esa indicación. Dímelo de otra forma.' }])
        return
      }
      setPieceProposal({ page: outline.page, changes })
      setAiLog((prev) => [...prev, { role: 'assistant', text: `${payload.summary ? `${payload.summary} ` : ''}Propuesta lista: ${describePiece(changes)}. Revísala y decide si la aplicas.` }])
    } catch (e: any) {
      setAiLog((prev) => [...prev, { role: 'assistant', text: `No pude completarlo: ${e.message}` }])
    } finally { setAiBusy(false); setAiWait('') }
  }

  const applyPiece = () => {
    if (!pieceProposal) return
    const done = pieceAssist.current?.apply(pieceProposal.page, pieceProposal.changes) || 0
    setAiLog((prev) => [...prev, {
      role: 'assistant',
      text: done
        ? `Hecho: ${done} retoque(s) aplicados a la pieza. Si algo no te convence, «Deshacer» lo revierte.`
        : 'No pude aplicarla: la página abierta ya no es la de la propuesta. Vuelve a esa página y pídemelo de nuevo.',
    }])
    setPieceProposal(null)
  }

  /**
   * Corregir con IA lo que señalan las directivas. Cada cosa por su camino:
   * las imágenes que faltan se dibujan y se ponen en su sitio, los textos
   * alternativos ya están escritos y solo hay que ponerlos, y lo que pide
   * reescribir vuelve como una propuesta que se acepta o se descarta.
   */
  const [fix, setFix] = useState<AiFixState | undefined>(undefined)
  // Al cambiar de recurso o salir, lo que llegue tarde ya no se aplica.
  const fixRun = useRef(0)
  useEffect(() => () => { fixRun.current += 1; setFix(undefined) }, [resourceId])
  const mayFix = editProduced && !!role && can(role, 'ai.use') && !final
  const canFix = (issue: LbIssue) => mayFix && !!resource && !!content && !!aiFixFor(resource.kind, content, issue)

  // Con imágenes de por medio se pregunta antes: cada una, dibujo o banco.
  const [choosing, setChoosing] = useState<{ list: LbIssue[]; items: ImageRequest[] } | null>(null)
  const fixIssues = async (list: LbIssue[], choices?: Record<string, ImageChoice>) => {
    if (!resource || !latest.current || !mayFix || fix?.running) return
    setChoosing(null)
    const kind = resource.kind
    const run = (fixRun.current += 1)
    const current = () => fixRun.current === run
    const jobs = list.flatMap((issue) => {
      const how = aiFixFor(kind, latest.current as LbResourceContent, issue)
      return how ? [{ key: issueKey(issue), issue, how }] : []
    })
    const figures = jobs.flatMap((job) => (job.how.kind === 'figure' ? [{ key: job.key, how: job.how }] : []))
    const written = jobs.filter((job) => job.how.kind === 'text')
    if (written.length && aiBusy) { setError('El asistente ya está trabajando en otra petición. Espera a que termine y vuelve a intentarlo.'); return }

    if (figures.length && !choices) {
      setChoosing({ list, items: figures.map(({ key, how }) => ({ key, brief: how.brief })) })
      return
    }
    const patch = (change: (prev: AiFixState) => Partial<AiFixState>) =>
      setFix((prev) => (current() && prev ? { ...prev, ...change(prev) } : prev))
    setError('')
    setFix({ running: true, done: 0, total: figures.length, note: figures.length ? 'Poniendo las imágenes…' : 'Corrigiendo…', active: [], failed: {} })

    for (const { how } of jobs) {
      if (how.kind === 'alt' && latest.current) onContentChange(withMedia(kind, latest.current, how.blockId, { alt: how.alt }))
    }

    // De a dos: es lo que Claude atiende a la vez desde la cola.
    const queue = [...figures]
    const draw = async () => {
      for (let job = queue.shift(); job && current(); job = queue.shift()) {
        const { key, how } = job
        patch((prev) => ({ active: [...prev.active, key] }))
        try {
          const { url, alt } = await createImage(resourceId, how.brief, choices?.[key] || { source: 'draw' })
          if (!current() || !latest.current) return
          onContentChange(withMedia(kind, latest.current, how.blockId, { url, alt: alt || altFromBrief(how.brief) }))
        } catch (e: any) {
          patch((prev) => ({ failed: { ...prev.failed, [key]: e?.message || 'No se pudo crear la imagen' } }))
        }
        patch((prev) => ({ done: prev.done + 1, active: prev.active.filter((row) => row !== key) }))
      }
    }
    await Promise.all([draw(), draw()])
    if (!current()) return

    if (written.length && latest.current) {
      patch(() => ({ note: 'Claude está reescribiendo lo que incumple; te traerá una propuesta…', done: 0, total: 1, active: written.map((job) => job.key) }))
      const ready = await askAi('revise', {
        instruction: fixInstruction(kind, latest.current, written.map((job) => job.issue)),
        label: `Corrige ${written.length === 1 ? 'este hallazgo' : `estos ${written.length} hallazgos`} de las directivas: ${written.map((job) => job.issue.message).join(' ')}`.slice(0, 600),
      })
      if (!current()) return
      if (ready) {
        // La propuesta se acepta o se descarta en la columna del asistente.
        setLayout((prev) => (prev === 'panel' ? 'both' : prev))
        setMobilePane('chat')
      }
    }
    patch(() => ({ running: false, active: [] }))
  }

  const askAi = async (mode: 'draft' | 'revise', given?: { instruction: string; label: string }): Promise<boolean> => {
    if (mode === 'draft' && !sources.length && !hasGuion) { setError('Para producir hace falta el Guion, la Escritura o al menos un insumo'); return false }
    if (mode === 'revise' && !given && !instruction.trim()) return false
    // Lo que se haya puesto hace un instante también tiene que estar guardado: la IA parte de ahí.
    if (dirty.current && latest.current) {
      if (timer.current) window.clearTimeout(timer.current)
      await save(latest.current)
    }
    const asked = given?.instruction || instruction.trim() || (hasGuion ? 'Produce el recurso completo a partir del guion.' : 'Produce el recurso completo a partir de los insumos.')
    setAiLog((prev) => [...prev, { role: 'user', text: given?.label || asked }])
    if (!given) setInstruction('')
    setAiBusy(true); setError('')
    try {
      const payload = mode === 'draft'
        ? await learningApi.ai.draft(resourceId, sources.map((source) => source.id), asked, setAiWait)
        : await learningApi.ai.revise(resourceId, asked, setAiWait)
      setProposal(payload.content)
      // Qué trae, dicho en las unidades de su formato: pantallas y bloques, planos, intervenciones…
      const stats = contentStats(resource?.kind || 'OVA', payload.content)
      const [unit, second] = LB_STAT_LABELS[familyOf(resource?.kind || 'OVA')]
      // Un OVA por lecciones no tiene «pantallas»: se le llama como lo ve quien edita.
      const first = unit === 'pantallas' && (payload.content as any)?.layout !== 'slides' ? 'lecciones' : unit
      setAiLog((prev) => [...prev, {
        role: 'assistant',
        text: `Propuesta lista: ${stats.screens} ${first}${second ? ` y ${stats.pieces} ${second}` : ''}. Revísala y decide si la aplicas.`,
      }])
      return true
    } catch (e: any) {
      setError(e.message)
      setAiLog((prev) => [...prev, { role: 'assistant', text: `No pude completarlo: ${e.message}` }])
      return false
    } finally { setAiBusy(false); setAiWait('') }
  }

  const applyProposal = () => {
    if (!proposal) return
    onContentChange(proposal)
    setProposal(null)
    forgetAiJob(aiJobKey.resource(resourceId))
    setTab('guion')
  }

  const discardProposal = () => {
    setProposal(null)
    forgetAiJob(aiJobKey.resource(resourceId))
  }

  // Si al abrir quedaba un trabajo de la Mac en curso (se recargó la página a
  // mitad), se retoma: su resultado no se pierde.
  const resumed = useRef('')
  useEffect(() => {
    if (!resourceId || !editProduced || resumed.current === resourceId) return
    resumed.current = resourceId
    const pending = learningApi.ai.resume(resourceId, setAiWait)
    if (!pending) return
    setAiBusy(true)
    setTab('guion')
    setAiLog((prev) => [...prev, { role: 'assistant', text: 'Retomo la propuesta que quedó en curso.' }])
    pending
      .then((payload) => {
        setProposal(payload.content)
        setAiLog((prev) => [...prev, { role: 'assistant', text: 'Propuesta lista. Revísala y decide si la aplicas.' }])
      })
      .catch((e: any) => setAiLog((prev) => [...prev, { role: 'assistant', text: `No pude retomarla: ${e.message}` }]))
      .finally(() => { setAiBusy(false); setAiWait('') })
  }, [resourceId, editProduced])

  if (loading) return <BuilderSkeleton />
  if (!resource || !directives || !content || !role) {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50 p-6 text-center">
        <div>
          <div className="text-sm font-semibold text-slate-600">{error || 'No se pudo abrir este recurso.'}</div>
          <Link to={`/ecosistema/learning/${workspaceCode}`} className="mt-3 inline-block text-lb-sm font-bold text-lb-accent-600 hover:underline">
            Volver a la biblioteca
          </Link>
        </div>
      </div>
    )
  }

  const spec = kindSpec(resource.kind)
  // Hay tipos cuyo editor todavía no existe. En vez de abrirles el editor de
  // bloques —que no les corresponde— se muestra su ficha y se dice qué falta.
  const kindReady = spec.available
  // Los tipos que ya se crean sin editor propio (infografía, juego, cuestionario,
  // tarea) se producen adjuntando la pieza; con ella, se ven y se entregan.
  const draftable = !kindReady && !!spec.draftable
  const producible = kindReady || (draftable && !!final)
  // Con la pieza ya producida delante, el asistente trabaja sobre ella: propone
  // retoques de la página abierta. Un video o un audio no tienen página que retocar.
  // Una pieza importada es su propio paquete: se retoca igual.
  const pieceMode = familyOf(resource.kind) === 'mirror'
    ? tab === 'guion' && kindReady && ((content as LbMirrorContent).pages?.length || 0) > 0
    : tab === 'final' && !!final && final.kind !== 'MEDIA' && final.pages.length > 0
  // Sin pieza todavía, produce el recurso desde el guion, en el editor.
  const onEditorStage = !final && (tab === 'guion' || tab === 'revision' || tab === 'final')
  // Dónde está el asistente: junto a lo que se produce. En las demás etapas no tiene qué hacer.
  const assistantHere = editProduced && can(role, 'ai.use') && (pieceMode || (kindReady && onEditorStage && aiWritesFor(resource.kind)))
  const showChat = assistantHere && (desktop ? layout !== 'panel' : mobilePane === 'chat')
  const showPanel = !showChat || (desktop ? layout !== 'chat' : mobilePane === 'panel')
  const toggleColumn = (column: 'chat' | 'panel') => {
    setLayout((prev) => {
      if (prev === 'both') return column === 'chat' ? 'panel' : 'chat'
      return 'both'
    })
  }
  // ── Las cuatro etapas y las pestañas de cada una ──
  const stageState = (stage: LbDocStage) => stages?.stages.find((row) => row.stage === stage)
  // El invitado solo ve el documento de una etapa cuando se publicó.
  const showsDoc = (stage: LbDocStage) => role !== 'GUEST' || (stageState(stage)?.docs.length || 0) > 0
  const T = (key: Tab, label: string, icon: LucideIcon): [Tab, string, LucideIcon] => [key, label, icon]
  const stageTabs: Record<LbStageKey, Array<[Tab, string, LucideIcon]>> = {
    // Quien escribe la etapa tiene además el editor en línea; los demás, sus versiones y comentarios.
    texto: showsDoc('TEXTO')
      ? [T('texto', 'Versiones y comentarios', FileText), ...(canEditStage(role, 'texto') ? [T('texto-escribir', 'Escribir en línea', PenLine)] : [])]
      : [],
    guion: showsDoc('GUION')
      ? [T('documento', 'Versiones y comentarios', FileText), ...(canEditStage(role, 'guion') ? [T('documento-escribir', 'Escribir en línea', PenLine)] : [])]
      : [],
    producido: !kindReady
      ? [
          T('ficha', 'Ficha', FileText),
          ...(draftable && editProduced ? [T('final', final ? 'Recurso producido' : 'Adjuntar la pieza producida', Package)] : []),
        ]
      // Quien no produce ve la pieza tal como va, para leerla y comentarla.
      : !editProduced
      ? (producible ? [T('vista-producido', 'Vista previa', Eye)] : [])
      // La pieza importada no tiene pestaña aparte: su editor ya ES el paquete.
      : familyOf(resource.kind) === 'mirror'
      ? [T('guion', 'Recurso producido', Package), T('revision', 'Directivas', ShieldCheck)]
      // Con la pieza ya producida, todo se edita sobre ella: se ve y se retoca
      // encima del original, a mano o con el asistente. La versión por bloques
      // no se enseña: no es lo que se entrega y editarla no cambiaba la pieza.
      : final
      ? [T('final', 'Recurso producido', Package), T('revision', 'Directivas', ShieldCheck)]
      // Sin pieza todavía, el recurso es lo que se arma en el editor en línea.
      : [T('guion', 'Editor en línea', PenLine), T('final', 'Adjuntar la pieza producida', Package), T('revision', 'Directivas', ShieldCheck)],
    entregado: [
      ...(producible ? [T('vista', 'Vista previa', Eye)] : []),
      ...(maySeeComments ? [T('comentarios', 'Comentarios', MessageSquare)] : []),
      ...(maySeeComments ? [T('actividad', 'Actividad', History)] : []),
      ...(producible && editable ? [T('entrega', 'Entrega', Package)] : []),
    ],
  }
  const currentStage: LbStageKey = LB_STAGE_KEYS.find((key) => stageTabs[key].some(([value]) => value === tab)) || 'producido'
  const tabs = stageTabs[currentStage]
  const openTab = (key: Tab) => {
    if (key === tab) return
    leave(() => {
      setTab(key)
      if (key === 'entrega') void loadVersions()
    })
  }
  const openStage = (key: LbStageKey) => {
    const own = stageTabs[key]
    const first = (key === 'entregado' && own.find(([value]) => value === 'entrega')) || own[0]
    if (first) openTab(first[0])
  }
  /** Lo que dice cada etapa de sí misma en la barra: en qué va. */
  /** En qué va cada etapa: lo que dice su documento o su pieza, y su estado en el flujo. */
  const stageStatus = (key: LbStageKey): StageStatus => {
    const base = baseStageStatus(key)
    const row = stages?.progress?.[key]
    const flow = row?.status
    const mark = { flow, at: row?.statusAt, by: row?.statusByName }
    if (flow === 'APROBADA') return { ...base, ...mark, text: `Aprobada · ${base.text}`, tone: 'live' }
    if (flow === 'EN_REVISION') return { ...base, ...mark, text: `En revisión · ${base.text}` }
    return { ...base, ...mark }
  }
  const baseStageStatus = (key: LbStageKey): StageStatus => {
    const spec = LB_STAGE_SPECS[key]
    if (spec.doc) {
      const state = stageState(spec.doc)
      const version = state?.docs[0]?.version
      const open = stageComments(spec.doc).filter((comment) => !comment.parentId && comment.status === 'OPEN').length
      if (!version) return { text: spec.optional ? 'Opcional · sin documento' : 'Sin documento', tone: 'idle', open }
      return { text: `V${version}${state?.published ? ' · enlace abierto' : ''}`, tone: state?.published ? 'live' : 'done', open }
    }
    if (key === 'producido') {
      return final ? { text: 'Con pieza producida', tone: 'done', open: 0 } : { text: 'En edición', tone: 'idle', open: 0 }
    }
    const delivered = servesOriginal(resource.kind, content, final)
    return {
      text: `${LB_STATUS_LABEL[resource.status]}${delivered && resource.packageVersion ? ` · V${resource.packageVersion}` : ''}`,
      tone: published ? 'live' : delivered ? 'done' : 'idle',
      open: openThreads,
    }
  }

  const setStageStatus = async (key: LbStageKey, status: LbStageStatus) => {
    setBusy('stage-status'); setError('')
    try {
      const payload = await learningApi.stages.setStatus(resource.id, key, status)
      setStages(payload)
      // Aprobar es dar paso: se abre la etapa siguiente.
      const next = LB_STAGE_KEYS[LB_STAGE_KEYS.indexOf(key) + 1]
      if (status === 'APROBADA' && next && stageTabs[next].length) openStage(next)
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  /** El guion de un video que se trabajó directo en los planos: se crea con lo que dicen y se abre para revisarlo. */
  const writeGuionFromShots = async () => {
    // Un borrador empezado no se pisa: se abre.
    const draft = await learningApi.stages.draftGet(resource.id, 'GUION')
    if (draft.doc) { openStage('guion'); return }
    const payload = await learningApi.stages.saveVersion(resource.id, 'GUION', scriptDoc(resource.title, latest.current as LbVideoContent), 'Creado con la locución de los planos del video')
    setStages(payload)
    openStage('guion')
  }

  // ── La entrega: lo que falta y los documentos que viajan con la pieza ──
  const stageOpen = comments.filter((comment) => !comment.parentId && comment.status === 'OPEN').length
  const readiness: ReadinessRow[] = [
    stageRow('texto', stages?.progress?.texto?.status, !!stageState('TEXTO')?.docs.length, () => openStage('texto')),
    stageRow('guion', stages?.progress?.guion?.status, !!stageState('GUION')?.docs.length, () => openStage('guion')),
    stageRow('producido', stages?.progress?.producido?.status, true, () => openStage('producido')),
    {
      key: 'directivas',
      label: 'Directivas',
      detail: blocking.length ? `${blocking.length} punto(s) incumplen las directivas de ${workspaceName}` : `Cumple las directivas de ${workspaceName}`,
      tone: blocking.length ? 'warn' : 'ok',
      go: blocking.length && editProduced ? () => openTab('revision') : undefined,
      goLabel: 'Ver',
    },
    {
      key: 'comentarios',
      label: 'Comentarios',
      detail: stageOpen ? `${stageOpen} hilo(s) sin atender en el recurso y sus etapas` : 'Todos atendidos',
      tone: stageOpen ? 'warn' : 'ok',
      // Lleva a donde están los hilos abiertos: la pieza, o el documento de la etapa que los tenga.
      go: stageOpen && maySeeComments
        ? () => {
            const openIn = (stage: LbDocStage) => stageComments(stage).some((comment) => !comment.parentId && comment.status === 'OPEN')
            if (openThreads) openTab('comentarios')
            else if (openIn('GUION')) openStage('guion')
            else if (openIn('TEXTO')) openStage('texto')
          }
        : undefined,
      goLabel: 'Ver',
    },
    {
      key: 'publicado',
      label: 'Publicación',
      detail: published
        ? resource.shareMode === 'OFF' ? 'Publicado, sin enlace: solo lo ve el equipo' : `Publicado con ${resource.shareMode === 'CODE' ? 'enlace con código' : 'enlace abierto'}`
        : 'Sin publicar',
      tone: published ? 'ok' : 'todo',
    },
  ]
  const stageDocsForDelivery = (['TEXTO', 'GUION'] as const)
    .map((stage) => ({ stage, doc: stageState(stage)?.docs[0] }))
    .filter((row): row is { stage: 'TEXTO' | 'GUION'; doc: NonNullable<typeof row.doc> } => !!row.doc)
    .map(({ stage, doc }) => ({ stage, label: stage === 'TEXTO' ? 'Escritura' : 'Guion', version: doc.version,
      // Una versión escrita en línea se descarga en el formato de su archivo: Word o, el guion por pantallas, PowerPoint.
      format: doc.format === 'online' ? stageFormatOf(doc.fileName) || 'docx' : doc.format }))

  const visibleStages = LB_STAGE_KEYS.filter((key) => stageTabs[key].length > 0)
  // En qué va el recurso entero, para que la barra lo señale aunque se mire otra etapa.
  const flowNow = flowState(role, Object.fromEntries(
    Object.entries(stages?.progress || {}).map(([key, row]) => [key, row?.status])
  ) as Partial<Record<LbStageKey, LbStageStatus>>)
  const stageRoute = flowNow.inFlow && visibleStages.includes(flowNow.stage)
    ? { stage: flowNow.stage, done: flowNow.done, turn: flowNow.turn }
    : null
  const tabItems: TabItem<Tab>[] = tabs.map(([key, label, icon]) => ({
    key,
    label,
    icon,
    // Solo cuenta lo que frena la entrega: lo que le falte a la versión por bloques de una pieza ya producida no alarma.
    count: key === 'revision' ? blocking.length : key === 'comentarios' ? openThreads : 0,
    countTone: key === 'revision' ? 'danger' : 'warning',
  }))

  return (
    <ResourceIdContext.Provider value={resource.id}>
    <AssistContext.Provider value={mayFix}>
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {dialogs}
      {leaving && (
        <UnsavedDialog
          saving={leaving.saving}
          error={leaving.error}
          onSave={() => void saveAndLeave()}
          onDiscard={discardAndLeave}
          onStay={() => setLeaving(null)}
        />
      )}
      <BuilderHeader
        resource={resource}
        spec={spec}
        workspaceCode={workspaceCode}
        workspaceName={workspaceName}
        role={role}
        kindReady={producible}
        saving={saving}
        history={tab === 'guion' && editProduced && producible ? { ...history.steps, go: history.go } : undefined}
        blockingCount={blocking.length}
        servesOriginal={servesOriginal(resource.kind, content, final)}
        layout={layout}
        onToggleColumn={toggleColumn}
        publicUrl={publicUrl}
        copied={copied}
        onCopy={copy}
        publishing={busy === 'publish'}
        onTogglePublish={togglePublish}
        onOpenOriginal={() => openTab(!editProduced ? 'vista' : familyOf(resource.kind) === 'mirror' ? 'guion' : 'final')}
        onOpenReview={() => { setTab('revision'); setMobilePane('panel') }}
        onOpenDelivery={() => openTab('entrega')}
        onDuplicate={duplicate}
        onArchive={archive}
        onRemove={remove}
      />

      {error && <Notice tone="danger" variant="band" onClose={() => setError('')}>{error}</Notice>}

      {conflict && (
        <Notice
          tone="warning"
          variant="band"
          title="Tus últimos cambios no se guardaron"
          action={<button type="button" onClick={() => void load()} className="rounded-lg bg-amber-600 px-3 py-1.5 text-lb-xs font-bold text-white hover:bg-amber-700">Cargar la versión guardada</button>}
        >
          {conflict} Si escribiste algo que no quieres perder, cópialo antes de cargarla.
        </Notice>
      )}
      {!conflict && stale && (
        <Notice
          tone="info"
          variant="band"
          action={<button type="button" onClick={() => void load()} className="rounded-lg bg-sky-600 px-3 py-1.5 text-lb-xs font-bold text-white hover:bg-sky-700">Ver los cambios</button>}
          onClose={() => setStale(false)}
        >
          Otra persona guardó cambios en este recurso. Lo que ves ya no es lo último.
        </Notice>
      )}

      {published && pendingPublish && editProduced && !servesOriginal(resource.kind, content, final) && (
        <Notice
          tone="warning"
          variant="band"
          title="Hay cambios sin publicar"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={busy === 'republish'} onClick={() => void discardUnpublished()} className="rounded-lg border border-amber-300 px-3 py-1.5 text-lb-xs font-semibold text-amber-900 hover:bg-white disabled:opacity-50">Descartar</button>
              {can(role, 'resource.publish') && (
                <button type="button" disabled={busy === 'republish'} onClick={() => void updatePublication()} className="rounded-lg bg-amber-600 px-3 py-1.5 text-lb-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50">Actualizar la publicación</button>
              )}
            </div>
          }
        >
          Están guardados y los ve el equipo, pero el enlace público sigue enseñando lo que se publicó.
          {can(role, 'resource.publish') ? ' Actualiza la publicación cuando estén listos.' : ' Quien publica el recurso decide cuándo actualizarla.'}
        </Notice>
      )}
      {publishNote && !pendingPublish && (
        <Notice tone="success" variant="band" onClose={() => setPublishNote('')}>
          {publishNote === 'updated'
            ? 'Publicación actualizada: el enlace público ya enseña los cambios.'
            : 'Cambios descartados: el recurso está como se publicó.'}
        </Notice>
      )}

      <StageBar stages={visibleStages} current={currentStage} statusOf={stageStatus} onOpen={openStage} route={stageRoute} />

      {/* El conmutador del teléfono solo tiene sentido donde está el asistente del recurso. */}
      {!desktop && assistantHere && (
        <div className="shrink-0 border-b border-slate-200 bg-white px-3 py-1.5">
          <Segmented
            className="w-full"
            value={mobilePane}
            onChange={setMobilePane}
            items={[
              { key: 'chat', label: 'Asistente', icon: MessageSquare },
              { key: 'panel', label: 'Recurso', icon: FileText },
            ]}
          />
        </div>
      )}

      <div
        className="grid w-full flex-1"
        style={{ gridTemplateColumns: desktop && showChat && showPanel ? '380px minmax(0, 1fr)' : 'minmax(0, 1fr)' }}
      >
        {showChat && (
          <AssistantColumn
            workspaceName={workspaceName}
            directives={directives}
            kindLabel={spec.label}
            usesBlocks={familyOf(resource.kind) === 'blocks'}
            hasGuion={hasGuion}
            planning={planningContext}
            sources={sources}
            uploading={busy === 'source'}
            onUpload={(file) => void uploadSource(file)}
            onRemoveSource={(id) => void removeSource(id)}
            log={aiLog}
            busy={aiBusy}
            busyText={aiWait === 'QUEUED' ? 'En la cola del asistente…' : aiWait === 'RUNNING' ? 'El asistente está escribiendo; puede tardar unos minutos…' : ''}
            piece={pieceMode}
            onHide={desktop ? () => setLayout('panel') : undefined}
            hasProposal={pieceMode ? !!pieceProposal : !!proposal}
            proposalNote={pieceMode && pieceProposal ? describePiece(pieceProposal.changes) : undefined}
            onApply={pieceMode ? applyPiece : applyProposal}
            onDiscard={pieceMode ? () => setPieceProposal(null) : discardProposal}
            instruction={instruction}
            onInstruction={setInstruction}
            onAsk={(mode) => void (pieceMode ? askPiece() : askAi(mode))}
          />
        )}

        {showPanel && (
          <section className="flex min-w-0 flex-col">
            {(tabs.length > 1 || (desktop && assistantHere && !showChat)) && (
              <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 sm:px-5">
                <div className="min-w-0 flex-1">{tabs.length > 1 && <Tabs items={tabItems} value={tab} onChange={openTab} />}</div>
                {desktop && assistantHere && !showChat && (
                  <button
                    type="button"
                    onClick={() => setLayout('both')}
                    className="my-1.5 inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-lb-accent-200 bg-lb-accent-50 px-2.5 py-1.5 text-lb-xs font-bold text-lb-accent-700 hover:bg-lb-accent-100"
                    title="Abrir el asistente de IA junto al recurso"
                  >
                    <Sparkles size={13} /> Asistente
                  </button>
                )}
              </div>
            )}
            {role !== 'GUEST' && stages && tab !== 'ficha' && (
              <StageStatusBar
                stage={currentStage}
                progress={stages.progress?.[currentStage]}
                role={role}
                busy={busy === 'stage-status'}
                onSet={(status) => void setStageStatus(currentStage, status)}
                onOpenNext={openStage}
                // Aprobar un guion que no existe daría paso a producir sin nada de qué partir.
                approveBlocked={
                  currentStage === 'guion' && !stageState('GUION')?.docs.length ? 'Sube o escribe el guion antes de aprobarlo'
                  // Aprobar lo producido con retoques sin confirmar aprobaría una pieza que nadie más ha visto.
                  : currentStage === 'producido' && pendingPages(final) > 0 ? 'Confirma o descarta los cambios de la pieza antes de aprobarla'
                  : undefined
                }
                review={currentStage === 'producido' && producible ? {
                  url: resource.reviewEnabled ? reviewUrl || null : null,
                  canOpen: can(role, 'resource.share') && resource.status !== 'ARCHIVED',
                  busy: busy === 'review',
                  copied: copied === 'review-stage',
                  onOpen: () => void setReview(true),
                  onCopy: () => copy(reviewUrl, 'review-stage'),
                } : undefined}
              />
            )}

            <div className="min-h-0 flex-1">
              {(tab === 'texto' || tab === 'documento') && (() => {
                const stageSpec = LB_STAGE_SPECS[tab === 'texto' ? 'texto' : 'guion']
                const stage = stageSpec.doc as LbDocStage
                return (
                  <StagePanel
                    key={stage}
                    resourceId={resource.id}
                    spec={stageSpec}
                    state={stageState(stage)}
                    role={role}
                    comments={stageComments(stage)}
                    onStages={setStages}
                    reloadComments={reloadComments}
                    archived={resource.status === 'ARCHIVED'}
                    team={team}
                    canAi={can(role, 'ai.use')}
                    onWrite={canEditStage(role, stageSpec.key) ? () => setTab(tab === 'texto' ? 'texto-escribir' : 'documento-escribir') : undefined}
                  />
                )
              })()}

              {(tab === 'texto-escribir' || tab === 'documento-escribir') && (() => {
                const stageSpec = LB_STAGE_SPECS[tab === 'texto-escribir' ? 'texto' : 'guion']
                return (
                  <StageWriter
                    key={stageSpec.key}
                    resourceId={resource.id}
                    stage={stageSpec.doc as LbDocStage}
                    spec={stageSpec}
                    kindLabel={spec.label}
                    canAi={can(role, 'ai.use')}
                    guard={writerGuard}
                    onCommentsChanged={reloadComments}
                    layout={resource.kind === 'OVA' && stageSpec.doc === 'GUION' ? ((content as any)?.layout === 'slides' ? 'slides' : 'rise') : undefined}
                    onLayout={(next) => onContentChange({ ...(content as any), layout: next === 'slides' ? 'slides' : undefined })}
                    onSaved={(payload) => { setStages(payload); setTab(tab === 'texto-escribir' ? 'texto' : 'documento') }}
                  />
                )
              })()}

              {tab === 'ficha' && <PendingKindView resource={resource} spec={spec} workspaceName={workspaceName} />}

              {/*
                Un editor por familia. El reparto lo decide familyOf, el mismo
                que usan el API y el render, así que no hay forma de que el
                editor y lo publicado dejen de corresponderse.
              */}
              {tab === 'guion' && editProduced && kindReady && (() => {
                const shared = {
                  directives,
                  issues,
                  commentsByAnchor: maySeeComments ? commentsByAnchor : undefined,
                  onOpenComments: (anchor: string) => { setFocusAnchor(anchor); setTab('comentarios') },
                }
                switch (familyOf(resource.kind)) {
                  case 'scenes':
                    return (
                      <ProducedEditor key={editorNonce} family="scenes" title={resource.title} workspaceName={workspaceName} content={content as LbInteractiveContent} directives={directives} onChange={onContentChange}>
                        {(focusUnit, n) => <SceneEditor key={n} {...shared} focusUnit={focusUnit} content={content as LbInteractiveContent} onChange={onContentChange} />}
                      </ProducedEditor>
                    )
                  case 'podcast':
                    return (
                      <ProducedEditor key={editorNonce} family="podcast" title={resource.title} workspaceName={workspaceName} content={content as LbPodcastContent} directives={directives} onChange={onContentChange}>
                        {(focusUnit, n) => (
                          <PodcastEditor
                            key={n} {...shared}
                            focusUnit={focusUnit}
                            resourceId={resource.id}
                            content={content as LbPodcastContent}
                            onChange={onContentChange}
                          />
                        )}
                      </ProducedEditor>
                    )
                  case 'video':
                    return (
                      <VideoWorkspace
                        key={editorNonce} resourceId={resource.id} title={resource.title} workspaceName={workspaceName} content={content as LbVideoContent} directives={directives} onChange={onContentChange}
                        update={updateVideo}
                        mayProduce={can(role, 'ai.use')}
                        guion={`${stages?.progress?.guion?.status || ''}:${stageState('GUION')?.docs[0]?.version || 0}`} openGuion={() => openStage('guion')}
                        writeGuion={canEditStage(role, 'guion') ? writeGuionFromShots : undefined}
                        publishing={{
                          may: can(role, 'resource.publish'), published, pending: pendingPublish, busy: busy === 'publish' || busy === 'republish',
                          publish: togglePublish, update: updatePublication,
                        }}
                      >
                        {(focusUnit, n) => <VideoEditor key={n} {...shared} about={{ title: resource.title, course: resource.course || '' }} update={updateVideo} focusUnit={focusUnit} content={content as LbVideoContent} onChange={onContentChange} />}
                      </VideoWorkspace>
                    )
                  case 'route':
                    return (
                      <ProducedEditor key={editorNonce} family="route" title={resource.title} workspaceName={workspaceName} content={content as LbRouteContent} directives={directives} onChange={onContentChange}>
                        {(focusUnit, n) => <RouteEditor key={n} {...shared} focusUnit={focusUnit} content={content as LbRouteContent} onChange={onContentChange} />}
                      </ProducedEditor>
                    )
                  case 'mirror':
                    return (
                      <MirrorEditor
                        key={editorNonce}
                        assist={pieceAssist}
                        saving={saving}
                        resourceId={resource.id}
                        directives={directives}
                        issues={issues}
                        content={content as LbMirrorContent}
                        onChange={onContentChange}
                      />
                    )
                  default:
                    return <GuionEditor key={editorNonce} {...shared} kind={resource.kind} title={resource.title} workspaceName={workspaceName} content={content as LbContent} onChange={onContentChange} />
                }
              })()}

              {tab === 'final' && editProduced && (kindReady || draftable) && familyOf(resource.kind) !== 'mirror' && (
                <FinalPanel
                  resourceId={resource.id}
                  directives={directives}
                  assist={pieceAssist}
                  published={published}
                  confirm={confirm}
                  blockErrors={directives ? validateResourceContent(resource.kind, content, directives).filter((issue) => issue.level === 'error').length : 0}
                  final={final}
                  kindLabel={spec.label}
                  onChange={saveFinal}
                  saving={saving}
                />
              )}

              {tab === 'comentarios' && maySeeComments && (
                <CommentsPanel
                  resourceId={resource.id}
                  kind={resource.kind}
                  content={content}
                  directives={directives}
                  role={role}
                  comments={resourceComments}
                  reload={reloadComments}
                  focusAnchor={focusAnchor}
                  team={team}
                />
              )}

              {(tab === 'vista' || tab === 'vista-producido') && (
                <PreviewFrame key={previewNonce} src={learningApi.previewUrl(resource.id)} />
              )}

              {tab === 'actividad' && <ActivityView resourceId={resource.id} />}

              {tab === 'revision' && (
                <ReviewView errors={errors} warnings={warnings} directives={directives} workspaceName={workspaceName} servesOriginal={servesOriginal(resource.kind, content, final)}
                  fix={fix} canFix={canFix} onFix={(list) => void fixIssues(list)} />
              )}
              {choosing && <ImageChooser resourceId={resourceId} items={choosing.items} onClose={() => setChoosing(null)} onDecide={(choices) => void fixIssues(choosing.list, choices)} />}

              {tab === 'entrega' && (
                <DeliveryView
                  resource={resource}
                  role={role}
                  directives={directives}
                  final={final}
                  workspaceName={workspaceName}
                  blocked={blocking.length > 0}
                  publicUrl={publicUrl}
                  reviewUrl={reviewUrl}
                  shareCode={shareCode}
                  busy={busy}
                  copied={copied}
                  onCopy={copy}
                  onShare={(mode, options) => void setShare(mode, options)}
                  onReview={(enabled, rotate) => void setReview(enabled, rotate)}
                  versions={versions}
                  onRestore={editProduced ? (id) => void restore(id) : undefined}
                  onBeforeDownload={prepareDownload}
                  readiness={readiness}
                  stageDocs={stageDocsForDelivery}
                />
              )}
            </div>
          </section>
        )}
      </div>
    </div>
    </AssistContext.Provider>
    </ResourceIdContext.Provider>
  )
}
