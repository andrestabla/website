/**
 * Learning Builder — el editor en línea de los tipos que no son de bloques.
 *
 * La presentación interactiva, el pódcast, el video y la ruta siguen la misma
 * regla que el OVA y la lectura: lo que se edita es el recurso ya producido,
 * pintado con la plantilla de su tipo. Se escribe sobre sus textos y, al tocar
 * una unidad —una escena, una intervención, un plano, un módulo—, se abren sus
 * opciones: la estructura, las voces, los puntos activos, la pieza montada.
 *
 * Esas opciones son el editor de siempre de cada tipo, que aquí llega como
 * hijo. Este archivo solo pone el recurso delante y lleva los textos escritos
 * encima de vuelta al contenido.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Clapperboard, MonitorPlay, SlidersHorizontal } from 'lucide-react'
import { Segmented } from '../ui'
import type { LbDirectives } from '../lib/directives'
import type { LbInteractiveContent } from '../lib/interactive'
import type { LbPodcastContent } from '../lib/podcast'
import type { LbRouteContent } from '../lib/route'
import type { LbVideoContent } from '../lib/video'
import { renderInteractiveHtml } from '../lib/render-interactive'
import { renderPodcastHtml } from '../lib/render-podcast'
import { renderRouteHtml } from '../lib/render-route'
import { renderVideoHtml } from '../lib/render-video'
import { BLANK, LiveFrame, type LiveHandle, type LiveMessage } from './LiveEditor'
import { FindButton, FindPanel, useFind } from './FindPanel'
import { putClip, readClip } from '../lib/clip'
import { useAssist } from './LiveAssist'
import { useLiveImages } from './LiveImages'
import { briefOf, type LbShot } from '../lib/video'
import type { LbMedia } from '../lib/blocks'
import { useDialogs } from '../../cotizador/ui/dialogs'
import { newLbId } from '../lib/common'

type Family = 'scenes' | 'podcast' | 'video' | 'route'

/** La plantilla de producción de cada tipo: su nombre y lo que entrega. */
const TEMPLATE: Record<Family, { name: string; detail: string; options: string }> = {
  scenes: {
    name: 'Presentación interactiva',
    detail: 'Escenas que se recorren una a una, cada una con sus puntos activos y su panel de detalle.',
    options: 'Escenas y puntos activos',
  },
  podcast: {
    name: 'Pódcast',
    detail: 'El reproductor del episodio con su transcripción, intervención por intervención.',
    options: 'Guion, voces y locución',
  },
  video: {
    name: 'Video',
    detail: 'El video montado con su índice de planos y la transcripción; mientras no hay video, el guion técnico.',
    options: 'Planos',
  },
  route: {
    name: 'Ruta de aprendizaje',
    detail: 'El curso completo en una hoja: competencias, módulos y actividades con sus horas.',
    options: 'Módulos y actividades',
  },
}

/** Lo que se puede hacer sobre el recurso, dicho para cada tipo. */
const HINT: Record<Family, string> = {
  scenes: 'Es el recurso tal como se publica. Escribe sobre sus textos, arrastra los puntos activos a su sitio y toca una escena para añadirle puntos o abrir sus opciones.',
  podcast: 'Es el recurso tal como se publica. Escribe sobre sus textos; toca una intervención para moverla o abrir sus opciones.',
  video: 'Es el recurso tal como se publica. Escribe sobre sus textos; toca un plano para moverlo o abrir sus opciones.',
  route: 'Es el recurso tal como se publica. Escribe sobre sus textos; toca un módulo para añadirle actividades, moverlo o abrir sus opciones.',
}

type Mode = 'live' | 'form' | 'studio'

type Row = { id: string; [key: string]: unknown }

/** Dónde vive la lista de partes de cada tipo y cómo nace una parte nueva. */
const UNITS: Record<Family, { list: string; mark: string; noun: string; create: (count: number, content: Record<string, unknown>) => Row }> = {
  scenes: { list: 'scenes', mark: 'scene', noun: 'la escena', create: (n) => ({ id: newLbId('s'), title: `Escena ${n + 1}`, hotspots: [] }) },
  podcast: {
    list: 'cues', mark: 'cue', noun: 'la intervención',
    create: (_n, content) => ({ id: newLbId('c'), part: 'dialogue', speakerId: (content.speakers as Row[] | undefined)?.[0]?.id, text: '' }),
  },
  video: { list: 'shots', mark: 'shot', noun: 'el plano', create: (n) => ({ id: newLbId('p'), title: `Plano ${n + 1}`, kind: 'broll', seconds: 15 }) },
  route: { list: 'modules', mark: 'module', noun: 'el módulo', create: (n) => ({ id: newLbId('m'), title: `Módulo ${n + 1}`, weeks: 2, activities: [] }) },
}

/** La copia de una parte: ids nuevos, también en lo que lleva dentro, y sin la locución de la original. */
function copyRow(row: Row, prefix: string): Row {
  const copy = structuredClone(row) as Row
  copy.id = newLbId(prefix)
  delete copy.audio
  for (const [key, inner] of [['hotspots', 'h'], ['activities', 'a']] as const) {
    if (Array.isArray(copy[key])) copy[key] = (copy[key] as Row[]).map((item) => ({ ...item, id: newLbId(inner) }))
  }
  return copy
}

/**
 * Pone un valor en el contenido siguiendo su ruta («scenes/ID/intro»,
 * «cover/outcomes/2»). En una lista, cada tramo es el id del elemento o, si
 * la lista es de textos, su posición. No muta: devuelve el contenido nuevo.
 */
export function setAtPath(node: unknown, path: string[], value: unknown): unknown {
  if (!path.length) return value
  const [head, ...rest] = path
  if (Array.isArray(node)) {
    let index = node.findIndex((row) => row && typeof row === 'object' && (row as { id?: string }).id === head)
    if (index < 0 && /^\d+$/.test(head)) index = Number(head)
    if (index < 0 || index >= node.length) return node
    const next = node.slice()
    next[index] = setAtPath(node[index], rest, value)
    return next
  }
  const base = node && typeof node === 'object' ? (node as Record<string, unknown>) : {}
  return { ...base, [head]: setAtPath(base[head], rest, value) }
}

/** Los textos opcionales de cada tipo: vacíos no se publican, pero en el editor salen para poder escribirlos. */
function withBlanks(family: Family, content: Record<string, unknown>): Record<string, unknown> {
  const fill = (row: unknown, keys: string[]): Row => {
    const next = { ...((row as Row) || {}) } as Row
    for (const key of keys) if (!String(next[key] ?? '').trim()) next[key] = BLANK
    return next
  }
  const rows = (list: unknown, keys: string[], inner?: [string, string[]]): Row[] =>
    (Array.isArray(list) ? list : []).map((row) => {
      const next = fill(row, keys)
      if (inner) next[inner[0]] = rows(next[inner[0]], inner[1])
      return next
    })
  const next: Record<string, unknown> = { ...content, cover: fill(content.cover, ['subtitle', 'summary']) }
  if (family === 'scenes') next.scenes = rows(content.scenes, ['intro'], ['hotspots', ['body']])
  else if (family === 'podcast') next.cues = rows(content.cues, ['text'])
  else if (family === 'video') next.shots = rows(content.shots, ['visual', 'narration', 'onScreen'])
  else {
    next.modules = rows(content.modules, ['summary', 'outcome'], ['activities', ['description', 'evidence']])
    if (!String(content.assessment ?? '').trim()) next.assessment = BLANK
  }
  return next
}

/** Lo que hay en una ruta del contenido; los tramos se leen como en setAtPath. */
function getAtPath(node: unknown, path: string[]): unknown {
  for (const head of path) {
    if (Array.isArray(node)) node = node.find((row) => row && typeof row === 'object' && (row as Row).id === head) ?? (/^\d+$/.test(head) ? node[Number(head)] : undefined)
    else node = node && typeof node === 'object' ? (node as Record<string, unknown>)[head] : undefined
  }
  return node
}

/** Lo que nace dentro de una unidad al añadirlo sobre el recurso: un punto activo o una actividad. */
function createInner(family: Family, count: number): Row | null {
  if (family === 'scenes') {
    // Cada punto nuevo cae un poco más allá del anterior, para que no se tapen.
    const shift = (count % 5) * 7
    return { id: newLbId('h'), shape: 'pin', x: 36 + shift, y: 40 + shift, label: `Punto ${count + 1}`, body: '' }
  }
  if (family === 'route') return { id: newLbId('a'), title: `Actividad ${count + 1}`, kind: 'LECTURA', mode: 'autonomo', hours: 2 }
  return null
}

export function ProducedEditor<T extends object>({
  family,
  title,
  workspaceName,
  content,
  directives,
  onChange,
  studio,
  banner,
  children,
}: {
  family: Family
  title: string
  workspaceName: string
  content: T
  directives: LbDirectives
  onChange: (next: T) => void
  /** Una vista más, propia del tipo: en el video, producirlo y publicarlo. Recibe cómo ir a una unidad. */
  studio?: { label: string; dot?: boolean; render: (goTo: (unit: string) => void) => ReactNode }
  /** Una franja sobre el editor, con cómo abrir esa vista. */
  banner?: (mode: Mode, openStudio: () => void) => ReactNode
  /** El editor de estructura del tipo; recibe la unidad tocada sobre el recurso. */
  children: (focusUnit: string | undefined, key: number) => ReactNode
}) {
  const [mode, setMode] = useState<Mode>(() => {
    try { return sessionStorage.getItem('lbEditorModo') === 'list' ? 'form' : 'live' } catch { return 'live' }
  })
  const [focus, setFocus] = useState<{ unit: string; n: number }>({ unit: '', n: 0 })
  const template = TEMPLATE[family]
  const switchMode = (next: Mode) => {
    setMode(next)
    if (next === 'studio') return
    try { sessionStorage.setItem('lbEditorModo', next === 'form' ? 'list' : 'live') } catch { /* sin almacenamiento, no se recuerda */ }
  }

  const meta = useMemo(() => ({ title, workspaceName }), [title, workspaceName])
  const source = content
  const html = useMemo(() => {
    if (mode !== 'live') return ''
    const options = { meta, directives, mode: 'preview' as const }
    try {
      const content = withBlanks(family, source as unknown as Record<string, unknown>)
      if (family === 'scenes') return renderInteractiveHtml({ ...options, content: content as unknown as LbInteractiveContent })
      if (family === 'podcast') return renderPodcastHtml({ ...options, content: content as unknown as LbPodcastContent })
      if (family === 'video') return renderVideoHtml({ ...options, content: content as unknown as LbVideoContent })
      return renderRouteHtml({ ...options, content: content as unknown as LbRouteContent })
    } catch { return '' }
  }, [mode, family, meta, directives, source])

  const live = useRef<LiveHandle>(null)
  const { confirm, dialogs } = useDialogs()
  const units = UNITS[family]

  // ── Las imágenes, sobre el recurso: el fondo de una escena y el fotograma de un plano ──
  const latest = useRef(content)
  latest.current = content
  const slot = family === 'scenes' ? 'background' : family === 'video' ? 'still' : ''
  const rowsOf = (from: T) => ((from as unknown as Record<string, unknown>)[units.list] as Row[] | undefined) || []
  const images = useMemo(
    () => (slot ? Object.fromEntries((((content as Record<string, unknown>)[units.list] as Row[] | undefined) || []).map((row) => [`${units.mark}:${row.id}`, !!(row[slot] as LbMedia | undefined)?.url])) : undefined),
    [content, slot, units]
  )
  const pictures = useLiveImages({
    look: (anchor) => {
      const row = slot ? rowsOf(latest.current).find((candidate) => `${units.mark}:${candidate.id}` === anchor) : undefined
      if (!row) return null
      const media = row[slot] as LbMedia | undefined
      const told = family === 'video' ? briefOf(row as unknown as LbShot) : media?.alt || `Fondo para la escena «${row.title || ''}». ${row.intro || ''}`.trim()
      return { media, brief: told.trim().length >= 8 ? told : `Imagen para «${title}». ${row.title || ''}`.trim() }
    },
    put: (anchor, media) => {
      const now = latest.current
      const rows = rowsOf(now)
      if (!slot || !rows.some((row) => `${units.mark}:${row.id}` === anchor)) return false
      const next = { ...now, [units.list]: rows.map((row) => (`${units.mark}:${row.id}` === anchor ? { ...row, [slot]: media } : row)) } as T
      latest.current = next
      onChange(next)
      return true
    },
  })

  const finder = useFind()
  const goTo = (anchor: string) => {
    if (mode === 'live') { live.current?.go(anchor); return }
    setFocus((prev) => ({ unit: anchor, n: prev.n + 1 })); setMode('form')
  }

  const assist = useAssist<T>({ latest, onChange: (next) => { latest.current = next; onChange(next) }, onGo: (anchor) => live.current?.go(anchor, true) })

  const onLive = async (message: LiveMessage) => {
    if (message.type === 'assist') { finder.hide(); assist.open(message.anchor); return }
    if (message.type === 'find') { assist.close(); finder.show(); return }
    if (message.type === 'copy') {
      const row = rowsOf(content).find((candidate) => `${units.mark}:${candidate.id}` === message.anchor)
      if (row) pictures.say(putClip(family, row) ? 'Copiado. Elige dónde y pégalo debajo, aquí o en otro recurso del mismo tipo.' : 'El navegador no dejó copiar.')
      return
    }
    if (message.type === 'paste') {
      const raw = readClip(family)
      if (!raw) { pictures.say('Lo copiado es de otro tipo de recurso.', 'error'); return }
      const rows = [...rowsOf(content)]
      const at = rows.findIndex((row) => `${units.mark}:${row.id}` === message.anchor)
      const created = copyRow(raw as Row, String(raw.id || '').replace(/[^a-z].*$/i, '') || units.mark[0])
      // Un hablante de otro episodio no existe aquí: habla el primero.
      if (family === 'podcast') {
        const speakers = ((content as Record<string, unknown>).speakers as Row[] | undefined) || []
        if (!speakers.some((speaker) => speaker.id === created.speakerId)) created.speakerId = speakers[0]?.id
      }
      rows.splice(at + 1, 0, created)
      live.current?.go(`${units.mark}:${created.id}`, true)
      onChange({ ...content, [units.list]: rows } as T)
      return
    }
    if (message.type === 'image') { pictures.onImage(message); return }
    if (message.type === 'place') {
      const rows = [...rowsOf(content)]
      const from = rows.findIndex((row) => `${units.mark}:${row.id}` === message.anchor)
      if (from < 0 || message.anchor === message.target) return
      const [row] = rows.splice(from, 1)
      const to = rows.findIndex((candidate) => `${units.mark}:${candidate.id}` === message.target)
      if (to < 0) return
      rows.splice(to + (message.before ? 0 : 1), 0, row)
      live.current?.go(message.anchor, true)
      onChange({ ...content, [units.list]: rows } as T)
      return
    }
    if (message.type === 'field') { onChange(setAtPath(content, message.path.split('/'), message.value) as T); return }
    if (message.type === 'edit') { setFocus((prev) => ({ unit: message.anchor, n: prev.n + 1 })); switchMode('form'); return }
    if (message.type === 'item') {
      // Lo de dentro de una unidad: el punto activo que se arrastra, se añade o se quita; la actividad que se añade o se quita.
      const path = message.path.split('/')
      if (message.op === 'move') {
        onChange(setAtPath(setAtPath(content, [...path, 'x'], message.x ?? 50), [...path, 'y'], message.y ?? 50) as T)
        return
      }
      const listPath = message.op === 'add' ? path : path.slice(0, -1)
      const rows = getAtPath(content, listPath)
      if (!Array.isArray(rows)) return
      const anchor = `${units.mark}:${listPath[1]}`
      if (message.op === 'remove') {
        onChange(setAtPath(content, listPath, rows.filter((row: Row) => row.id !== path[path.length - 1])) as T)
        return
      }
      const created = createInner(family, rows.length)
      if (!created) return
      live.current?.go(anchor, true, `${listPath.join('/')}/${created.id}`)
      onChange(setAtPath(content, listPath, [...rows, created]) as T)
      return
    }
    if (message.type !== 'move' && message.type !== 'duplicate' && message.type !== 'remove' && message.type !== 'add') return

    // Las partes se ordenan, copian, quitan y añaden sin salir del recurso.
    const base = content as unknown as Record<string, unknown>
    const rows = [...((base[units.list] as Row[] | undefined) || [])]
    const index = rows.findIndex((row) => `${units.mark}:${row.id}` === message.anchor)
    if (index < 0) return
    const prefix = rows[index].id.replace(/[^a-z].*$/i, '') || units.mark[0]
    let goTo = message.anchor
    if (message.type === 'move') {
      const to = index + message.delta
      if (to < 0 || to >= rows.length) return
      const [row] = rows.splice(index, 1)
      rows.splice(to, 0, row)
    } else if (message.type === 'duplicate') {
      const copy = copyRow(rows[index], prefix)
      rows.splice(index + 1, 0, copy)
      goTo = `${units.mark}:${copy.id}`
    } else if (message.type === 'add') {
      const created = units.create(rows.length, base)
      rows.splice(index + 1, 0, created)
      goTo = `${units.mark}:${created.id}`
    } else {
      const name = String(rows[index].title || '').trim()
      const ok = await confirm('Se quita del recurso con todo lo que lleva dentro.', {
        title: `¿Eliminar ${units.noun}${name ? ` «${name}»` : ''}?`,
        okLabel: 'Eliminar',
        danger: true,
      })
      if (!ok) return
      rows.splice(index, 1)
      goTo = rows.length ? `${units.mark}:${rows[Math.min(index, rows.length - 1)].id}` : 'cover'
    }
    live.current?.go(goTo, true)
    onChange({ ...base, [units.list]: rows } as unknown as T)
  }

  // Al abrir las opciones desde una intervención o un plano, se va hasta su ficha.
  useEffect(() => {
    if (mode !== 'form' || !focus.unit) return
    const timer = window.setTimeout(() => {
      document.querySelector(`[data-lb-row="${focus.unit.replace(/"/g, '')}"]`)?.scrollIntoView({ block: 'start' })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [mode, focus])

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {finder.open && mode !== 'studio' && <FindPanel content={content} nonce={finder.nonce} onChange={onChange} onGo={goTo} onClose={finder.hide} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-slate-50 px-4 py-2">
        <div className="min-w-0 flex-1 text-lb-xs leading-snug">
          <span className="font-bold text-slate-700">Plantilla de producción: {template.name}</span>
          <span className="ml-2 text-slate-500">
            {mode === 'live'
              ? HINT[family]
              : mode === 'studio' ? 'Del guion al video terminado, y del video al enlace público.' : template.detail}
          </span>
        </div>
        {mode !== 'studio' && <FindButton onClick={finder.show} />}
        <Segmented
          items={[
            { key: 'live' as Mode, label: 'En el recurso', icon: MonitorPlay },
            { key: 'form', label: template.options, icon: SlidersHorizontal },
            ...(studio ? [{ key: 'studio' as const, label: studio.dot ? `${studio.label} •` : studio.label, icon: Clapperboard }] : []),
          ]}
          value={mode}
          onChange={switchMode}
        />
      </div>
      {banner?.(mode, () => switchMode('studio'))}
      <div className="min-h-0 flex-1">
        {mode === 'live'
          ? <div className="relative h-full"><LiveFrame ref={live} html={html} images={pictures.enabled ? images : undefined} onMessage={onLive} />{pictures.dock}{assist.panel}</div>
          : mode === 'studio' && studio
            ? studio.render((unit) => { setFocus((prev) => ({ unit, n: prev.n + 1 })); switchMode('form') })
            : children(focus.unit || undefined, focus.n)}
      </div>
      {dialogs}
    </div>
  )
}
