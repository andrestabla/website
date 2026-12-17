/**
 * Learning Builder — editor del guion.
 *
 * Izquierda: portada y pantallas (el índice del recurso). Derecha: los bloques
 * de lo seleccionado. La paleta sale de las directivas instruccionales del
 * workspace, así que nunca se puede insertar algo que el cliente no admite: la
 * restricción se ve antes de escribir, no al validar.
 *
 * Cada bloque se muestra como lo verá el estudiante —con el color, la
 * tipografía y el aire del cliente— y el formulario se abre debajo al pulsar
 * «Editar». Es la misma caja que se publica, no una imitación: la pinta el
 * motor de render (BlockPreview), de modo que no pueden separarse.
 */
import { createImage, ImageGenerateButton, ImageUploadButton, ResourceIdContext, type ImageChoice } from './ImageUpload'
import { ImageChooser } from './ImageChooser'
import { altFromBrief } from '../lib/issue-fix'
import { useEffect, useContext, useMemo, useRef, useState } from 'react'
import {
  ChevronDown, ChevronUp, Copy, GripVertical, Plus, Trash2, AlertTriangle, Image as ImageIcon,
  MessageSquare, Pencil, Eye, Rows3, Presentation, X, LayoutList, MonitorPlay, Sparkles, Loader2,
} from 'lucide-react'
import { Segmented } from '../ui'
import { BlockPreview } from './BlockPreview'
import { LiveEditor, type LiveHandle, type LiveMessage } from './LiveEditor'
import { CoverArt, CoverDecision, type CoverArtActions } from './CoverArt'
import { coverMedia } from '../lib/common'
import { FindButton, FindPanel, useFind } from './FindPanel'
import { conversionsFor, convertBlock } from '../lib/convert'
import { freshBlock, putClip, readClip } from '../lib/clip'
import { useAssist } from './LiveAssist'
import { useLiveImages } from './LiveImages'
import { setAtPath } from './ProducedEditor'
import {
  LB_BLOCK_SPECS, defaultVariant, newId, sanitizeBlock,
  type LbBlock, type LbBlockType, type LbContent, type LbIssue, type LbItem, type LbLesson,
} from '../lib/blocks'
import type { LbDirectives } from '../lib/directives'

export const GROUP_LABEL: Record<string, string> = {
  texto: 'Texto',
  medios: 'Medios',
  interaccion: 'Interacción',
  evaluacion: 'Evaluación',
  estructura: 'Estructura',
}

const ITEM_FIELD_LABEL: Record<string, string> = {
  title: 'Título',
  description: 'Texto',
  media: 'Imagen',
  kind: 'Tipo de paso',
  date: 'Fecha',
  pileId: 'Categoría',
  correct: 'Correcta',
  match: 'Pareja',
  feedback: 'Retroalimentación',
  back: 'Reverso',
  url: 'Dirección (https://…)',
  x: 'Posición horizontal (0–100)',
  y: 'Posición vertical (0–100)',
}

/** Bloques cuyo texto es un título de una línea. */
const ONE_LINE = new Set(['heading', 'continue', 'table', 'objectives', 'carousel', 'audio', 'links', 'compare', 'embed'])

const inputCls = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-lb-base focus:border-lb-accent-500 focus:outline-none'
const areaCls = `${inputCls} leading-relaxed`

export function emptyBlock(type: LbBlockType): LbBlock {
  const spec = LB_BLOCK_SPECS[type]
  const block: LbBlock = { id: newId('b'), type }
  const variant = defaultVariant(type)
  if (variant) block.variant = variant
  if (spec.fields.includes('items')) {
    block.items = [{ id: newId('i'), title: '' }, { id: newId('i'), title: '' }]
  }
  if (spec.fields.includes('piles')) {
    block.piles = [{ id: newId('p'), title: 'Categoría A' }, { id: newId('p'), title: 'Categoría B' }]
  }
  return block
}

/** ¿Está el bloque como recién nacido? Entonces se abre en modo edición. */
function isEmptyBlock(block: LbBlock): boolean {
  if (block.text?.trim() || block.caption?.trim() || block.media?.url) return false
  return !(block.items || []).some((item) => item.title?.trim() || item.description?.trim())
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list
  const copy = [...list]
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}

/** Qué tiene abierto el panel de opciones del editor sobre el recurso. */
type LivePanel =
  | { type: 'cover' }
  | { type: 'lesson'; lessonId: string }
  | { type: 'block'; lessonId: string; blockId: string }
  | { type: 'add'; lessonId: string; index: number }
  | { type: 'convert'; lessonId: string; blockId: string }

/** Cómo nace un elemento añadido sobre el recurso, según el componente. */
const NEW_ITEM: Partial<Record<LbBlockType, string>> = { list: 'Nuevo elemento', accordion: 'Nueva sección', process: 'Nuevo paso', timeline: 'Nuevo hito' }

export function GuionEditor({
  kind,
  title,
  workspaceName,
  content,
  directives,
  issues,
  onChange,
  commentsByAnchor,
  onOpenComments,
}: {
  /** El tipo del recurso: decide qué plantilla de producción se ofrece. */
  kind?: string
  /** Título del recurso y nombre del espacio: los usa el recurso al pintarse. */
  title?: string
  workspaceName?: string
  content: LbContent
  directives: LbDirectives
  issues: LbIssue[]
  onChange: (next: LbContent) => void
  /** Hilos de revisión por ancla; ausente cuando el rol no los ve. */
  commentsByAnchor?: Map<string, { total: number; open: number }>
  /** Abre la revisión en la pieza señalada. */
  onOpenComments?: (anchor: string) => void
}) {
  const instructional = directives.instructional
  const [selected, setSelected] = useState<string>('cover')
  // Dónde se inserta el componente que se elija: null = biblioteca cerrada.
  const [palette, setPalette] = useState<number | null>(null)
  // El editor es el recurso ya producido; la lista de bloques queda como vista alterna.
  const [mode, setMode] = useState<'live' | 'list'>(() => {
    try { return sessionStorage.getItem('lbEditorModo') === 'list' ? 'list' : 'live' } catch { return 'live' }
  })
  const switchMode = (next: 'live' | 'list') => {
    setMode(next); setPanel(null)
    try { sessionStorage.setItem('lbEditorModo', next) } catch { /* sin almacenamiento, no se recuerda */ }
  }
  const [panel, setPanel] = useState<LivePanel | null>(null)
  const finder = useFind()
  // La búsqueda y las opciones comparten sitio: manda lo último que se abrió.
  const { nonce: asked, hide: hideFinder } = finder
  useEffect(() => { if (asked) setPanel(null) }, [asked])
  useEffect(() => { if (panel) hideFinder() }, [panel, hideFinder])
  const converts = useMemo(
    () => content.lessons.flatMap((row) => row.blocks.filter((block) => conversionsFor(block, instructional.blocks).length).map((block) => `block:${block.id}`)),
    [content.lessons, instructional.blocks]
  )
  const live = useRef<LiveHandle>(null)
  // Las imágenes que el guion pidió y nadie ha puesto: se pueden crear de una vez.
  const resourceId = useContext(ResourceIdContext)
  const latest = useRef(content)
  latest.current = content
  const missing = useMemo(
    () => content.lessons.flatMap((row) => row.blocks.filter((block) => (block.type === 'image' || block.type === 'hotspots') && !block.media?.url && (block.brief || '').trim().length >= 8)),
    [content.lessons]
  )
  const [making, setMaking] = useState<{ done: number; total: number } | null>(null)
  const [makeError, setMakeError] = useState('')
  const [choosing, setChoosing] = useState<Array<{ key: string; brief: string; where?: string }> | null>(null)
  const makeMissing = async (choices: Record<string, ImageChoice>) => {
    setChoosing(null)
    if (!resourceId || making) return
    const queue = missing.filter((block) => choices[block.id]).map((block) => ({ id: block.id, brief: block.brief || '' }))
    setMakeError(''); setMaking({ done: 0, total: queue.length })
    let failed = 0
    for (let i = 0; i < queue.length; i += 1) {
      try {
        const { url, alt } = await createImage(resourceId, queue[i].brief, choices[queue[i].id])
        const now = latest.current
        const next = { ...now, lessons: now.lessons.map((row) => ({ ...row, blocks: row.blocks.map((block) => (block.id === queue[i].id && !block.media?.url ? { ...block, media: { url, alt: alt || altFromBrief(queue[i].brief) } } : block)) })) }
        latest.current = next
        onChange(next)
      } catch (e: any) {
        failed += 1
        setMakeError(`${failed} de ${queue.length} no se pudieron crear. ${e?.message || ''}`.trim())
      }
      setMaking({ done: i + 1, total: queue.length })
    }
    setMaking(null)
  }
  const meta = useMemo(() => ({ title: title || content.cover?.title || '', workspaceName: workspaceName || '' }), [title, workspaceName, content.cover?.title])

  const lesson = useMemo(
    () => content.lessons.find((candidate) => candidate.id === selected) || null,
    [content.lessons, selected]
  )
  const issuesByLesson = useMemo(() => {
    const map = new Map<string, number>()
    for (const issue of issues) {
      if (issue.level !== 'error' || !issue.lessonId) continue
      map.set(issue.lessonId, (map.get(issue.lessonId) || 0) + 1)
    }
    return map
  }, [issues])
  const blockIssues = useMemo(() => {
    const map = new Map<string, LbIssue[]>()
    for (const issue of issues) {
      if (!issue.blockId) continue
      map.set(issue.blockId, [...(map.get(issue.blockId) || []), issue])
    }
    return map
  }, [issues])

  const setLessons = (lessons: LbLesson[]) => onChange({ ...content, lessons })
  const patchLesson = (id: string, patch: Partial<LbLesson>) =>
    setLessons(content.lessons.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  const patchBlocks = (lessonId: string, blocks: LbBlock[]) => patchLesson(lessonId, { blocks })

  const addLesson = () => {
    const created: LbLesson = { id: newId('l'), title: `${instructional.lessonLabel} ${content.lessons.length + 1}`, blocks: [] }
    setLessons([...content.lessons, created])
    setSelected(created.id)
  }

  const removeLesson = (id: string) => {
    const remaining = content.lessons.filter((row) => row.id !== id)
    setLessons(remaining)
    setSelected(remaining[0]?.id || 'cover')
  }

  const addBlock = (type: LbBlockType) => {
    if (!lesson) return
    const blocks = [...lesson.blocks]
    blocks.splice(palette ?? blocks.length, 0, emptyBlock(type))
    patchBlocks(lesson.id, blocks)
    setPalette(null)
  }

  /** Dónde vive un componente, a partir de su ancla en el recurso. */
  const locate = (anchor: string) => {
    const id = anchor.replace(/^block:/, '')
    for (const row of content.lessons) {
      const index = row.blocks.findIndex((block) => block.id === id)
      if (index >= 0) return { lesson: row, index, block: row.blocks[index] }
    }
    return null
  }
  const panelFor = (anchor: string): LivePanel | null => {
    if (anchor === 'cover') return { type: 'cover' }
    if (anchor.startsWith('lesson:')) {
      const id = anchor.slice(7)
      return content.lessons.some((row) => row.id === id) ? { type: 'lesson', lessonId: id } : null
    }
    const at = locate(anchor)
    return at ? { type: 'block', lessonId: at.lesson.id, blockId: at.block.id } : null
  }
  // ── Las imágenes, sobre el recurso ──
  const holdsImage = (block: LbBlock) => block.type === 'image' || block.type === 'hotspots'
  const images = useMemo(() => {
    const map: Record<string, boolean> = { cover: !!coverMedia(content.cover) }
    for (const row of content.lessons) for (const block of row.blocks) if (block.type === 'image' || block.type === 'hotspots') map[`block:${block.id}`] = !!block.media?.url
    return map
  }, [content])
  /** Un cambio que llega tarde se hace sobre el contenido de ese momento. */
  const commit = (next: LbContent) => { latest.current = next; onChange(next) }
  const pictures = useLiveImages({
    look: (anchor) => {
      const now = latest.current
      if (anchor === 'cover') return { media: now.cover?.media, source: 'stock', brief: `Imagen de portada para «${now.cover?.title || title || ''}». ${now.cover?.summary || now.cover?.subtitle || ''}`.trim().slice(0, 400) }
      for (const row of now.lessons) {
        const index = row.blocks.findIndex((block) => `block:${block.id}` === anchor)
        if (index < 0) continue
        const block = row.blocks[index]
        if (!holdsImage(block)) return null
        // Sin indicación, la imagen se busca por lo que se está contando justo antes.
        const around = [...row.blocks.slice(0, index)].reverse().find((candidate) => candidate.text?.trim())?.text || ''
        const brief = [block.brief, block.media?.alt, block.caption].find((text) => (text || '').trim().length >= 8)
        return { media: block.media, brief: brief || `Imagen para «${row.title}». ${around.slice(0, 260)}`.trim() }
      }
      return null
    },
    put: (anchor, media) => {
      const now = latest.current
      if (anchor === 'cover') { commit({ ...now, cover: { ...(now.cover || {}), media, art: 'image' } }); return true }
      const id = anchor.slice(6)
      if (!now.lessons.some((row) => row.blocks.some((block) => block.id === id))) return false
      commit({ ...now, lessons: now.lessons.map((row) => ({ ...row, blocks: row.blocks.map((block) => (block.id === id ? { ...block, media } : block)) })) })
      return true
    },
    insert: (anchor, before, media) => {
      const now = latest.current
      const created: LbBlock = { ...emptyBlock('image'), media }
      let done = false
      const lessons = now.lessons.map((row) => {
        const index = row.blocks.findIndex((block) => `block:${block.id}` === anchor)
        if (index < 0) return row
        done = true
        const blocks = [...row.blocks]
        blocks.splice(index + (before ? 0 : 1), 0, created)
        return { ...row, blocks }
      })
      if (!done) return null
      live.current?.go(`block:${created.id}`, true)
      commit({ ...now, lessons })
      return `block:${created.id}`
    },
  })
  const dressCover = (art: 'shapes' | 'image') => commit({ ...latest.current, cover: { ...(latest.current.cover || {}), art } })
  const coverArt: CoverArtActions = {
    enabled: pictures.enabled,
    shapes: () => dressCover('shapes'),
    image: () => dressCover('image'),
    bank: () => pictures.onImage({ type: 'image', op: 'choose', anchor: 'cover' }),
    upload: (file) => pictures.onImage({ type: 'image', op: 'upload', anchor: 'cover', file, at: 'replace' }),
  }
  // Las formas son de la lectura y del OVA; una lectura sin portada no las lleva.
  const undecided = pictures.enabled && !content.cover?.art && !content.cover?.media?.url && content.covers !== false
  const assist = useAssist<LbContent>({ latest, onChange: commit, onGo: (anchor) => live.current?.go(anchor, true) })
  /** Lo que se hace sobre el recurso llega aquí y cambia el contenido. */
  const onLive = (message: LiveMessage) => {
    if (message.type === 'assist') { setPanel(null); finder.hide(); assist.open(message.anchor); return }
    if (message.type === 'field') return
    if (message.type === 'edit' || message.type === 'add' || message.type === 'convert') assist.close()
    if (message.type === 'image' && message.op === 'shapes') { dressCover('shapes'); return }
    if (message.type === 'image') { pictures.onImage(message); return }
    if (message.type === 'find') { assist.close(); finder.show(); return }
    if (message.type === 'copy') {
      const at = locate(message.anchor)
      if (at) pictures.say(putClip('blocks', at.block) ? 'Copiado. Elige un componente y pégalo debajo, aquí o en otro recurso.' : 'El navegador no dejó copiar.')
      return
    }
    if (message.type === 'paste') {
      const at = locate(message.anchor)
      if (at) pasteAt(at.lesson.id, at.index + 1)
      else if (message.anchor.startsWith('lesson:')) pasteAt(message.anchor.slice(7), 0)
      return
    }
    if (message.type === 'convert') { const at = locate(message.anchor); if (at) setPanel({ type: 'convert', lessonId: at.lesson.id, blockId: at.block.id }); return }
    if (message.type === 'place') {
      // Arrastrado junto a otro componente, también de otra sección.
      const from = locate(message.anchor)
      if (!from || !locate(message.target) || message.anchor === message.target) return
      const lessons = content.lessons.map((row) => ({ ...row, blocks: row.blocks.filter((block) => block.id !== from.block.id) })).map((row) => {
        const index = row.blocks.findIndex((block) => `block:${block.id}` === message.target)
        if (index < 0) return row
        const blocks = [...row.blocks]
        blocks.splice(index + (message.before ? 0 : 1), 0, from.block)
        return { ...row, blocks }
      })
      live.current?.go(message.anchor, true)
      setLessons(lessons)
      return
    }
    if (message.type === 'item') {
      // Un elemento de una lista, un acordeón, un proceso o una línea de tiempo: se añade tras el elegido o se quita.
      const at = message.anchor ? locate(message.anchor) : null
      if (!at) return
      const list = at.block.items || []
      const id = message.path.split('/')[1]
      const index = id ? list.findIndex((item, i) => (item.id || String(i)) === id) : -1
      let items: LbItem[]
      let created: LbItem | null = null
      if (message.op === 'remove') {
        if (index < 0) return
        items = list.filter((_, i) => i !== index)
      } else if (message.op === 'add') {
        const noun = NEW_ITEM[at.block.type]
        if (!noun) return
        created = at.block.type === 'list'
          ? { id: newId('i'), title: noun }
          : { id: newId('i'), title: noun, description: '', ...(at.block.type === 'timeline' ? { date: '' } : {}) }
        items = list.map((item, i) => (i === index && message.value !== undefined ? { ...item, title: message.value } : item))
        items.splice(index < 0 ? items.length : index + 1, 0, created)
      } else return
      if (created) live.current?.go(message.anchor!, true, `items/${created.id}/title`)
      patchBlocks(at.lesson.id, at.lesson.blocks.map((row) => (row.id === at.block.id ? { ...row, items } : row)))
      return
    }
    if (message.type === 'select') {
      if (!message.anchor) return
      const next = panelFor(message.anchor)
      if (!next) return
      setSelected(next.type === 'cover' ? 'cover' : next.lessonId)
      // Con el panel abierto, tocar otra pieza lo lleva a ella.
      if (panel && panel.type !== 'add') setPanel(next)
      return
    }
    if (message.type === 'edit') { const next = panelFor(message.anchor); if (next) setPanel(next); return }
    if (message.type === 'text') {
      if (message.anchor === 'cover') { onChange({ ...content, cover: { ...(content.cover || {}), [message.field]: message.value } }); return }
      if (message.anchor.startsWith('lesson:')) { if (message.value) patchLesson(message.anchor.slice(7), { title: message.value }); return }
      const at = locate(message.anchor)
      // El campo llega como ruta dentro del bloque: «text», «caption», «items/ID/description».
      if (at) patchBlocks(at.lesson.id, at.lesson.blocks.map((row) => (row.id === at.block.id ? (setAtPath(row, message.field.split('/'), message.value) as LbBlock) : row)))
      return
    }
    if (message.type === 'add') {
      if (message.anchor.startsWith('lesson:')) {
        const row = content.lessons.find((candidate) => candidate.id === message.anchor.slice(7))
        if (row) setPanel({ type: 'add', lessonId: row.id, index: row.blocks.length })
        return
      }
      const at = locate(message.anchor)
      if (at) setPanel({ type: 'add', lessonId: at.lesson.id, index: at.index + (message.before ? 0 : 1) })
      return
    }
    const at = locate(message.anchor)
    if (!at) return
    if (message.type === 'move') patchBlocks(at.lesson.id, move(at.lesson.blocks, at.index, at.index + message.delta))
    else if (message.type === 'duplicate') {
      const blocks = [...at.lesson.blocks]
      blocks.splice(at.index + 1, 0, freshBlock(at.block))
      patchBlocks(at.lesson.id, blocks)
    } else if (message.type === 'remove') {
      patchBlocks(at.lesson.id, at.lesson.blocks.filter((row) => row.id !== at.block.id))
      setPanel((open) => (open?.type === 'block' && open.blockId === at.block.id ? null : open))
    }
  }
  /** Pega lo copiado, que puede venir de otro recurso o de otro workspace. */
  const pasteAt = (lessonId: string, index: number) => {
    const raw = readClip('blocks')
    const row = content.lessons.find((candidate) => candidate.id === lessonId)
    if (!raw || !row) { pictures.say('No hay ningún componente copiado.', 'error'); return }
    const block = sanitizeBlock(raw, instructional.blocks)
    if (!block) {
      const name = LB_BLOCK_SPECS[raw.type as LbBlockType]?.label || 'ese componente'
      pictures.say(`Las directivas de este workspace no admiten «${name}».`, 'error')
      return
    }
    const created = freshBlock(block)
    const blocks = [...row.blocks]
    blocks.splice(index, 0, created)
    live.current?.go(`block:${created.id}`, true)
    patchBlocks(lessonId, blocks)
    setPanel(null)
  }
  /** Va a una parte del recurso desde la búsqueda, en la vista que esté abierta. */
  const goTo = (anchor: string) => {
    const next = panelFor(anchor)
    if (!next) return
    setSelected(next.type === 'cover' ? 'cover' : next.lessonId)
    if (mode === 'live') { live.current?.go(anchor); return }
    window.setTimeout(() => document.querySelector(`[data-lb-row="${anchor}"]`)?.scrollIntoView({ block: 'center' }), 120)
  }
  /** Añade un componente en un punto del recurso y abre sus opciones. */
  const addBlockAt = (lessonId: string, index: number, type: LbBlockType) => {
    const row = content.lessons.find((candidate) => candidate.id === lessonId)
    if (!row) return
    const created = emptyBlock(type)
    const blocks = [...row.blocks]
    blocks.splice(index, 0, created)
    patchBlocks(lessonId, blocks)
    setPanel({ type: 'block', lessonId, blockId: created.id })
    window.setTimeout(() => live.current?.go(`block:${created.id}`), 700)
  }
  const pick = (id: string) => {
    setSelected(id)
    if (mode === 'live') live.current?.go(id === 'cover' ? 'cover' : `lesson:${id}`)
  }

  const paletteByGroup = useMemo(() => {
    const groups: Record<string, LbBlockType[]> = {}
    for (const type of instructional.blocks) {
      const group = LB_BLOCK_SPECS[type].group
      ;(groups[group] ||= []).push(type)
    }
    return groups
  }, [instructional.blocks])

  const library = (
    <div className="rounded-xl border border-lb-accent-200 bg-lb-accent-50/40 p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-lb-2xs font-black uppercase tracking-[0.14em] text-lb-accent-600">Biblioteca de componentes</span>
        <button onClick={() => setPalette(null)} className="text-lb-sm font-semibold text-slate-500 hover:text-slate-800">Cerrar</button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {Object.entries(paletteByGroup).map(([group, types]) => (
          <div key={group}>
            <div className="mb-1.5 text-lb-2xs font-bold uppercase tracking-wide text-slate-500">{GROUP_LABEL[group]}</div>
            <div className="space-y-1">
              {types.map((type) => (
                <button
                  key={type}
                  onClick={() => addBlock(type)}
                  title={LB_BLOCK_SPECS[type].hint}
                  className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-left text-lb-sm font-semibold text-slate-700 hover:border-lb-accent-400 hover:text-lb-accent-600"
                >
                  {LB_BLOCK_SPECS[type].label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <div className="relative grid h-full grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
      <div className="pointer-events-none absolute inset-0 z-20 md:left-[240px]">{pictures.dock}</div>
      {assist.panel}
      {finder.open && <FindPanel content={content} nonce={finder.nonce} onChange={onChange} onGo={goTo} onClose={finder.hide} />}
      {/* Índice */}
      <aside className="border-b border-slate-200 bg-slate-50 p-3 md:border-b-0 md:border-r">
        <button
          onClick={() => pick('cover')}
          className={`mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-lb-sm font-semibold ${
            selected === 'cover' ? 'bg-lb-accent-600 text-white' : 'text-slate-600 hover:bg-white'
          }`}
        >
          <ImageIcon size={14} /> Portada
        </button>
        <div className="mb-1 mt-3 px-3 text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500">
          {/* «Lección» → «Lecciones»: al añadir «es», la tilde de «-ón» se pierde. */}
          {/[aeiouáéíóú]$/i.test(instructional.lessonLabel) ? `${instructional.lessonLabel}s` : `${instructional.lessonLabel.replace(/ón$/, 'on').replace(/án$/, 'an').replace(/ín$/, 'in')}es`}
        </div>
        {content.lessons.map((row, index) => {
          const errors = issuesByLesson.get(row.id) || 0
          return (
            <div key={row.id} className="group flex items-center gap-1">
              <button
                onClick={() => pick(row.id)}
                className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-2 text-left text-lb-sm ${
                  selected === row.id ? 'bg-lb-accent-600 font-semibold text-white' : 'text-slate-600 hover:bg-white'
                }`}
              >
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-lb-2xs font-bold ${
                  selected === row.id ? 'bg-white/20' : 'bg-slate-200 text-slate-500'
                }`}>{index + 1}</span>
                <span className="truncate">{row.title}</span>
                {errors > 0 && <AlertTriangle size={13} className={selected === row.id ? 'text-amber-200' : 'text-amber-500'} />}
                <CommentBadge
                  counts={commentsByAnchor?.get(`lesson:${row.id}`)}
                  onOpen={onOpenComments && (() => onOpenComments(`lesson:${row.id}`))}
                  light={selected === row.id}
                />
              </button>
              <div className="flex shrink-0 opacity-0 transition group-hover:opacity-100">
                <button onClick={() => setLessons(move(content.lessons, index, index - 1))} className="grid h-6 w-5 place-items-center text-slate-500 hover:text-slate-700" aria-label="Subir">
                  <ChevronUp size={13} />
                </button>
                <button onClick={() => setLessons(move(content.lessons, index, index + 1))} className="grid h-6 w-5 place-items-center text-slate-500 hover:text-slate-700" aria-label="Bajar">
                  <ChevronDown size={13} />
                </button>
                <button onClick={() => removeLesson(row.id)} className="grid h-6 w-5 place-items-center text-slate-500 hover:text-rose-600" aria-label="Eliminar">
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          )
        })}
        <button
          onClick={addLesson}
          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-lb-sm font-semibold text-slate-500 hover:bg-white"
        >
          <Plus size={13} /> Añadir {instructional.lessonLabel.toLowerCase()}
        </button>
        {undecided && <CoverDecision actions={coverArt} />}
        {resourceId && (missing.length > 0 || making) && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
            <div className="text-lb-xs font-bold text-amber-900">
              {making ? `Poniendo imágenes: ${making.done} de ${making.total}` : `${missing.length === 1 ? 'Falta 1 imagen' : `Faltan ${missing.length} imágenes`} por poner`}
            </div>
            <p className="mt-0.5 text-lb-2xs leading-snug text-amber-900/80">Las directivas no dejan publicar con huecos de imagen. Para cada una decides si se dibuja o sale del banco de Magnific.</p>
            <button
              type="button"
              onClick={() => setChoosing(content.lessons.flatMap((row) => row.blocks.filter((block) => missing.includes(block)).map((block) => ({ key: block.id, brief: block.brief || '', where: row.title }))))}
              disabled={!!making}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-700 px-2.5 py-2 text-lb-xs font-bold text-white hover:bg-violet-800 disabled:opacity-60"
            >
              {making ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              {making ? 'Poniendo…' : missing.length === 1 ? 'Poner la imagen' : `Poner las ${missing.length}`}
            </button>
            {choosing && <ImageChooser resourceId={resourceId} items={choosing} onClose={() => setChoosing(null)} onDecide={(choices) => void makeMissing(choices)} />}
            {makeError && <p className="mt-1.5 text-lb-2xs font-semibold text-rose-700" role="alert">{makeError}</p>}
          </div>
        )}
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="mb-1 px-1 text-lb-2xs font-black uppercase tracking-[0.14em] text-slate-500">Cómo editar</div>
          <Segmented
            items={[
              { key: 'live', label: 'En el recurso', icon: MonitorPlay },
              { key: 'list', label: 'Lista', icon: LayoutList },
            ]}
            value={mode}
            onChange={(next) => switchMode(next === 'list' ? 'list' : 'live')}
          />
          <FindButton onClick={finder.show} className="mt-2 w-full" />
          <p className="mt-1.5 px-1 text-lb-2xs leading-snug text-slate-500">
            {mode === 'live'
              ? 'Es el recurso tal como se publica. Escribe sobre los títulos y párrafos; toca un componente para ver sus opciones.'
              : 'Los componentes de cada sección, uno debajo de otro.'}
          </p>
        </div>
      </aside>

      {mode === 'live' && (
        <div className="relative min-h-0 min-w-0">
          {/* Con las opciones abiertas el recurso se estrecha: no queda tapado. */}
          <div className={`h-full ${panel ? 'lg:pr-[460px]' : ''}`}>
            <LiveEditor ref={live} kind={kind || 'OVA'} meta={meta} content={content} directives={directives} issues={issues} images={pictures.enabled ? images : undefined} converts={converts} insertImages={pictures.enabled && instructional.blocks.includes('image')} onMessage={onLive} />
          </div>

          {panel && (() => {
            const row = panel.type === 'cover' ? null : content.lessons.find((candidate) => candidate.id === panel.lessonId) || null
            const block = panel.type === 'block' || panel.type === 'convert' ? row?.blocks.find((candidate) => candidate.id === panel.blockId) || null : null
            if (panel.type !== 'cover' && !row) return null
            if ((panel.type === 'block' || panel.type === 'convert') && !block) return null
            const heading = panel.type === 'cover' ? 'Portada'
              : panel.type === 'lesson' ? `Encabezado de la ${instructional.lessonLabel.toLowerCase()}`
              : panel.type === 'add' ? 'Añadir un componente'
              : panel.type === 'convert' ? `Convertir: ${LB_BLOCK_SPECS[block!.type].label}`
              : LB_BLOCK_SPECS[block!.type].label
            return (
              <aside className="absolute inset-y-0 right-0 z-10 flex w-[460px] max-w-full flex-col border-l border-slate-200 bg-white shadow-2xl" aria-label="Opciones de lo elegido">
                <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-2.5">
                  <span className="flex-1 truncate text-lb-sm font-black text-slate-800">{heading}</span>
                  <button type="button" onClick={() => setPanel(null)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Cerrar las opciones"><X size={16} /></button>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                  {panel.type === 'cover' && <CoverEditor kind={kind} content={content} directives={directives} art={coverArt} onChange={onChange} bare />}
                  {panel.type === 'lesson' && row && (
                    <div className="space-y-3">
                      <label className="block text-lb-sm">
                        <span className="mb-1 block font-semibold text-slate-600">Título</span>
                        <input value={row.title} onChange={(e) => patchLesson(row.id, { title: e.target.value })} className={inputCls} />
                      </label>
                      <label className="block text-lb-sm">
                        <span className="mb-1 block font-semibold text-slate-600">Antetítulo</span>
                        <input value={row.kicker || ''} onChange={(e) => patchLesson(row.id, { kicker: e.target.value || undefined })} className={inputCls} placeholder="«La decisión», «El punto de partida»" maxLength={60} />
                      </label>
                      <label className="block text-lb-sm">
                        <span className="mb-1 block font-semibold text-slate-600">Sección que cubre</span>
                        <select value={row.sectionKey || ''} onChange={(e) => patchLesson(row.id, { sectionKey: e.target.value || undefined })} className={inputCls}>
                          <option value="">Sin sección</option>
                          {instructional.sections.map((section) => (
                            <option key={section.key} value={section.key}>{section.title}{section.required ? ' (obligatoria)' : ''}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                  {panel.type === 'convert' && row && block && (
                    <div className="space-y-2">
                      <p className="text-lb-sm text-slate-600">Cambia de forma con lo que ya tiene escrito. Se puede deshacer.</p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {conversionsFor(block, instructional.blocks).map((option) => (
                          <button
                            key={option.type}
                            type="button"
                            onClick={() => {
                              live.current?.go(`block:${block.id}`, true)
                              patchBlocks(row.id, row.blocks.flatMap((candidate) => (candidate.id === block.id ? convertBlock(candidate, option.type) : [candidate])))
                              setPanel(null)
                            }}
                            title={LB_BLOCK_SPECS[option.type].hint}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-lb-sm font-semibold text-slate-700 hover:border-lb-accent-400 hover:text-lb-accent-600"
                          >
                            {LB_BLOCK_SPECS[option.type].label}
                            {option.loses && <span className="mt-0.5 block text-lb-2xs font-bold text-amber-700">Pierde {option.loses}</span>}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {panel.type === 'add' && row && (
                    <div className="space-y-4">
                      {(() => {
                        const copied = readClip('blocks')
                        const spec = copied && LB_BLOCK_SPECS[copied.type as LbBlockType]
                        return spec ? (
                          <button type="button" onClick={() => pasteAt(row.id, panel.index)} className="flex w-full items-center gap-2 rounded-lg border-2 border-dashed border-lb-accent-300 bg-lb-accent-50/50 px-3 py-2.5 text-left text-lb-sm font-bold text-lb-accent-700 hover:bg-lb-accent-50">
                            <Copy size={14} /> Pegar lo copiado: {spec.label}
                          </button>
                        ) : null
                      })()}
                      {Object.entries(paletteByGroup).map(([group, types]) => (
                        <div key={group}>
                          <div className="mb-1.5 text-lb-2xs font-bold uppercase tracking-wide text-slate-500">{GROUP_LABEL[group]}</div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {types.map((type) => (
                              <button
                                key={type}
                                type="button"
                                onClick={() => addBlockAt(row.id, panel.index, type)}
                                title={LB_BLOCK_SPECS[type].hint}
                                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-lb-sm font-semibold text-slate-700 hover:border-lb-accent-400 hover:text-lb-accent-600"
                              >
                                {LB_BLOCK_SPECS[type].label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {panel.type === 'block' && row && block && (() => {
                    const index = row.blocks.findIndex((candidate) => candidate.id === block.id)
                    return (
                      <BlockCard
                        key={block.id}
                        open
                        block={block}
                        index={index}
                        directives={directives}
                        issues={blockIssues.get(block.id) || []}
                        comments={commentsByAnchor?.get(`block:${block.id}`)}
                        onOpenComments={onOpenComments && (() => onOpenComments(`block:${block.id}`))}
                        onChange={(next) => patchBlocks(row.id, row.blocks.map((candidate) => (candidate.id === block.id ? next : candidate)))}
                        onMove={(delta) => patchBlocks(row.id, move(row.blocks, index, index + delta))}
                        onDuplicate={() => {
                          const blocks = [...row.blocks]
                          blocks.splice(index + 1, 0, { ...structuredClone(block), id: newId('b') })
                          patchBlocks(row.id, blocks)
                        }}
                        onRemove={() => { patchBlocks(row.id, row.blocks.filter((candidate) => candidate.id !== block.id)); setPanel(null) }}
                      />
                    )
                  })()}
                </div>
              </aside>
            )
          })()}
        </div>
      )}

      {/* Contenido */}
      <div className={`min-w-0 overflow-y-auto p-4 sm:p-6 ${mode === 'live' ? 'hidden' : ''}`}>
        {selected === 'cover' ? (
          <CoverEditor kind={kind} content={content} directives={directives} art={coverArt} onChange={onChange} />
        ) : !lesson ? (
          <div className="grid h-40 place-items-center text-lb-sm text-slate-500">Elige una lección.</div>
        ) : (
          <>
            <div className="mb-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px_200px]">
              <label className="text-lb-sm">
                <span className="mb-1 block font-semibold text-slate-600">Título de la {instructional.lessonLabel.toLowerCase()}</span>
                <input value={lesson.title} onChange={(e) => patchLesson(lesson.id, { title: e.target.value })} className={inputCls} />
              </label>
              <label className="text-lb-sm">
                <span className="mb-1 block font-semibold text-slate-600">Antetítulo</span>
                <input
                  value={lesson.kicker || ''}
                  onChange={(e) => patchLesson(lesson.id, { kicker: e.target.value || undefined })}
                  className={inputCls}
                  placeholder="«La decisión», «El punto de partida»"
                  maxLength={60}
                />
              </label>
              <label className="text-lb-sm">
                <span className="mb-1 block font-semibold text-slate-600">Sección que cubre</span>
                <select
                  value={lesson.sectionKey || ''}
                  onChange={(e) => patchLesson(lesson.id, { sectionKey: e.target.value || undefined })}
                  className={inputCls}
                >
                  <option value="">Sin sección</option>
                  {instructional.sections.map((section) => (
                    <option key={section.key} value={section.key}>
                      {section.title}{section.required ? ' (obligatoria)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              {lesson.blocks.map((block, index) => (
                <div key={block.id}>
                {palette === index ? (
                  <div className="mb-3">{library}</div>
                ) : (
                  <button
                    onClick={() => setPalette(index)}
                    className="group/ins flex h-3 w-full items-center gap-2 opacity-0 transition hover:h-7 hover:opacity-100 focus-visible:h-7 focus-visible:opacity-100"
                    aria-label="Añadir un componente aquí"
                    title="Añadir un componente aquí"
                  >
                    <span className="h-px flex-1 bg-lb-accent-300" />
                    <span className="inline-flex items-center gap-1 rounded-full bg-lb-accent-600 px-2.5 py-0.5 text-lb-2xs font-bold text-white"><Plus size={11} /> Añadir aquí</span>
                    <span className="h-px flex-1 bg-lb-accent-300" />
                  </button>
                )}
                <BlockCard
                  block={block}
                  index={index}
                  directives={directives}
                  issues={blockIssues.get(block.id) || []}
                  comments={commentsByAnchor?.get(`block:${block.id}`)}
                  onOpenComments={onOpenComments && (() => onOpenComments(`block:${block.id}`))}
                  onChange={(next) => patchBlocks(lesson.id, lesson.blocks.map((row) => (row.id === block.id ? next : row)))}
                  onMove={(delta) => patchBlocks(lesson.id, move(lesson.blocks, index, index + delta))}
                  onDuplicate={() => {
                    const copy = { ...structuredClone(block), id: newId('b') }
                    const blocks = [...lesson.blocks]
                    blocks.splice(index + 1, 0, copy)
                    patchBlocks(lesson.id, blocks)
                  }}
                  onRemove={() => patchBlocks(lesson.id, lesson.blocks.filter((row) => row.id !== block.id))}
                />
                </div>
              ))}
            </div>

            <div className="mt-4">
              {palette !== null && palette >= lesson.blocks.length ? library : (
                <button
                  onClick={() => setPalette(lesson.blocks.length)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-3 text-lb-sm font-semibold text-slate-500 hover:border-lb-accent-400 hover:text-lb-accent-600"
                >
                  <Plus size={15} /> Añadir componente
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * La plantilla de producción de cada tipo. Solo el OVA elige entre dos diseños;
 * los demás tienen el suyo, y ofrecerles el de otro tipo confunde: una lectura
 * no es una presentación por pantallas.
 */
const TEMPLATE_BY_KIND: Record<string, { name: string; detail: string }> = {
  LECTURA: { name: 'Lectura', detail: 'Un documento que se lee de corrido: columna de texto estrecha, contenido que acompaña la lectura, avance, tiempo estimado y versión para imprimir o guardar en PDF.' },
  INFOGRAFIA: { name: 'Infografía', detail: 'Una sola pieza que se recorre de arriba abajo: una idea, sus datos y su cierre.' },
  JUEGO: { name: 'Juego', detail: 'Retos encadenados que se resuelven de arriba abajo, con comprobaciones en cada paso.' },
  CUESTIONARIO: { name: 'Cuestionario', detail: 'Preguntas con su clave y su retroalimentación, una sección tras otra.' },
  TAREA: { name: 'Tarea', detail: 'El encargo, sus instrucciones, el entregable y los criterios, en una sola hoja.' },
}

function CoverEditor({
  kind,
  content,
  directives,
  art,
  onChange,
  bare,
}: {
  kind?: string
  /** Dentro del panel de opciones: sin su propio título. */
  bare?: boolean
  content: LbContent
  directives: LbDirectives
  art: CoverArtActions
  onChange: (next: LbContent) => void
}) {
  const instructional = directives.instructional
  const cover = content.cover || {}
  const patch = (value: Partial<typeof cover>) => onChange({ ...content, cover: { ...cover, ...value } })
  const outcomes = cover.outcomes || []
  const choosesLayout = !kind || kind === 'OVA'
  const template = (kind && TEMPLATE_BY_KIND[kind]) || { name: 'Lecciones', detail: 'Lecciones que se leen hacia abajo, con índice lateral y avance.' }

  return (
    <div className="max-w-2xl space-y-4">
      {!bare && <h3 className="text-lb-lg font-black tracking-tight">Portada</h3>}
      {!choosesLayout && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-lb-sm">
          <span className="block font-semibold text-slate-700">Plantilla de producción: {template.name}</span>
          <p className="mt-0.5 text-lb-xs leading-relaxed text-slate-500">{template.detail}</p>
        </div>
      )}
      {choosesLayout && <div className="text-lb-sm">
        <span className="mb-1 block font-semibold text-slate-600">Diseño del recurso</span>
        <Segmented
          items={[
            { key: 'rise', label: 'Lecciones (tipo Rise)', icon: Rows3 },
            { key: 'slides', label: 'Presentación por pantallas', icon: Presentation },
          ]}
          value={content.layout === 'slides' ? 'slides' : 'rise'}
          onChange={(layout) => onChange({ ...content, layout: layout === 'slides' ? 'slides' : undefined })}
        />
        <p className="mt-1.5 text-lb-xs text-slate-500">
          {content.layout === 'slides'
            ? 'Pantallas 16:9 con menú, ayuda, pestañas de tema y flechas. Cada título y cada interacción abre su pantalla.'
            : 'Lecciones que se leen hacia abajo, con índice lateral y avance.'}
        </p>
      </div>}
      <label className="block text-lb-sm">
        <span className="mb-1 block font-semibold text-slate-600">Antetítulo</span>
        <input value={cover.kicker || ''} onChange={(e) => patch({ kicker: e.target.value })} className={inputCls} placeholder="Nombre del curso o de la unidad" />
      </label>
      <label className="block text-lb-sm">
        <span className="mb-1 block font-semibold text-slate-600">Título</span>
        <input value={cover.title || ''} onChange={(e) => patch({ title: e.target.value })} className={inputCls} />
      </label>
      <label className="block text-lb-sm">
        <span className="mb-1 block font-semibold text-slate-600">Subtítulo</span>
        <input value={cover.subtitle || ''} onChange={(e) => patch({ subtitle: e.target.value })} className={inputCls} />
      </label>
      <label className="block text-lb-sm">
        <span className="mb-1 block font-semibold text-slate-600">
          Presentación {instructional.rules.requireCoverSummary && <em className="not-italic text-rose-500">· obligatoria</em>}
        </span>
        <textarea value={cover.summary || ''} onChange={(e) => patch({ summary: e.target.value })} rows={4} className={areaCls} />
      </label>
      <CoverArt cover={cover} graphic={directives.graphic} actions={art} />
      {coverMedia(cover) && (
        <label className="block text-lb-sm">
          <span className="mb-1 block font-semibold text-slate-600">
            Texto alternativo {instructional.rules.requireImageAlt && <em className="not-italic text-rose-500">· obligatorio</em>}
          </span>
          <input value={cover.media?.alt || ''} onChange={(e) => patch({ media: { url: cover.media!.url, alt: e.target.value } })} className={inputCls} />
        </label>
      )}

      {kind === 'LECTURA' && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-lb-sm">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input type="checkbox" checked={content.covers !== false} onChange={(e) => onChange({ ...content, covers: e.target.checked ? undefined : false })} className="mt-0.5 h-4 w-4 accent-lb-accent-600" />
            <span>
              <span className="block font-semibold text-slate-700">Portada y contraportada</span>
              <span className="text-lb-xs text-slate-600">Abren y cierran la lectura en pantalla, en el paquete y en el PDF.</span>
            </span>
          </label>
          {content.covers !== false && (
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-600">Texto de la contraportada</span>
              <textarea value={cover.closing || ''} onChange={(e) => patch({ closing: e.target.value || undefined })} rows={3} className={areaCls} placeholder="Un cierre, un agradecimiento o el siguiente paso. Debajo van los resultados de aprendizaje." />
            </label>
          )}
        </div>
      )}

      <div className="text-lb-sm">
        <span className="mb-1 block font-semibold text-slate-600">
          Resultados de aprendizaje {instructional.rules.requireOutcomes && <em className="not-italic text-rose-500">· obligatorios</em>}
        </span>
        <div className="space-y-2">
          {outcomes.map((outcome, index) => (
            <div key={index} className="flex gap-2">
              <input
                value={outcome}
                onChange={(e) => patch({ outcomes: outcomes.map((row, i) => (i === index ? e.target.value : row)) })}
                className={inputCls}
              />
              <button
                onClick={() => patch({ outcomes: outcomes.filter((_, i) => i !== index) })}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                aria-label="Quitar resultado"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button
            onClick={() => patch({ outcomes: [...outcomes, ''] })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-lb-sm font-semibold text-slate-500 hover:bg-slate-50"
          >
            <Plus size={13} /> Añadir resultado
          </button>
        </div>
      </div>
    </div>
  )
}

/** Cuántos hilos de revisión tiene una pieza; abre la revisión al pulsarlo. */
function CommentBadge({
  counts,
  onOpen,
  light,
}: {
  counts?: { total: number; open: number }
  onOpen?: () => void
  light?: boolean
}) {
  if (!counts?.total) return null
  const tone = counts.open
    ? light ? 'text-amber-200' : 'text-amber-600'
    : light ? 'text-emerald-200' : 'text-emerald-600'
  const label = `${counts.total} comentario(s)${counts.open ? `, ${counts.open} sin atender` : ', todos atendidos'}`
  const inner = (
    <>
      <MessageSquare size={12} /> {counts.total}
    </>
  )
  if (!onOpen) {
    return <span className={`inline-flex shrink-0 items-center gap-0.5 text-lb-2xs font-bold ${tone}`} title={label}>{inner}</span>
  }
  return (
    <span
      role="button"
      tabIndex={0}
      title={label}
      aria-label={label}
      onClick={(event) => { event.stopPropagation(); onOpen() }}
      onKeyDown={(event) => { if (event.key === 'Enter') { event.stopPropagation(); onOpen() } }}
      className={`inline-flex shrink-0 cursor-pointer items-center gap-0.5 text-lb-2xs font-bold hover:underline ${tone}`}
    >
      {inner}
    </span>
  )
}

export function BlockCard({
  block,
  index,
  directives,
  issues,
  comments,
  onOpenComments,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
  open,
}: {
  /** Abierto desde el recurso: va directo a sus opciones. */
  open?: boolean
  block: LbBlock
  index: number
  directives: LbDirectives
  issues: LbIssue[]
  comments?: { total: number; open: number }
  onOpenComments?: () => void
  onChange: (next: LbBlock) => void
  onMove: (delta: number) => void
  onDuplicate: () => void
  onRemove: () => void
}) {
  const spec = LB_BLOCK_SPECS[block.type]
  // Un bloque recién puesto se abre solo: nadie añade una caja para mirarla.
  const [editing, setEditing] = useState(() => !!open || isEmptyBlock(block))
  const patch = (value: Partial<LbBlock>) => onChange({ ...block, ...value })
  const items = block.items || []
  const setItems = (next: LbItem[]) => patch({ items: next })
  // En emparejar y completar el propio ítem cambia de papel, así que la etiqueta lo sigue.
  const itemFields = (spec.itemFields || []).filter((field) => {
    if (block.type !== 'check') return true
    if (block.variant === 'matching') return field === 'title' || field === 'match'
    if (block.variant === 'fillin') return field === 'title'
    return field !== 'match'
  })

  return (
    <article data-lb-row={`block:${block.id}`} className={`scroll-mt-4 rounded-xl border bg-white ${issues.some((i) => i.level === 'error') ? 'border-rose-300' : 'border-slate-200'}`}>
      <header className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
        <GripVertical size={14} className="text-slate-300" />
        <span className="text-lb-2xs font-black uppercase tracking-[0.12em] text-slate-500">{spec.label}</span>
        {spec.variants && (
          <select
            value={block.variant || spec.variants[0].value}
            onChange={(e) => patch({ variant: e.target.value })}
            className="rounded-md border border-slate-200 px-1.5 py-0.5 text-lb-xs text-slate-600"
          >
            {spec.variants.map((variant) => <option key={variant.value} value={variant.value}>{variant.label}</option>)}
          </select>
        )}
        <div className="flex-1" />
        <CommentBadge counts={comments} onOpen={onOpenComments} />
        <button
          onClick={() => setEditing((value) => !value)}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-lb-xs font-bold ${
            editing ? 'bg-lb-accent-600 text-white' : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          {editing ? <><Eye size={12} /> Ver</> : <><Pencil size={12} /> Editar</>}
        </button>
        <button onClick={() => onMove(-1)} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-slate-100" aria-label="Subir bloque"><ChevronUp size={14} /></button>
        <button onClick={() => onMove(1)} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-slate-100" aria-label="Bajar bloque"><ChevronDown size={14} /></button>
        <button onClick={onDuplicate} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-slate-100" aria-label="Duplicar bloque"><Copy size={14} /></button>
        <button onClick={onRemove} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-rose-50 hover:text-rose-600" aria-label="Eliminar bloque"><Trash2 size={14} /></button>
      </header>

      {!editing && issues.length > 0 && (
        <ul className="space-y-1 border-b border-rose-100 bg-rose-50 px-3 py-2 text-lb-xs text-rose-700">
          {issues.map((issue, position) => <li key={position}>{issue.message}</li>)}
        </ul>
      )}

      {!editing && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          title="Editar este bloque"
          className="block w-full cursor-text p-4 text-left"
        >
          <BlockPreview block={block} index={index} directives={directives} />
        </button>
      )}

      {/* El hueco de una imagen por poner: qué debe mostrar y el botón para subirla. */}
      {(block.type === 'image' || block.type === 'hotspots') && !block.media?.url && (
        <div className={`mx-4 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-4 py-3 ${editing ? 'mt-3' : 'mb-4'}`}>
          <ImageIcon size={18} className="shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1 text-lb-sm">
            <div className="text-lb-2xs font-black uppercase tracking-[0.12em] text-amber-700">Imagen por poner</div>
            <div className="text-slate-700">{block.brief || 'Sin indicación. Ábrelo para describir la imagen o sube el archivo.'}</div>
          </div>
          {block.brief && <ImageGenerateButton brief={block.brief} onCreated={(url, alt) => patch({ media: { url, alt: alt || block.media?.alt || altFromBrief(block.brief || '') } })} />}
          <ImageUploadButton onUploaded={(url) => patch({ media: { url, alt: block.media?.alt || altFromBrief(block.brief || '') } })} />
        </div>
      )}

      <div className={`space-y-3 p-3 ${editing ? '' : 'hidden'}`}>
        {issues.length > 0 && (
          <ul className="space-y-1 rounded-lg bg-rose-50 px-3 py-2 text-lb-xs text-rose-700">
            {issues.map((issue, position) => <li key={position}>{issue.message}</li>)}
          </ul>
        )}

        {spec.fields.includes('text') && (
          ONE_LINE.has(block.type) ? (
            <input
              value={block.text || ''}
              onChange={(e) => patch({ text: e.target.value })}
              className={inputCls}
              placeholder={spec.textHint || (block.type === 'table' ? 'Encabezados separados por |' : block.type === 'continue' ? 'Continuar' : 'Escribe el título')}
            />
          ) : (
            <textarea
              value={block.text || ''}
              onChange={(e) => patch({ text: e.target.value })}
              rows={block.type === 'paragraph' ? 5 : 3}
              className={areaCls}
              placeholder={spec.textHint || (block.type === 'check' ? 'Enunciado de la comprobación' : spec.hint)}
            />
          )
        )}

        {spec.fields.includes('media') && (
          <div className="grid gap-2 sm:grid-cols-2">
            <span className="flex flex-wrap items-stretch gap-2 sm:col-span-2">
              <input
                value={block.media?.url || ''}
                onChange={(e) => patch({ media: e.target.value ? { url: e.target.value, alt: block.media?.alt } : undefined })}
                className={`${inputCls} min-w-48 flex-1`}
                placeholder={block.type === 'video' ? 'URL de YouTube, Vimeo o MP4' : block.type === 'audio' ? 'URL del audio (MP3)' : block.type === 'embed' ? 'https://… de la página que se incrusta' : 'URL de la imagen, o súbela'}
              />
              {!['video', 'audio', 'embed'].includes(block.type) && (
                <>
                  <ImageGenerateButton
                    brief={block.brief || block.media?.alt || block.caption || ''}
                    onCreated={(url, alt) => patch({ media: { url, alt: alt || block.media?.alt || altFromBrief(block.brief || '') } })}
                  />
                  <ImageUploadButton onUploaded={(url) => patch({ media: { url, alt: block.media?.alt } })} />
                </>
              )}
            </span>
            {(block.type === 'image' || block.type === 'hotspots') && (
              <input
                value={block.media?.alt || ''}
                onChange={(e) => patch({ media: { url: block.media?.url || '', alt: e.target.value } })}
                className={`${inputCls} sm:col-span-2`}
                placeholder="Texto alternativo"
              />
            )}
          </div>
        )}

        {(block.type === 'image' || block.type === 'hotspots') && (
          <textarea
            value={block.brief || ''}
            onChange={(e) => patch({ brief: e.target.value || undefined })}
            rows={2}
            className={areaCls}
            placeholder="Qué imagen va aquí (indicación para quien la busca o la produce; no se publica)"
          />
        )}

        {spec.fields.includes('caption') && (
          <input
            value={block.caption || ''}
            onChange={(e) => patch({ caption: e.target.value })}
            className={inputCls}
            placeholder={spec.captionHint || (block.type === 'quote' ? 'Fuente (APA)' : block.type === 'note' ? 'Título del recuadro' : 'Pie o nota')}
          />
        )}

        {spec.fields.includes('piles') && (
          <div>
            <div className="mb-1.5 text-lb-xs font-semibold text-slate-500">Categorías</div>
            <div className="flex flex-wrap gap-2">
              {(block.piles || []).map((pile, index) => (
                <div key={pile.id} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1">
                  <input
                    value={pile.title}
                    onChange={(e) => patch({ piles: (block.piles || []).map((row, i) => (i === index ? { ...row, title: e.target.value } : row)) })}
                    className="w-32 text-lb-sm outline-none"
                  />
                  <button
                    onClick={() => patch({ piles: (block.piles || []).filter((_, i) => i !== index) })}
                    className="text-slate-300 hover:text-rose-600"
                    aria-label="Quitar categoría"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              <button
                onClick={() => patch({ piles: [...(block.piles || []), { id: newId('p'), title: 'Nueva categoría' }] })}
                className="rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-lb-sm font-semibold text-slate-500 hover:bg-slate-50"
              >
                + Categoría
              </button>
            </div>
          </div>
        )}

        {spec.fields.includes('items') && (
          <div className="space-y-2">
            {items.map((item, index) => (
              <div key={item.id} className="rounded-lg border border-slate-200 p-2.5">
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="text-lb-2xs font-bold uppercase tracking-wide text-slate-500">
                    {spec.itemLabel || 'Elemento'} {index + 1}
                  </span>
                  <div className="flex-1" />
                  <button onClick={() => setItems(move(items, index, index - 1))} className="text-slate-300 hover:text-slate-600" aria-label="Subir"><ChevronUp size={13} /></button>
                  <button onClick={() => setItems(move(items, index, index + 1))} className="text-slate-300 hover:text-slate-600" aria-label="Bajar"><ChevronDown size={13} /></button>
                  <button onClick={() => setItems(items.filter((_, i) => i !== index))} className="text-slate-300 hover:text-rose-600" aria-label="Quitar"><Trash2 size={13} /></button>
                </div>
                <div className="space-y-2">
                  {itemFields.map((field) => {
                    const update = (value: unknown) => setItems(items.map((row, i) => (i === index ? { ...row, [field]: value } : row)))
                    if (field === 'correct' && block.type === 'truefalse') {
                      return (
                        <label key={field} className="flex items-center gap-2 text-lb-sm text-slate-600">
                          <input type="checkbox" checked={!!item.correct} onChange={(e) => update(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
                          La afirmación es verdadera
                        </label>
                      )
                    }
                    if (field === 'x' || field === 'y') {
                      return (
                        <label key={field} className="mr-3 inline-flex items-center gap-2 text-lb-sm text-slate-600">
                          {field === 'x' ? 'Horizontal %' : 'Vertical %'}
                          <input
                            type="number" min={0} max={100}
                            value={item[field] ?? ''}
                            onChange={(e) => update(e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value))))}
                            className={`${inputCls} w-24`}
                          />
                        </label>
                      )
                    }
                    if (field === 'correct') {
                      return (
                        <label key={field} className="flex items-center gap-2 text-lb-sm text-slate-600">
                          <input
                            type={block.variant === 'multiple' ? 'checkbox' : 'radio'}
                            name={`correct-${block.id}`}
                            checked={!!item.correct}
                            onChange={(e) => {
                              if (block.variant === 'multiple') update(e.target.checked)
                              else setItems(items.map((row, i) => ({ ...row, correct: i === index })))
                            }}
                            className="h-4 w-4 accent-emerald-600"
                          />
                          {block.type === 'scenario' ? 'Es la mejor decisión' : 'Respuesta correcta'}
                        </label>
                      )
                    }
                    if (field === 'pileId') {
                      return (
                        <select key={field} value={item.pileId || ''} onChange={(e) => update(e.target.value)} className={inputCls}>
                          <option value="">Sin categoría</option>
                          {(block.piles || []).map((pile) => <option key={pile.id} value={pile.id}>{pile.title}</option>)}
                        </select>
                      )
                    }
                    if (field === 'kind') {
                      return (
                        <select key={field} value={item.kind || 'step'} onChange={(e) => update(e.target.value)} className={inputCls}>
                          <option value="intro">Introducción</option>
                          <option value="step">Paso</option>
                          <option value="summary">Síntesis</option>
                        </select>
                      )
                    }
                    if (field === 'media') {
                      return (
                        <span key={field} className="flex items-stretch gap-2">
                          <input
                            value={item.media?.url || ''}
                            onChange={(e) => update(e.target.value ? { url: e.target.value } : undefined)}
                            className={inputCls}
                            placeholder="URL de la imagen, o súbela"
                          />
                          <ImageUploadButton onUploaded={(url) => update({ url })} />
                        </span>
                      )
                    }
                    if (field === 'description' || field === 'back') {
                      return (
                        <textarea
                          key={field}
                          value={(item[field] as string) || ''}
                          onChange={(e) => update(e.target.value)}
                          rows={3}
                          className={areaCls}
                          placeholder={spec.itemHints?.[field] || ITEM_FIELD_LABEL[field]}
                        />
                      )
                    }
                    return (
                      <input
                        key={field}
                        value={(item[field] as string) || ''}
                        onChange={(e) => update(e.target.value)}
                        className={inputCls}
                        placeholder={
                          block.type === 'check' && block.variant === 'fillin' && field === 'title'
                            ? 'Respuesta aceptada'
                            : spec.itemHints?.[field] || ITEM_FIELD_LABEL[field]
                        }
                      />
                    )
                  })}
                </div>
              </div>
            ))}
            <button
              onClick={() => setItems([...items, { id: newId('i'), title: '' }])}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-lb-sm font-semibold text-slate-500 hover:bg-slate-50"
            >
              <Plus size={13} /> Añadir {(spec.itemLabel || 'elemento').toLowerCase()}
            </button>
          </div>
        )}

        {spec.fields.includes('required') && (
          <label className="flex items-center gap-2 text-lb-sm text-slate-600">
            <input type="checkbox" checked={!!block.required} onChange={(e) => patch({ required: e.target.checked })} className="h-4 w-4 accent-lb-accent-600" />
            Exigir acierto para dar la lección por vista
          </label>
        )}
      </div>
    </article>
  )
}
