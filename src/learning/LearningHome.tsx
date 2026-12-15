/**
 * Learning Builder — metabiblioteca del workspace.
 *
 * Un solo sitio donde está todo lo que el workspace ha producido, del tipo que
 * sea. Arriba se cambia de workspace: un mismo usuario puede ser gestor en un
 * cliente e invitado en otro, y la barra lo dice siempre, porque de eso depende
 * lo que puede hacer en la pantalla.
 *
 * El invitado ve solo lo publicado y no encuentra botones de edición: la API
 * aplica la misma regla, así que la interfaz no esconde nada que igual se
 * pudiera llamar.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Plus, Eye, Copy, Trash2, CopyPlus, Search, Loader2, CheckCircle2, X, Settings2,
  ChevronDown, Layers, Lock, GraduationCap, BookOpen, MousePointerClick, Mic, Clapperboard, Route, PackageOpen,
  Library, Users, AlertTriangle, MessageSquare, Folder, FolderOpen, ChevronRight,
  FolderPlus, FolderInput, Pencil, Home, RotateCcw, ImageIcon, Gamepad2, ListChecks, ClipboardList, ClipboardCheck,
} from 'lucide-react'
import { BRAND_MARK } from '../lib/seo'
import { useDialogs } from '../cotizador/ui/dialogs'
import {
  LB_RESOURCE_KINDS, kindSpec, LB_STATUSES, LB_STATUS_LABEL, LB_STATUS_STYLE, LB_KIND_GROUP_HINT, LB_KIND_GROUP_LABEL, canCreateKind,
  type LbResourceKind,
} from './lib/resources'
import { LB_STAT_LABELS, familyOf } from './lib/content'
import { LB_ROLE_LABEL, LB_ROLE_STYLE, can, type LbRole } from './lib/roles'
import {
  learningApi, timeAgo,
  type FolderRow, type ResourceRow, type TrashRow, type WorkspaceRow,
} from './lib/api'
import { WorkspacePanel } from './WorkspacePanel'
import { FolderDialog } from './FolderDialog'
import { FolderTypeIcon, PlanningPanel } from './PlanningPanel'
import { folderSpec, moveError, type LbFolderType } from './lib/folders'
import { sameTitle, suggestFromPlanning, type LbSuggestion } from './lib/suggest'
import { isPlanningEmpty } from './lib/planning'
import { LB_STAGE_KEYS, LB_STAGE_SPECS, LB_STAGE_STATUS_LABEL, currentFlowStage } from './lib/stages'
import { CardsSkeleton, Notice, Segmented } from './ui'
import { LB_TURN_LABEL, flowState, isActionable } from './lib/flow'
import { NewsBell } from './NewsBell'
import { FlowBoard } from './FlowBoard'
import { Columns3, LayoutGrid } from 'lucide-react'

/** ¿Este recurso le pide algo a quien mira? Lo que cuenta el filtro «Me toca». */
function turnOf(role: LbRole | null, progress: ResourceRow['progress']) {
  const turn = flowState(role, progress).turn
  return isActionable(turn) ? turn : null
}

/** Los iconos que declara cada tipo de recurso, resueltos aquí. */
const ICONS: Record<string, any> = {
  GraduationCap, BookOpen, MousePointerClick, Mic, Clapperboard, Route, PackageOpen, ImageIcon, Gamepad2, ListChecks, ClipboardList,
}

function KindIcon({ kind, size = 16 }: { kind: LbResourceKind; size?: number }) {
  const Icon = ICONS[kindSpec(kind).icon] || Library
  return <Icon size={size} />
}

export function LearningHome() {
  const navigate = useNavigate()
  const { workspaceCode = '' } = useParams()
  const { confirm, prompt, dialogs } = useDialogs()
  const [searchParams, setSearchParams] = useSearchParams()

  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([])
  const [canCreateWorkspace, setCanCreateWorkspace] = useState(false)
  const [resources, setResources] = useState<ResourceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [newWorkspace, setNewWorkspace] = useState('')
  const [busy, setBusy] = useState('')

  const [query, setQuery] = useState('')
  const [kindFilter, setKindFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  /** Solo los recursos en los que a quien mira le toca escribir o aprobar. */
  const [mineOnly, setMineOnly] = useState(false)
  /** Biblioteca (dónde está guardado) o tablero (en qué etapa va). Se recuerda entre visitas. */
  const [view, setView] = useState<'library' | 'board'>(() => {
    try { return localStorage.getItem('learning:vista') === 'board' ? 'board' : 'library' } catch { return 'library' }
  })
  useEffect(() => { try { localStorage.setItem('learning:vista', view) } catch { /* sin persistencia */ } }, [view])
  /** El workspace cuya biblioteca ya llegó: mientras no coincida, se está cargando. */
  const [libraryFor, setLibraryFor] = useState('')
  const [folders, setFolders] = useState<FolderRow[]>([])
  /** Lo que se está moviendo con el diálogo «Mover a…». */
  const [moving, setMoving] = useState<{ type: 'resource' | 'folder'; id: string; label: string } | null>(null)
  /** Crear una carpeta (folder: null) o editar una: nombre y tipo. */
  const [folderDialog, setFolderDialog] = useState<{ folder: FolderRow | null } | null>(null)
  /** La carpeta cuya planeación está abierta. */
  const [planningFor, setPlanningFor] = useState<FolderRow | null>(null)
  /** Carpeta sobre la que se está soltando algo, para resaltarla. */
  const [dropOn, setDropOn] = useState<string | null>(null)

  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState({ kind: 'OVA' as LbResourceKind, title: '', course: '', unit: '' })

  const current = useMemo(
    () => workspaces.find((row) => row.code === workspaceCode.toUpperCase()) || null,
    [workspaces, workspaceCode]
  )
  const role = current?.role ?? null

  const loadWorkspaces = useCallback(async () => {
    try {
      const payload = await learningApi.workspaces.list()
      setWorkspaces(payload.workspaces || [])
      setCanCreateWorkspace(!!payload.canCreate)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { void loadWorkspaces() }, [loadWorkspaces])

  const loadLibrary = useCallback(async (code: string) => {
    if (!code) { setResources([]); return }
    try {
      const payload = await learningApi.resources.library(code)
      setResources(payload.resources || [])
      setFolders(payload.folders || [])
    } catch (e: any) { setError(e.message) } finally { setLibraryFor(code) }
  }, [])

  // Al cambiar de workspace se vacía lo del anterior: si no, se verían sus
  // recursos bajo el nombre del nuevo hasta que llegara la respuesta.
  useEffect(() => {
    setResources([]); setFolders([]); setLibraryFor(''); setMineOnly(false)
    void loadLibrary(workspaceCode.toUpperCase())
  }, [workspaceCode, loadLibrary])

  const needle = query.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      resources.filter((resource) => {
        const matchesText =
          !needle ||
          [resource.title, resource.clientCode, resource.course, resource.unit, ...(resource.tags || [])].some((value) =>
            (value || '').toLowerCase().includes(needle)
          )
        return matchesText && (!kindFilter || resource.kind === kindFilter) && (!statusFilter || resource.status === statusFilter)
          && (!mineOnly || turnOf(role, resource.progress) !== null)
      }),
    [resources, needle, kindFilter, statusFilter, mineOnly, role]
  )

  /*
   * La biblioteca se recorre por carpetas, como un explorador de archivos: la
   * carpeta abierta vive en la URL (?carpeta=…), así que se puede enlazar y el
   * botón «atrás» del navegador sube de nivel. Lo que no está en ninguna
   * carpeta está en la raíz.
   */
  const manageFolders = can(role, 'folder.manage')
  const folderById = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders])
  const askedFolder = searchParams.get('carpeta') || ''
  const currentFolder = askedFolder ? folderById.get(askedFolder) || null : null

  /** De la raíz a la carpeta, para las migas de pan. */
  const pathTo = useCallback((folderId: string | null | undefined): FolderRow[] => {
    const out: FolderRow[] = []
    const seen = new Set<string>()
    for (let at = folderId ? folderById.get(folderId) : undefined; at && !seen.has(at.id); at = at.parentId ? folderById.get(at.parentId) : undefined) {
      seen.add(at.id)
      out.unshift(at)
    }
    return out
  }, [folderById])

  const openFolder = (folderId: string | null) => {
    const next = new URLSearchParams(searchParams)
    next.delete('papelera')
    if (folderId) next.set('carpeta', folderId); else next.delete('carpeta')
    setSearchParams(next)
  }

  /** La papelera va en la URL (?papelera=1), como las carpetas. */
  const inTrash = searchParams.get('papelera') === '1'
  const openTrash = () => setSearchParams(new URLSearchParams({ papelera: '1' }))

  const byName = (a: { name?: string; title?: string }, b: { name?: string; title?: string }) =>
    String(a.name ?? a.title).localeCompare(String(b.name ?? b.title), 'es', { numeric: true, sensitivity: 'base' })

  /** Cuántos recursos (visibles para quien mira) hay dentro, contando las subcarpetas. */
  const deepCount = useMemo(() => {
    const direct = new Map<string, number>()
    for (const resource of resources) {
      if (resource.folderId && folderById.has(resource.folderId)) {
        direct.set(resource.folderId, (direct.get(resource.folderId) || 0) + 1)
      }
    }
    const children = new Map<string, string[]>()
    for (const folder of folders) {
      if (folder.parentId) children.set(folder.parentId, [...(children.get(folder.parentId) || []), folder.id])
    }
    const memo = new Map<string, number>()
    const count = (id: string, guard = new Set<string>()): number => {
      if (memo.has(id)) return memo.get(id)!
      if (guard.has(id)) return 0
      guard.add(id)
      const total = (direct.get(id) || 0) + (children.get(id) || []).reduce((sum, child) => sum + count(child, guard), 0)
      memo.set(id, total)
      return total
    }
    return (id: string) => count(id)
  }, [resources, folders, folderById])

  const here = currentFolder?.id ?? null
  // Quien no gestiona carpetas no ve las vacías: para él no llevan a nada.
  const subfolders = folders
    // Una carpeta cuya madre ya no existe se ve en la raíz, nunca se pierde.
    .filter((folder) => (folder.parentId && folderById.has(folder.parentId) ? folder.parentId : null) === here)
    .filter((folder) => manageFolders || deepCount(folder.id) > 0)
    .sort(byName)
  const resourcesHere = filtered
    .filter((resource) => (resource.folderId && folderById.has(resource.folderId) ? resource.folderId : null) === here)

  /* Buscar o filtrar busca en todas las carpetas: si no, el resultado podría
     quedar escondido en otra y la búsqueda parecería no encontrar nada. */
  const filtrando = Boolean(needle || kindFilter || statusFilter || mineOnly)
  const libraryLoading = !!current && libraryFor !== current.code
  // El tablero es del taller: el invitado solo consulta lo publicado. Y solo
  // tiene sentido cuando algún recurso del workspace lleva flujo de etapas.
  const canBoard = role !== 'GUEST' && !!role && resources.some((resource) => Object.keys(resource.progress || {}).length > 0)
  /**
   * Lo que entra al tablero: con búsqueda o filtros, lo encontrado en todo el
   * workspace; sin ellos, lo de la carpeta abierta y todas las que cuelgan de
   * ella, porque un curso se mira entero y no carpeta por carpeta.
   */
  const boardResources = useMemo(() => {
    if (filtrando || !here) return filtered
    const inside = new Set<string>([here])
    let grew = true
    while (grew) {
      grew = false
      for (const folder of folders) {
        if (folder.parentId && inside.has(folder.parentId) && !inside.has(folder.id)) { inside.add(folder.id); grew = true }
      }
    }
    return filtered.filter((resource) => resource.folderId && inside.has(resource.folderId))
  }, [filtrando, here, filtered, folders])
  /** Cuántos recursos esperan a quien mira: es lo primero que quiere saber al entrar. */
  const mineCount = useMemo(() => resources.filter((resource) => turnOf(role, resource.progress) !== null).length, [resources, role])

  const countByKind = useMemo(() => {
    const counts = new Map<string, number>()
    for (const resource of resources) counts.set(resource.kind, (counts.get(resource.kind) || 0) + 1)
    return counts
  }, [resources])

  const createWorkspace = async () => {
    if (!newWorkspace.trim()) return
    setBusy('workspace'); setError('')
    try {
      const payload = await learningApi.workspaces.create({ name: newWorkspace.trim() })
      setNewWorkspace('')
      await loadWorkspaces()
      navigate(`/ecosistema/learning/${payload.workspace.code}`)
      setSwitcherOpen(false)
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  // Lo que la planeación de la carpeta (y de las que la contienen) pide crear.
  const [suggested, setSuggested] = useState<{ folderId: string; rows: LbSuggestion[]; hasPlan: boolean } | null>(null)
  // Lo que añade el asistente al leer los resultados de aprendizaje y la metodología.
  const [aiIdeas, setAiIdeas] = useState<{ folderId: string; rows: Array<{ kind: LbResourceKind; title: string; why: string }> } | null>(null)
  const [aiIdeasBusy, setAiIdeasBusy] = useState(false)
  const [aiIdeasError, setAiIdeasError] = useState('')
  useEffect(() => {
    if (!showNew || !here || !currentFolder) return
    if (suggested?.folderId === here) return
    let alive = true
    learningApi.planning.get(here)
      .then((answer) => {
        if (!alive) return
        const plans = [{ folderName: currentFolder.name, data: answer.planning.data }, ...answer.inherited.map((row) => ({ folderName: row.name, data: row.data }))]
        setSuggested({ folderId: here, rows: suggestFromPlanning(plans), hasPlan: plans.some((plan) => !isPlanningEmpty(plan.data)) })
      })
      // Sin planeación a la vista no hay sugerencias: el formulario sirve igual.
      .catch(() => { if (alive) setSuggested({ folderId: here, rows: [], hasPlan: false }) })
    return () => { alive = false }
  }, [showNew, here, currentFolder, suggested?.folderId])
  const suggestions = useMemo(() => {
    if (!suggested || suggested.folderId !== here) return []
    const made = resources.filter((row) => (row.folderId ?? null) === here)
    return suggested.rows
      .filter((row) => canCreateKind(kindSpec(row.kind)))
      .map((row) => ({ ...row, done: made.some((resource) => sameTitle(resource.title, row.title)) }))
  }, [suggested, here, resources])

  const ideas = useMemo(() => {
    if (!aiIdeas || aiIdeas.folderId !== here) return []
    const made = resources.filter((row) => (row.folderId ?? null) === here)
    return aiIdeas.rows
      .filter((row) => canCreateKind(kindSpec(row.kind)) && !suggestions.some((other) => sameTitle(other.title, row.title)))
      .map((row) => ({ ...row, done: made.some((resource) => sameTitle(resource.title, row.title)) }))
  }, [aiIdeas, here, resources, suggestions])
  const askIdeas = async () => {
    if (!here || aiIdeasBusy) return
    setAiIdeasBusy(true); setAiIdeasError('')
    try {
      const have = [
        ...resources.filter((row) => (row.folderId ?? null) === here).map((row) => row.title),
        ...suggestions.map((row) => row.title),
        ...(aiIdeas?.folderId === here ? aiIdeas.rows.map((row) => row.title) : []),
      ]
      const answer = await learningApi.planning.suggest(here, have)
      setAiIdeas((prev) => ({ folderId: here, rows: [...(prev?.folderId === here ? prev.rows : []), ...answer.suggestions] }))
      if (!answer.suggestions.length) setAiIdeasError('El asistente no encontró nada más que proponer con esta planeación.')
    } catch (e: any) { setAiIdeasError(e.message || 'El asistente no respondió') } finally { setAiIdeasBusy(false) }
  }

  const createResource = async () => {
    if (!current || !form.title.trim()) return
    setBusy('resource'); setError('')
    try {
      const payload = await learningApi.resources.create({
        workspaceId: current.id,
        kind: form.kind,
        title: form.title.trim(),
        course: form.course.trim() || undefined,
        unit: form.unit.trim() || undefined,
        folderId: here,
      })
      navigate(`/ecosistema/learning/${payload.resource.workspaceCode}/${payload.resource.code}`)
    } catch (e: any) { setError(e.message); setBusy('') }
  }

  const copyLink = (resource: ResourceRow) => {
    void navigator.clipboard.writeText(`${window.location.origin}${learningApi.publicUrl(resource.publicId)}`)
    setCopied(resource.id)
    window.setTimeout(() => setCopied(''), 1600)
  }

  const run = async (task: () => Promise<unknown>) => {
    if (!current) return
    setError('')
    try { await task(); await loadLibrary(current.code) } catch (e: any) { setError(e.message) }
  }

  const createFolder = () => setFolderDialog({ folder: null })
  const editFolder = (folder: FolderRow) => setFolderDialog({ folder })

  const submitFolder = async (name: string, type: LbFolderType) => {
    if (!current || !folderDialog) return
    const editing = folderDialog.folder
    await run(async () => {
      if (!editing) {
        await learningApi.folders.create(current.id, name, here, type)
        return
      }
      if (name !== editing.name) await learningApi.folders.rename(current.id, editing.id, name)
      if (type !== folderSpec(editing.type).type) await learningApi.folders.retype(current.id, editing.id, type)
    })
    setFolderDialog(null)
  }

  const deleteFolder = async (folder: FolderRow) => {
    if (!current) return
    const inside = deepCount(folder.id)
    const ok = await confirm(
      `¿Eliminar la carpeta «${folder.name}»?\n\n` +
        (inside || folders.some((row) => row.parentId === folder.id)
          ? `No se borra ningún recurso: lo que tiene dentro (${inside} recurso${inside === 1 ? '' : 's'} y sus subcarpetas) pasa a ${folder.parentId ? `«${folderById.get(folder.parentId)?.name}»` : 'la raíz'}.`
          : 'Está vacía.'),
      { title: 'Eliminar carpeta', okLabel: 'Eliminar', danger: true }
    )
    if (!ok) return
    if (here === folder.id) openFolder(folder.parentId)
    await run(() => learningApi.folders.remove(current.id, folder.id))
  }

  const renameResource = async (resource: ResourceRow) => {
    const title = await prompt('Nuevo título del recurso', resource.title, { title: 'Renombrar recurso', okLabel: 'Guardar' })
    if (!title?.trim() || title.trim() === resource.title) return
    await run(() => learningApi.resources.update(resource.id, { title: title.trim() }))
  }

  const renameWorkspace = async () => {
    if (!current) return
    const name = await prompt('Nuevo nombre del workspace', current.name, { title: 'Renombrar workspace', okLabel: 'Guardar' })
    if (!name?.trim() || name.trim() === current.name) return
    setError('')
    try { await learningApi.workspaces.update(current.id, { name: name.trim() }); await loadWorkspaces() } catch (e: any) { setError(e.message) }
  }

  /** Mueve un recurso o una carpeta a otra carpeta (null = la raíz). */
  const moveTo = async (item: { type: 'resource' | 'folder'; id: string }, folderId: string | null) => {
    if (!current) return
    if (item.type === 'folder' && item.id === folderId) return
    setMoving(null)
    await run(() =>
      item.type === 'resource'
        ? learningApi.folders.moveResources(current.id, [item.id], folderId)
        : learningApi.folders.move(current.id, item.id, folderId)
    )
  }

  // ── Arrastrar y soltar: recursos y carpetas sobre carpetas o migas de pan ──
  const DRAG = 'application/x-lb-item'
  const dragProps = (item: { type: 'resource' | 'folder'; id: string }) =>
    manageFolders
      ? {
          draggable: true,
          onDragStart: (event: React.DragEvent) => {
            event.dataTransfer.setData(DRAG, JSON.stringify(item))
            event.dataTransfer.effectAllowed = 'move'
          },
        }
      : {}
  const dropProps = (folderId: string | null) =>
    manageFolders
      ? {
          onDragOver: (event: React.DragEvent) => {
            if (!event.dataTransfer.types.includes(DRAG)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setDropOn(folderId ?? '__root')
          },
          onDragLeave: () => setDropOn(null),
          onDrop: (event: React.DragEvent) => {
            event.preventDefault()
            setDropOn(null)
            try {
              const item = JSON.parse(event.dataTransfer.getData(DRAG))
              if (item?.id) void moveTo(item, folderId)
            } catch { /* no era nuestro */ }
          },
        }
      : {}

  const duplicate = async (resource: ResourceRow) => {
    try {
      const payload = await learningApi.resources.duplicate(resource.id)
      navigate(`/ecosistema/learning/${payload.resource.workspaceCode}/${payload.resource.code}`)
    } catch (e: any) { setError(e.message) }
  }

  const remove = async (resource: ResourceRow) => {
    const ok = await confirm(
      `¿Mover «${resource.title}» a la papelera?\n\nDeja de verse en la biblioteca, en su enlace público y en la revisión. Podrás restaurarlo desde la Papelera durante 30 días; después se borra del todo.`,
      { title: 'Mover a la papelera', okLabel: 'Mover a la papelera', danger: true }
    )
    if (!ok) return
    try {
      await learningApi.resources.remove(resource.id)
      setResources((prev) => prev.filter((row) => row.id !== resource.id))
    } catch (e: any) { setError(e.message) }
  }

  /** A dónde sube la flecha de arriba: un solo nivel. */
  const up = (() => {
    if (!current) return { to: '/ecosistema/learning', label: 'Workspaces' }
    if (inTrash) return { to: `/ecosistema/learning/${current.code}`, label: current.name }
    if (!currentFolder) return { to: '/ecosistema/learning', label: 'Workspaces' }
    const parent = currentFolder.parentId ? folderById.get(currentFolder.parentId) : null
    return parent
      ? { to: `/ecosistema/learning/${current.code}?carpeta=${encodeURIComponent(parent.id)}`, label: parent.name }
      : { to: `/ecosistema/learning/${current.code}`, label: current.name }
  })()

  /** Tarjeta de un recurso; con showPath dice en qué carpeta está (al buscar). */
  const renderCard = (resource: ResourceRow, showPath = false) => {
    const spec = kindSpec(resource.kind)
    const editable = can(role, 'resource.edit')
    return (
      <div
        key={resource.id}
        {...dragProps({ type: 'resource', id: resource.id })}
        role="link"
        tabIndex={0}
        aria-label={`Abrir ${resource.title}`}
        className="group flex cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-lb-accent-400 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-lb-accent-500"
        onClick={() => navigate(`/ecosistema/learning/${resource.workspaceCode}/${resource.code}`)}
        onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) navigate(`/ecosistema/learning/${resource.workspaceCode}/${resource.code}`) }}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-lb-2xs font-bold uppercase tracking-wide text-slate-500">
            <KindIcon kind={resource.kind} size={12} /> {spec.short}
          </span>
          <span className={`rounded-full border px-2.5 py-0.5 text-lb-2xs font-semibold ${LB_STATUS_STYLE[resource.status]}`}>
            {LB_STATUS_LABEL[resource.status]}
          </span>
        </div>
        {/*
          La codificación del cliente va delante del
          título: es la que su equipo conoce, la que
          escribe en los correos y la que busca aquí. El
          código de la plataforma no se enseña en la
          tarjeta; vive en la cabecera del editor.
        */}
        {resource.clientCode && (
          <p className="mt-3 font-mono text-lb-xs font-bold tracking-wide text-lb-accent-600">
            {resource.clientCode}
          </p>
        )}
        <h3 className={`${resource.clientCode ? 'mt-0.5' : 'mt-3'} text-lb-lg font-bold leading-snug tracking-tight`}>{resource.title}</h3>
        {showPath && (
          <button
            onClick={(e) => { e.stopPropagation(); openFolder(resource.folderId && folderById.has(resource.folderId) ? resource.folderId : null) }}
            className="mt-1.5 inline-flex max-w-full items-center gap-1 self-start truncate rounded bg-lb-accent-50 px-1.5 py-0.5 text-lb-2xs font-semibold text-lb-accent-700 hover:bg-lb-accent-100"
            title="Abrir su carpeta"
          >
            <Folder size={11} />
            {pathTo(resource.folderId).map((folder) => folder.name).join(' / ') || current?.name || 'Raíz'}
          </button>
        )}
        {(resource.course || resource.unit) && (
          <p className="mt-1 text-lb-sm text-slate-500">{[resource.course, resource.unit].filter(Boolean).join(' · ')}</p>
        )}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-lb-xs text-slate-500">
          {/*
            Los tres números significan cosas distintas según el
            tipo —bloques en un OVA, puntos activos en una
            presentación, intervenciones en un pódcast—, así que
            el rótulo lo pone la familia y no la tarjeta.
          */}
          {([resource.lessonCount, resource.blockCount, resource.checkCount] as const).map(
            (value, index) => {
              const label = LB_STAT_LABELS[familyOf(resource.kind)][index]
              if (!label) return null
              return (
                <span key={label}>
                  <b className="text-slate-700">{value}</b> {label}
                </span>
              )
            }
          )}
          {resource.status === 'PUBLISHED' && <span><b className="text-slate-700">{resource.views}</b> lecturas</span>}
        </div>
        {/* En qué etapa va: la primera que el gestor no ha aprobado. */}
        {(() => {
          const progress = resource.progress || {}
          // Los recursos de antes del flujo no tienen estado: no se les inventa uno.
          if (!Object.keys(progress).length) return null
          const key = currentFlowStage(progress, true)
          const status = progress[key] || 'EN_CURSO'
          const allDone = LB_STAGE_KEYS.every((stage) => progress[stage] === 'APROBADA' || (stage === 'texto' && !progress.texto))
          return (
            <div className="mt-2 flex items-center gap-1.5 text-lb-2xs">
              <span className="font-semibold text-slate-500">{allDone ? 'Flujo' : `Etapa ${LB_STAGE_SPECS[key].n}`}</span>
              <span className={`rounded-full px-1.5 py-0.5 font-bold ${
                allDone ? 'bg-emerald-100 text-emerald-800' : status === 'EN_REVISION' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
              }`}>
                {allDone ? 'Completo' : `${LB_STAGE_SPECS[key].label} · ${LB_STAGE_STATUS_LABEL[status]}`}
              </span>
              {turnOf(role, progress) && (
                <span className="rounded-full bg-lb-accent-600 px-1.5 py-0.5 font-bold text-white">
                  {LB_TURN_LABEL[turnOf(role, progress)!]}
                </span>
              )}
            </div>
          )
        })()}
        {!!resource.openComments && can(role, 'comment.view') && (
          <div className="mt-2 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-lb-2xs font-semibold text-amber-700">
            <MessageSquare size={11} /> {resource.openComments} comentario{resource.openComments === 1 ? '' : 's'} sin atender
          </div>
        )}
        {resource.tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {resource.tags.map((tag) => (
              <span key={tag} className="rounded bg-slate-50 px-1.5 py-0.5 text-lb-2xs text-slate-500">{tag}</span>
            ))}
          </div>
        )}
        <div className="mt-auto flex items-center justify-between pt-4">
          <span className="text-lb-xs text-slate-500">Editado {timeAgo(resource.updatedAt)}</span>
          <div className="flex items-center" onClick={(e) => e.stopPropagation()}>
            {resource.shareMode !== 'OFF' && (
              <>
                <button
                  onClick={() => copyLink(resource)}
                  title={resource.shareMode === 'CODE' ? 'Copiar enlace (pide código)' : 'Copiar enlace público'}
                  aria-label="Copiar enlace"
                  className="grid h-8 w-8 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-lb-accent-600"
                >
                  {copied === resource.id ? <CheckCircle2 size={15} className="text-emerald-600" /> : resource.shareMode === 'CODE' ? <Lock size={15} /> : <Copy size={15} />}
                </button>
                <a
                  href={learningApi.publicUrl(resource.publicId)} target="_blank" rel="noreferrer"
                  title="Ver publicado" aria-label="Ver publicado"
                  className="grid h-8 w-8 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-lb-accent-600"
                >
                  <Eye size={15} />
                </a>
              </>
            )}
            {editable && (
              <button
                onClick={() => renameResource(resource)}
                title="Renombrar" aria-label="Renombrar"
                className="grid h-8 w-8 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-lb-accent-600"
              >
                <Pencil size={14} />
              </button>
            )}
            {manageFolders && (
              <button
                onClick={() => setMoving({ type: 'resource', id: resource.id, label: resource.title })}
                title="Mover a otra carpeta" aria-label="Mover a otra carpeta"
                className="grid h-8 w-8 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-lb-accent-600"
              >
                <FolderInput size={15} />
              </button>
            )}
            {can(role, 'resource.create') && (
              <button
                onClick={() => duplicate(resource)}
                title="Duplicar" aria-label="Duplicar"
                className="grid h-8 w-8 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-lb-accent-600"
              >
                <CopyPlus size={15} />
              </button>
            )}
            {can(role, 'resource.delete') && (
              <button
                onClick={() => remove(resource)}
                title="Mover a la papelera" aria-label="Mover a la papelera"
                className="grid h-8 w-8 place-items-center rounded-full text-slate-500 hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 size={15} />
              </button>
            )}
            {!editable && can(role, 'resource.view') && (
              <span className="px-2 text-lb-2xs text-slate-500">{can(role, 'comment.create') ? 'revisar y comentar' : 'solo lectura'}</span>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (loading) {
    return <CardsSkeleton label="Cargando la biblioteca" cards={9} toolbar />
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {dialogs}

      <header className="flex h-14 items-center gap-2 border-b border-slate-200 bg-white px-4 sm:gap-3 sm:px-6">
        {/*
          La flecha sube un escalón, nunca más: dentro de una subcarpeta, a su
          carpeta madre; dentro de una carpeta, a la raíz del workspace; y
          solo desde la raíz, a los workspaces. Saltar varios niveles de una
          vez obligaba a volver a bajar para seguir donde se estaba.
        */}
        <Link
          to={up.to}
          aria-label={`Volver a ${up.label}`}
          title={`Volver a ${up.label}`}
          className="inline-flex min-w-0 max-w-[14rem] items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-lb-accent-600"
        >
          <ArrowLeft size={16} className="shrink-0" /> <span className="hidden truncate sm:inline">{up.label}</span>
        </Link>
        <div className="h-5 w-px bg-slate-200" />
        <img src={BRAND_MARK} alt="Algoritmo T" className="h-8 w-8 shrink-0" />

        {/* Selector de workspace */}
        <div className="relative min-w-0">
          <button
            onClick={() => setSwitcherOpen((v) => !v)}
            className="flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-left hover:bg-slate-100"
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-black tracking-tight">{current?.name || 'Sin workspace'}</div>
              <div className="truncate text-lb-2xs text-slate-500">Learning Builder</div>
            </div>
            <ChevronDown size={14} className="shrink-0 text-slate-500" />
          </button>
          {switcherOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setSwitcherOpen(false)} />
              <div className="absolute left-0 top-11 z-20 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                {workspaces.map((workspace) => (
                  <button
                    key={workspace.id}
                    onClick={() => { navigate(`/ecosistema/learning/${workspace.code}`); setSwitcherOpen(false) }}
                    className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-lb-sm hover:bg-slate-50 ${
                      workspace.code === current?.code ? 'bg-lb-accent-50' : ''
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate font-semibold">{workspace.name}</span>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-lb-2xs font-bold ${LB_ROLE_STYLE[workspace.role]}`}>
                      {LB_ROLE_LABEL[workspace.role]}
                    </span>
                    {!workspace.active && <span className="shrink-0 text-lb-2xs text-slate-500">inactivo</span>}
                  </button>
                ))}
                {canCreateWorkspace && (
                  <div className="flex items-center gap-1 border-t border-slate-100 p-2">
                    <input
                      value={newWorkspace}
                      onChange={(e) => setNewWorkspace(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') void createWorkspace() }}
                      placeholder="Nuevo workspace…"
                      className="min-w-0 flex-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-lb-sm"
                    />
                    <button
                      onClick={createWorkspace}
                      disabled={busy === 'workspace' || !newWorkspace.trim()}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-lb-accent-600 text-white disabled:opacity-40"
                      aria-label="Crear workspace"
                    >
                      {busy === 'workspace' ? <Loader2 size={13} className="animate-spin" /> : <Plus size={14} />}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {role && (
          <span className={`hidden shrink-0 rounded-full border px-2.5 py-0.5 text-lb-2xs font-semibold sm:inline-flex ${LB_ROLE_STYLE[role]}`}>
            {LB_ROLE_LABEL[role]}
          </span>
        )}

        <div className="flex-1" />

        {role && role !== 'GUEST' && <NewsBell />}

        {can(role, 'comment.view') && current && (
          <button
            onClick={() => setPanelOpen(true)}
            aria-label={can(role, 'workspace.directives') ? 'Ajustes del workspace' : 'Equipo del workspace'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-sm font-semibold text-slate-600 hover:bg-slate-100"
          >
            {can(role, 'workspace.directives') ? <Settings2 size={14} aria-hidden /> : <Users size={14} aria-hidden />}
            <span className="hidden sm:inline">{can(role, 'workspace.directives') ? 'Workspace' : 'Equipo'}</span>
          </button>
        )}
        {can(role, 'resource.create') && (
          <button
            onClick={() => {
              // Dentro de un curso, el campo «Curso» ya se sabe.
              const course = [...pathTo(here)].reverse().find((folder) => folderSpec(folder.type).type === 'CURSO')
              if (!showNew && course && !form.course) setForm((prev) => ({ ...prev, course: course.name }))
              setShowNew((v) => !v)
            }}
            aria-label="Nuevo recurso"
            className="inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-3 py-1.5 text-lb-sm font-bold text-white shadow-sm hover:bg-lb-accent-500"
          >
            <Plus size={15} aria-hidden /> <span className="hidden sm:inline">Nuevo recurso</span>
          </button>
        )}
      </header>

      {error && <Notice tone="danger" variant="band" onClose={() => setError('')}>{error}</Notice>}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {!current && workspaces.length > 0 ? (
          <div className="grid min-h-[50vh] place-items-center rounded-2xl border border-dashed border-slate-300 text-center">
            <div className="max-w-md px-6">
              <div className="text-sm font-semibold text-slate-600">No encontramos este workspace o no perteneces a él</div>
              <p className="mt-1 text-lb-sm text-slate-500">Revisa el enlace, o pide a su gestor que te agregue al equipo.</p>
              <Link to="/ecosistema/learning" className="mt-4 inline-block rounded-lg bg-lb-accent-600 px-3.5 py-2 text-lb-sm font-bold text-white hover:bg-lb-accent-500">
                Ver mis workspaces
              </Link>
            </div>
          </div>
        ) : !current ? (
          <div className="grid min-h-[50vh] place-items-center rounded-2xl border border-dashed border-slate-300 text-center">
            <div className="max-w-md px-6">
              <div className="text-sm font-semibold text-slate-600">
                {canCreateWorkspace ? 'Todavía no hay ningún workspace' : 'Todavía no perteneces a ningún workspace'}
              </div>
              {canCreateWorkspace ? (
                <>
                  <p className="mt-1 text-lb-sm text-slate-500">
                    Un workspace es un cliente: su equipo, su línea gráfica y su modelo instruccional. Crea el primero
                    y quedarás como su gestor.
                  </p>
                  <div className="mt-4 flex justify-center gap-2">
                    <input
                      value={newWorkspace}
                      onChange={(e) => setNewWorkspace(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') void createWorkspace() }}
                      placeholder="Nombre del cliente"
                      className="w-56 rounded-lg border border-slate-300 px-3 py-2 text-lb-base"
                    />
                    <button
                      onClick={createWorkspace}
                      disabled={busy === 'workspace' || !newWorkspace.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-4 py-2 text-lb-sm font-bold text-white disabled:opacity-50"
                    >
                      {busy === 'workspace' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Crear workspace
                    </button>
                  </div>
                </>
              ) : (
                <p className="mt-1 text-lb-sm text-slate-500">
                  Pide a un gestor que te agregue al equipo de su workspace.
                </p>
              )}
            </div>
          </div>
        ) : (
          <>
            {showNew && can(role, 'resource.create') && (
              <section className="mb-6 rounded-2xl border border-lb-accent-100 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-black uppercase tracking-[0.18em] text-lb-accent-600">Nuevo recurso</h2>
                <p className="mt-1 text-lb-sm text-slate-500">
                  Se creará en <b>{[current.name, ...pathTo(here).map((folder) => folder.name)].join(' / ')}</b>.
                  Las directivas de <b>{current.name}</b> deciden qué bloques podrás usar, qué secciones son obligatorias y cómo se entrega.
                </p>

                {/* Lo que la planeación ya pide: un clic deja el tipo y el título puestos. */}
                {suggested?.folderId === here && suggested.hasPlan && (
                  <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h3 className="text-lb-xs font-bold text-emerald-900">Sugeridos por la planeación pedagógica</h3>
                      <span className="text-lb-2xs text-emerald-800/80">Elige uno para dejar puestos el tipo y el título; puedes cambiarlos.</span>
                    </div>
                    {suggestions.length + ideas.length > 0 ? (
                      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                        {[...suggestions.map((row) => ({ ...row, why: '', ai: false })), ...ideas.map((row) => ({ ...row, from: row.why, folderName: '', ai: true }))].map((row) => {
                          const spec = kindSpec(row.kind)
                          const active = form.kind === row.kind && form.title === row.title
                          return (
                            <li key={`${row.ai ? 'ia' : 'pl'}:${row.kind}:${row.title}`}>
                              <button
                                type="button"
                                onClick={() => setForm({ ...form, kind: row.kind, title: row.title })}
                                aria-pressed={active}
                                title={row.ai ? 'Propuesta del asistente a partir de la planeación' : `${row.from}\n\nPlaneación de «${row.folderName}»`}
                                className={`flex h-full w-full items-start gap-2.5 rounded-lg border bg-white p-2.5 text-left transition ${
                                  active ? 'border-lb-accent-500 ring-1 ring-lb-accent-500' : 'border-emerald-200 hover:border-lb-accent-300'
                                } ${row.done ? 'opacity-70' : ''}`}
                              >
                                <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-gradient-to-br ${spec.accent} text-white`}>
                                  <KindIcon kind={row.kind} size={13} />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="flex flex-wrap items-center gap-1.5 text-lb-2xs font-bold uppercase tracking-wide text-slate-500">
                                    {spec.short}
                                    {row.ai && <span className="rounded-full bg-violet-100 px-1.5 py-0.5 font-semibold normal-case tracking-normal text-violet-800">Asistente</span>}
                                    {row.done && <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-semibold normal-case tracking-normal text-emerald-800">Ya creado aquí</span>}
                                  </span>
                                  <span className="mt-0.5 block text-lb-sm font-semibold leading-snug text-slate-800">{row.title}</span>
                                  {row.why && <span className="mt-0.5 block text-lb-xs leading-snug text-slate-500">{row.why}</span>}
                                </span>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    ) : (
                      <p className="mt-2 text-lb-xs leading-relaxed text-emerald-900/80">
                        La planeación no nombra todavía actividades ni recursos concretos. El asistente puede proponerlos a partir de sus resultados de aprendizaje.
                      </p>
                    )}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void askIdeas()}
                        disabled={aiIdeasBusy}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-white px-3 py-1.5 text-lb-xs font-bold text-violet-800 hover:bg-violet-50 disabled:opacity-60"
                      >
                        {aiIdeasBusy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                        {aiIdeasBusy ? 'El asistente está leyendo la planeación…' : ideas.length ? 'Pedir más ideas al asistente' : 'Pedir ideas al asistente'}
                      </button>
                      <span className="text-lb-2xs text-emerald-900/70">Lee los resultados de aprendizaje y la metodología, y propone lo que falta. No crea nada.</span>
                    </div>
                    {aiIdeasError && <p className="mt-2 text-lb-xs font-semibold text-rose-700" role="alert">{aiIdeasError}</p>}
                  </div>
                )}
                {suggested?.folderId === here && !suggested.hasPlan && currentFolder && folderSpec(currentFolder.type).planning && (
                  <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-lb-xs leading-relaxed text-slate-600">
                    <b>{currentFolder.name}</b> todavía no tiene planeación pedagógica. Cuando la tenga, aquí aparecerán sugerencias de qué crear.
                  </p>
                )}

                {/* Recursos y actividades, cada grupo con lo suyo. */}
                {(['recurso', 'actividad'] as const).map((group) => (
                  <div key={group} className="mt-4">
                    <div className="flex items-baseline gap-2">
                      <h3 className="text-lb-xs font-bold text-slate-700">{LB_KIND_GROUP_LABEL[group]}</h3>
                      <span className="text-lb-2xs text-slate-500">{LB_KIND_GROUP_HINT[group]}</span>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                      {LB_RESOURCE_KINDS.filter((kind) => kindSpec(kind).group === group).map((kind) => {
                        const spec = kindSpec(kind)
                        const active = form.kind === kind
                        const creatable = canCreateKind(spec)
                        return (
                          <button
                            key={kind}
                            type="button"
                            onClick={() => creatable && setForm({ ...form, kind })}
                            disabled={!creatable}
                            aria-pressed={active}
                            title={spec.available ? spec.hint : `${spec.hint} ${spec.pending || ''}`}
                            className={`rounded-xl border p-3 text-left transition ${
                              active ? 'border-lb-accent-500 bg-lb-accent-50 ring-1 ring-lb-accent-500' : 'border-slate-200 hover:border-lb-accent-300'
                            } ${creatable ? '' : 'cursor-not-allowed opacity-55'}`}
                          >
                            <div className={`grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br ${spec.accent} text-white`}>
                              <KindIcon kind={kind} size={15} />
                            </div>
                            <div className="mt-2 text-lb-sm font-bold leading-tight">{spec.short}</div>
                            {!spec.available && (
                              <div className="mt-0.5 text-lb-2xs text-slate-500">{spec.draftable ? 'Sin editor propio aún' : 'En preparación'}</div>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
                {!kindSpec(form.kind).available && kindSpec(form.kind).draftable && (
                  <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-lb-xs leading-relaxed text-sky-900">
                    {kindSpec(form.kind).label}: {kindSpec(form.kind).pending}
                  </p>
                )}

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <label className="text-lb-sm">
                    <span className="mb-1 block font-semibold text-slate-600">Título</span>
                    <input
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      placeholder="Clima y cultura organizacional"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-lb-base"
                    />
                  </label>
                  <label className="text-lb-sm">
                    <span className="mb-1 block font-semibold text-slate-600">Curso</span>
                    <input
                      value={form.course}
                      onChange={(e) => setForm({ ...form, course: e.target.value })}
                      placeholder="Gerencia del talento humano"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-lb-base"
                    />
                  </label>
                  <label className="text-lb-sm">
                    <span className="mb-1 block font-semibold text-slate-600">Unidad o módulo</span>
                    <input
                      value={form.unit}
                      onChange={(e) => setForm({ ...form, unit: e.target.value })}
                      placeholder="Módulo 2"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-lb-base"
                    />
                  </label>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <button
                    onClick={createResource}
                    disabled={busy === 'resource' || !form.title.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-lb-accent-600 px-4 py-2 text-lb-sm font-bold text-white disabled:opacity-50"
                  >
                    {busy === 'resource' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Crear y abrir el builder
                  </button>
                  <button onClick={() => setShowNew(false)} className="rounded-lg px-3 py-2 text-lb-sm font-semibold text-slate-500 hover:bg-slate-100">
                    Cancelar
                  </button>
                </div>
              </section>
            )}

            <div className="mb-4 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar en la biblioteca…"
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-lb-base"
                />
              </div>
              <select
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-lb-sm"
                aria-label="Filtrar por tipo"
              >
                <option value="">Todos los tipos</option>
                {LB_RESOURCE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kindSpec(kind).label} {countByKind.get(kind) ? `(${countByKind.get(kind)})` : ''}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-lb-sm"
                aria-label="Filtrar por estado de publicación"
              >
                <option value="">Publicación: todos</option>
                {LB_STATUSES.filter((status) => status !== 'REVIEW' || resources.some((row) => row.status === 'REVIEW'))
                  .map((status) => <option key={status} value={status}>{LB_STATUS_LABEL[status]}</option>)}
              </select>
              {mineCount > 0 && (
                <button
                  onClick={() => setMineOnly((value) => !value)}
                  aria-pressed={mineOnly}
                  title="Recursos en los que la etapa en curso te toca escribirla o aprobarla"
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-lb-sm font-bold transition ${
                    mineOnly ? 'border-lb-accent-600 bg-lb-accent-600 text-white' : 'border-lb-accent-200 bg-lb-accent-50 text-lb-accent-700 hover:bg-lb-accent-100'
                  }`}
                >
                  Me toca · {mineCount}
                </button>
              )}
              {(query || kindFilter || statusFilter || mineOnly) && (
                <button
                  onClick={() => { setQuery(''); setKindFilter(''); setStatusFilter(''); setMineOnly(false) }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-lb-sm font-semibold text-slate-500 hover:bg-slate-100"
                >
                  <Layers size={14} /> Limpiar
                </button>
              )}
              {canBoard && !inTrash && (
                <Segmented
                  className="ml-auto"
                  value={view}
                  onChange={setView}
                  items={[
                    { key: 'library', label: 'Biblioteca', icon: LayoutGrid },
                    { key: 'board', label: 'Tablero', icon: Columns3 },
                  ]}
                />
              )}
            </div>

            {inTrash ? (
              <TrashView
                workspace={current}
                pathOf={(folderId) => pathTo(folderId).map((folder) => folder.name).join(' / ')}
                onBack={() => openFolder(null)}
                onChanged={() => void loadLibrary(current.code)}
              />
            ) : (
            <>
            {/* Migas de pan: dónde se está, y cada nivel es un sitio donde soltar. */}
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <nav aria-label="Carpetas" className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-lb-base">
                <button
                  onClick={() => openFolder(null)}
                  {...dropProps(null)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold transition ${
                    dropOn === '__root' ? 'bg-lb-accent-100 text-lb-accent-700 ring-2 ring-lb-accent-300' : here ? 'text-slate-500 hover:bg-slate-100' : 'text-slate-800'
                  }`}
                >
                  <Home size={14} /> {current.name}
                </button>
                {can(role, 'workspace.manage') && !here && (
                  <button onClick={renameWorkspace} title="Renombrar workspace" aria-label="Renombrar workspace"
                    className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-lb-accent-600">
                    <Pencil size={13} />
                  </button>
                )}
                {pathTo(here).map((folder, index, all) => (
                  <span key={folder.id} className="inline-flex items-center gap-1">
                    <ChevronRight size={14} className="text-slate-300" />
                    <button
                      onClick={() => openFolder(folder.id)}
                      {...dropProps(folder.id)}
                      title={`${folderSpec(folder.type).label} · ${folder.name}`}
                      className={`inline-flex max-w-[16rem] items-center gap-1.5 rounded-lg px-2 py-1 font-semibold transition ${
                        dropOn === folder.id ? 'bg-lb-accent-100 text-lb-accent-700 ring-2 ring-lb-accent-300'
                          : index === all.length - 1 ? 'text-slate-800' : 'text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      {folderSpec(folder.type).type !== 'CARPETA' && (
                        <span className="shrink-0 text-slate-500"><FolderTypeIcon type={folder.type} size={13} /></span>
                      )}
                      <span className="truncate">{folder.name}</span>
                    </button>
                  </span>
                ))}
              </nav>
              {manageFolders && currentFolder && (
                <div className="flex items-center gap-1">
                  <button onClick={() => editFolder(currentFolder)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-lb-sm font-semibold text-slate-600 hover:bg-slate-100">
                    <Pencil size={13} /> Editar
                  </button>
                  <button onClick={() => setMoving({ type: 'folder', id: currentFolder.id, label: currentFolder.name })} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-lb-sm font-semibold text-slate-600 hover:bg-slate-100">
                    <FolderInput size={13} /> Mover
                  </button>
                  <button onClick={() => deleteFolder(currentFolder)} aria-label="Eliminar carpeta" title="Eliminar carpeta" className="grid h-8 w-8 place-items-center rounded-lg border border-slate-300 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600">
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
              {manageFolders && (
                <button onClick={createFolder} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-lb-sm font-bold text-white hover:bg-slate-700">
                  <FolderPlus size={14} /> Nueva carpeta
                </button>
              )}
              {can(role, 'resource.delete') && (
                <button onClick={openTrash} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-sm font-semibold text-slate-600 hover:bg-slate-100">
                  <Trash2 size={13} /> Papelera
                </button>
              )}
            </div>

            {/*
              Un programa o un curso abre con su planeación: es el contrato del
              que parten sus recursos. Se ve aunque esté vacía, para quien puede
              escribirla; quien solo lee la ve cuando hay algo.
            */}
            {!filtrando && currentFolder && folderSpec(currentFolder.type).planning
              && (can(role, 'planning.manage') || (can(role, 'comment.view') && (currentFolder.planning?.filled ?? 0) > 0)) && (() => {
              const spec = folderSpec(currentFolder.type)
              const progress = currentFolder.planning
              const filled = progress?.filled ?? 0
              return (
                <section className="mb-5 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border ${spec.tone}`}><FolderTypeIcon type={currentFolder.type} size={20} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500">{spec.label} · Planeación pedagógica</div>
                    <div className="mt-0.5 text-lb-sm text-slate-600">
                      {filled === 0
                        ? 'Opcional. Define resultados de aprendizaje, metodología y referentes: de aquí parten los recursos y actividades del ' + spec.label.toLowerCase() + ', y la IA la usa como contexto.'
                        : `${filled} de ${progress?.total} campos definidos. Los recursos de adentro la usan como punto de partida.`}
                    </div>
                    {filled > 0 && (
                      <div className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                        <div className="h-full rounded-full bg-lb-accent-500" style={{ width: `${(filled / (progress?.total || 1)) * 100}%` }} />
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => setPlanningFor(currentFolder)}
                    className={filled === 0 && can(role, 'planning.manage')
                      ? 'inline-flex h-9 items-center gap-1.5 rounded-lg bg-lb-accent-600 px-4 text-lb-sm font-bold text-white shadow-sm hover:bg-lb-accent-500'
                      : 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-4 text-lb-sm font-semibold text-slate-700 hover:bg-slate-50'}
                  >
                    <ClipboardCheck size={15} /> {filled === 0 ? 'Planear el ' + spec.label.toLowerCase() : 'Abrir la planeación'}
                  </button>
                </section>
              )
            })()}

            {view === 'board' && canBoard ? (
              <FlowBoard
                resources={boardResources}
                role={role}
                onOpen={(resource) => navigate(`/ecosistema/learning/${resource.workspaceCode}/${resource.code}`)}
                emptyHint={here
                  ? 'Sube a una carpeta más alta, o vuelve a la biblioteca para ver los recursos de esta.'
                  : 'Un recurso entra al flujo cuando se le sube un documento o se cambia el estado de una etapa.'}
              />
            ) : filtrando ? (
              filtered.length === 0 ? (
                <div className="grid min-h-[30vh] place-items-center rounded-2xl border border-dashed border-slate-300 text-center">
                  <div>
                    <div className="text-sm font-semibold text-slate-600">Nada coincide con el filtro</div>
                    <div className="mt-1 text-lb-sm text-slate-500">Se buscó en todas las carpetas. Ajusta la búsqueda.</div>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mb-3 text-lb-sm text-slate-500">
                    {filtered.length} resultado{filtered.length === 1 ? '' : 's'} en todas las carpetas
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filtered.map((resource) => renderCard(resource, true))}
                  </div>
                </>
              )
            ) : subfolders.length === 0 && resourcesHere.length === 0 ? (
              <div
                {...dropProps(here)}
                className="grid min-h-[30vh] place-items-center rounded-2xl border border-dashed border-slate-300 text-center"
              >
                <div className="px-6">
                  <div className="text-sm font-semibold text-slate-600">
                    {libraryLoading ? 'Cargando la biblioteca…' : here ? 'Esta carpeta está vacía' : resources.length ? 'No hay nada en la raíz' : 'La biblioteca está vacía'}
                  </div>
                  <div className="mt-1 text-lb-sm text-slate-500">
                    {libraryLoading ? '' : manageFolders
                      ? 'Crea una subcarpeta, crea un recurso aquí o arrastra recursos hasta esta carpeta.'
                      : can(role, 'resource.create')
                      ? 'Crea un recurso con el botón de arriba.'
                      : role === 'GUEST' ? 'Aquí aparecerán los recursos publicados de este workspace.' : 'Aquí aparecerán los recursos de este workspace.'}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {subfolders.length > 0 && (
                  <div className="mb-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    {subfolders.map((folder) => {
                      const total = deepCount(folder.id)
                      const inner = folders.filter((row) => row.parentId === folder.id).length
                      return (
                        <div
                          key={folder.id}
                          {...dragProps({ type: 'folder', id: folder.id })}
                          {...dropProps(folder.id)}
                          onClick={() => openFolder(folder.id)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openFolder(folder.id) }}
                          title={folder.name}
                          className={`group relative flex cursor-pointer items-center gap-3 rounded-xl border bg-white px-3.5 py-3 transition hover:border-lb-accent-400 hover:shadow-sm ${
                            dropOn === folder.id ? 'border-lb-accent-500 bg-lb-accent-50 ring-2 ring-lb-accent-200' : 'border-slate-200'
                          }`}
                        >
                          <span className={`grid h-9 w-9 flex-none place-items-center rounded-xl border ${
                            folderSpec(folder.type).type === 'CARPETA' ? 'border-lb-accent-100 bg-lb-accent-50 text-lb-accent-600' : folderSpec(folder.type).tone
                          }`}>
                            {dropOn === folder.id ? <FolderOpen size={17} /> : <FolderTypeIcon type={folder.type} size={17} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            {/* El nombre completo, en dos líneas: «Gerencia de…» tres veces no
                                dice cuál es cuál. */}
                            <span className="line-clamp-2 text-lb-base font-bold leading-snug tracking-tight text-slate-800">{folder.name}</span>
                            <span className="block text-lb-xs text-slate-500">
                              {folderSpec(folder.type).type !== 'CARPETA' && <b className="font-semibold text-slate-600">{folderSpec(folder.type).label} · </b>}
                              {total} recurso{total === 1 ? '' : 's'}
                              {inner > 0 && <> · {inner} carpeta{inner === 1 ? '' : 's'}</>}
                            </span>
                            {folder.planning && folder.planning.filled > 0 && (
                              <span className="mt-1 inline-flex items-center gap-1 text-lb-2xs font-semibold text-lb-accent-700">
                                <ClipboardCheck size={11} /> Planeación {folder.planning.filled}/{folder.planning.total}
                              </span>
                            )}
                          </span>
                          {manageFolders && (
                            // Las acciones flotan sobre la tarjeta al pasar el ratón: antes
                            // reservaban su ancho aunque estuvieran ocultas y
                            // cortaban el nombre a una docena de letras.
                            <span className="absolute right-1.5 top-1.5 flex items-center rounded-full bg-white/95 opacity-0 shadow-sm ring-1 ring-slate-200 transition group-hover:opacity-100 focus-within:opacity-100" onClick={(e) => e.stopPropagation()}>
                              <button onClick={() => editFolder(folder)} title="Editar" aria-label={`Editar ${folder.name}`}
                                className="grid h-7 w-7 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-lb-accent-600">
                                <Pencil size={13} />
                              </button>
                              <button onClick={() => setMoving({ type: 'folder', id: folder.id, label: folder.name })} title="Mover" aria-label={`Mover ${folder.name}`}
                                className="grid h-7 w-7 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-lb-accent-600">
                                <FolderInput size={13} />
                              </button>
                              <button onClick={() => deleteFolder(folder)} title="Eliminar" aria-label={`Eliminar ${folder.name}`}
                                className="grid h-7 w-7 place-items-center rounded-full text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                                <Trash2 size={13} />
                              </button>
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                {resourcesHere.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {resourcesHere.map((resource) => renderCard(resource))}
                  </div>
                )}
                {manageFolders && subfolders.length > 0 && resourcesHere.length === 0 && (
                  <p className="text-lb-sm text-slate-500">Arrastra un recurso sobre una carpeta para moverlo, o usa el botón de mover de su tarjeta.</p>
                )}
              </>
            )}

            </>
            )}

            {/* Lo que este workspace todavía no puede producir, dicho sin rodeos. */}
            {can(role, 'resource.create') && LB_RESOURCE_KINDS.some((kind) => !canCreateKind(kindSpec(kind))) && (
              <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-center gap-2 text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500">
                  <AlertTriangle size={13} /> En preparación
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {LB_RESOURCE_KINDS.filter((kind) => !canCreateKind(kindSpec(kind))).map((kind) => {
                    const spec = kindSpec(kind)
                    return (
                      <div key={kind} className="flex items-start gap-2 text-lb-sm text-slate-500">
                        <span className="mt-0.5 text-slate-300"><KindIcon kind={kind} size={14} /></span>
                        <span><b className="text-slate-600">{spec.label}:</b> {spec.pending}</span>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {moving && current && (
        <MoveDialog
          title={`Mover «${moving.label}»`}
          folders={folders}
          excluded={moving.type === 'folder' ? moving.id : null}
          current={moving.type === 'folder'
            ? folderById.get(moving.id)?.parentId ?? null
            : resources.find((row) => row.id === moving.id)?.folderId ?? null}
          rootLabel={current.name}
          reasonFor={moving.type === 'folder' ? (folderId) => moveError(folders, moving.id, folderId) : undefined}
          onPick={(folderId) => moveTo(moving, folderId)}
          onClose={() => setMoving(null)}
        />
      )}

      {folderDialog && current && (
        <FolderDialog
          folders={folders}
          parentId={here}
          folder={folderDialog.folder}
          onSubmit={submitFolder}
          onClose={() => setFolderDialog(null)}
        />
      )}

      {planningFor && current && (
        <PlanningPanel
          folder={planningFor}
          workspaceName={current.name}
          canEdit={can(role, 'planning.manage')}
          onClose={() => setPlanningFor(null)}
          onSaved={() => { setSuggested(null); void loadLibrary(current.code) }}
        />
      )}

      {panelOpen && current && (
        <WorkspacePanel
          workspace={current}
          onClose={() => setPanelOpen(false)}
          onChanged={() => { void loadWorkspaces(); void loadLibrary(current.code) }}
          onRemoved={() => { setPanelOpen(false); navigate('/ecosistema/learning'); void loadWorkspaces() }}
        />
      )}
    </div>
  )
}

/** Elegir carpeta de destino: el árbol entero, con la raíz arriba. */
function MoveDialog({
  title, folders, excluded, current, rootLabel, reasonFor, onPick, onClose,
}: {
  title: string
  /** Por qué no se puede soltar ahí (niveles, tipos), o null si se puede. */
  reasonFor?: (folderId: string | null) => string | null
  folders: FolderRow[]
  /** Carpeta que se mueve: ni ella ni sus hijas pueden ser destino. */
  excluded: string | null
  /** Dónde está ahora, para marcarlo. */
  current: string | null
  rootLabel: string
  onPick: (folderId: string | null) => void
  onClose: () => void
}) {
  const ids = new Set(folders.map((folder) => folder.id))
  const parentOf = (folder: FolderRow) => (folder.parentId && ids.has(folder.parentId) ? folder.parentId : null)
  const here = current && ids.has(current) ? current : null

  const rows: Array<{ folder: FolderRow; depth: number; blocked: boolean }> = []
  const walk = (id: string | null, depth: number, blocked: boolean) => {
    const children = folders
      .filter((folder) => parentOf(folder) === id)
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }))
    for (const folder of children) {
      const isBlocked = blocked || folder.id === excluded
      rows.push({ folder, depth, blocked: isBlocked })
      walk(folder.id, depth + 1, isBlocked)
    }
  }
  walk(null, 1, false)

  const option = (label: string, id: string | null, depth: number, blocked: boolean, type?: string | null) => {
    const reason = !blocked && here !== id ? reasonFor?.(id) ?? null : null
    return (
      <button
        key={id ?? '__root'}
        disabled={blocked || here === id || !!reason}
        onClick={() => onPick(id)}
        title={reason || undefined}
        style={{ paddingLeft: 12 + depth * 18 }}
        className="flex w-full items-center gap-2 rounded-lg py-2 pr-3 text-left text-lb-base hover:bg-lb-accent-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
      >
        {id ? <span className="flex-none text-lb-accent-500"><FolderTypeIcon type={type} size={15} /></span> : <Home size={15} className="flex-none text-slate-500" />}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {here === id && <span className="flex-none text-lb-2xs text-slate-500">aquí está</span>}
        {reason && <span className="max-w-[45%] flex-none truncate text-lb-2xs text-slate-500">{reason}</span>}
      </button>
    )
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="flex max-h-[80vh] w-full max-w-md flex-col rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          <FolderInput size={17} className="text-lb-accent-600" />
          <h2 className="min-w-0 flex-1 truncate text-lb-lg font-bold">{title}</h2>
          <button onClick={onClose} aria-label="Cerrar" className="text-slate-500 hover:text-slate-700"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {option(`${rootLabel} (raíz)`, null, 0, false)}
          {rows.map(({ folder, depth, blocked }) => option(folder.name, folder.id, depth, blocked, folder.type))}
          {rows.length === 0 && <p className="px-3 py-2 text-lb-sm text-slate-500">Todavía no hay carpetas. Créalas con «Nueva carpeta».</p>}
        </div>
      </div>
    </div>
  )
}

/**
 * La papelera del workspace: lo eliminado espera aquí TRASH_DAYS días, sin
 * verse en la biblioteca, en su enlace ni en la revisión. Se restaura tal como
 * estaba —su carpeta, su estado, su enlace— o se elimina del todo.
 */
function TrashView({
  workspace, pathOf, onBack, onChanged,
}: {
  workspace: WorkspaceRow
  pathOf: (folderId: string | null | undefined) => string
  onBack: () => void
  onChanged: () => void
}) {
  const { confirm, dialogs } = useDialogs()
  const [rows, setRows] = useState<TrashRow[] | null>(null)
  const [days, setDays] = useState(30)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      const payload = await learningApi.resources.trash(workspace.id)
      setRows(payload.resources || [])
      setDays(payload.days || 30)
    } catch (e: any) { setError(e.message); setRows([]) }
  }, [workspace.id])
  useEffect(() => { void load() }, [load])

  const act = async (key: string, task: () => Promise<{ warning?: string | null } | unknown>, done: string) => {
    setBusy(key); setError(''); setNotice('')
    try {
      const result = (await task()) as { warning?: string | null } | undefined
      setNotice(result?.warning || done)
      await load()
      onChanged()
    } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }

  const restore = (row: TrashRow) =>
    act(row.id, () => learningApi.resources.untrash(row.id), `«${row.title}» volvió a la biblioteca.`)

  const purge = async (row: TrashRow) => {
    const ok = await confirm(
      `¿Eliminar «${row.title}» definitivamente?\n\nSe eliminan su guion, sus versiones, sus comentarios, sus insumos y sus archivos. No se puede deshacer.`,
      { title: 'Eliminar definitivamente', okLabel: 'Eliminar', danger: true }
    )
    if (ok) await act(row.id, () => learningApi.resources.purge(row.id), `«${row.title}» se eliminó definitivamente.`)
  }

  const empty = async () => {
    if (!rows?.length) return
    const ok = await confirm(
      `¿Vaciar la papelera de ${workspace.name}?\n\nSe eliminan definitivamente ${rows.length} recurso(s). No se puede deshacer.`,
      { title: 'Vaciar papelera', okLabel: 'Vaciar', danger: true }
    )
    if (ok) await act('empty', () => learningApi.resources.emptyTrash(workspace.id), 'La papelera quedó vacía.')
  }

  const day = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <section>
      {dialogs}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-lb-base font-semibold text-slate-500 hover:bg-slate-100">
          <Home size={14} /> {workspace.name}
        </button>
        <ChevronRight size={14} className="text-slate-300" />
        <span className="inline-flex items-center gap-1.5 text-lb-base font-semibold text-slate-800">
          <Trash2 size={14} /> Papelera{rows ? ` · ${rows.length}` : ''}
        </span>
        <div className="flex-1" />
        {!!rows?.length && (
          <button
            onClick={empty}
            disabled={!!busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 text-lb-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          >
            {busy === 'empty' ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} Vaciar papelera
          </button>
        )}
      </div>

      <p className="mb-3 text-lb-sm text-slate-500">
        Lo eliminado espera aquí {days} días antes de borrarse del todo. Mientras tanto no aparece en la biblioteca, en su
        enlace público ni en la revisión, y se puede restaurar tal como estaba.
      </p>
      {error && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-lb-sm text-rose-700">{error}</div>}
      {notice && <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-lb-sm text-emerald-800">{notice}</div>}

      {rows === null ? (
        <div className="grid min-h-[20vh] place-items-center"><Loader2 className="animate-spin text-slate-500" /></div>
      ) : rows.length === 0 ? (
        <div className="grid min-h-[30vh] place-items-center rounded-2xl border border-dashed border-slate-300 text-center">
          <div className="text-sm font-semibold text-slate-500">La papelera está vacía</div>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {rows.map((row) => (
            <div key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-slate-100 text-slate-500">
                <KindIcon kind={row.kind} size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-lb-base font-bold text-slate-800">
                  {row.clientCode && <span className="mr-1.5 font-mono text-lb-xs text-lb-accent-600">{row.clientCode}</span>}
                  {row.title}
                </div>
                <div className="truncate text-lb-xs text-slate-500">
                  {kindSpec(row.kind).short} · {pathOf(row.folderId) || 'Raíz'} · eliminado el {day(row.deletedAt)}
                  {row.deletedByName ? ` por ${row.deletedByName}` : ''}
                </div>
                <div className="text-lb-xs text-amber-700">Se borra del todo el {day(row.purgeAt)}</div>
              </div>
              <button
                onClick={() => restore(row)}
                disabled={!!busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {busy === row.id ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Restaurar
              </button>
              <button
                onClick={() => purge(row)}
                disabled={!!busy}
                title="Eliminar definitivamente"
                aria-label={`Eliminar definitivamente ${row.title}`}
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
