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
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { MonitorPlay, SlidersHorizontal } from 'lucide-react'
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
import { LiveFrame, type LiveMessage } from './LiveEditor'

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
    options: 'Planos y pieza montada',
  },
  route: {
    name: 'Ruta de aprendizaje',
    detail: 'El curso completo en una hoja: competencias, módulos y actividades con sus horas.',
    options: 'Módulos y actividades',
  },
}

/**
 * Pone un valor en el contenido siguiendo su ruta («scenes/ID/intro»,
 * «cover/outcomes/2»). En una lista, cada tramo es el id del elemento o, si
 * la lista es de textos, su posición. No muta: devuelve el contenido nuevo.
 */
export function setAtPath(node: unknown, path: string[], value: string): unknown {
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

export function ProducedEditor<T extends object>({
  family,
  title,
  workspaceName,
  content,
  directives,
  onChange,
  children,
}: {
  family: Family
  title: string
  workspaceName: string
  content: T
  directives: LbDirectives
  onChange: (next: T) => void
  /** El editor de estructura del tipo; recibe la unidad tocada sobre el recurso. */
  children: (focusUnit: string | undefined, key: number) => ReactNode
}) {
  const [mode, setMode] = useState<'live' | 'form'>(() => {
    try { return sessionStorage.getItem('lbEditorModo') === 'list' ? 'form' : 'live' } catch { return 'live' }
  })
  const [focus, setFocus] = useState<{ unit: string; n: number }>({ unit: '', n: 0 })
  const template = TEMPLATE[family]
  const switchMode = (next: 'live' | 'form') => {
    setMode(next)
    try { sessionStorage.setItem('lbEditorModo', next === 'form' ? 'list' : 'live') } catch { /* sin almacenamiento, no se recuerda */ }
  }

  const meta = useMemo(() => ({ title, workspaceName }), [title, workspaceName])
  const html = useMemo(() => {
    if (mode !== 'live') return ''
    const options = { meta, directives, mode: 'preview' as const }
    try {
      if (family === 'scenes') return renderInteractiveHtml({ ...options, content: content as unknown as LbInteractiveContent })
      if (family === 'podcast') return renderPodcastHtml({ ...options, content: content as unknown as LbPodcastContent })
      if (family === 'video') return renderVideoHtml({ ...options, content: content as unknown as LbVideoContent })
      return renderRouteHtml({ ...options, content: content as unknown as LbRouteContent })
    } catch { return '' }
  }, [mode, family, meta, directives, content])

  const onLive = (message: LiveMessage) => {
    if (message.type === 'field') { onChange(setAtPath(content, message.path.split('/'), message.value) as T); return }
    if (message.type === 'edit') { setFocus((prev) => ({ unit: message.anchor, n: prev.n + 1 })); switchMode('form') }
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
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-slate-50 px-4 py-2">
        <div className="min-w-0 flex-1 text-lb-xs leading-snug">
          <span className="font-bold text-slate-700">Plantilla de producción: {template.name}</span>
          <span className="ml-2 text-slate-500">
            {mode === 'live'
              ? 'Es el recurso tal como se publica. Escribe sobre sus textos; toca una parte para abrir sus opciones.'
              : template.detail}
          </span>
        </div>
        <Segmented
          items={[
            { key: 'live', label: 'Sobre el recurso', icon: MonitorPlay },
            { key: 'form', label: template.options, icon: SlidersHorizontal },
          ]}
          value={mode}
          onChange={(next) => switchMode(next === 'form' ? 'form' : 'live')}
        />
      </div>
      <div className="min-h-0 flex-1">
        {mode === 'live'
          ? <LiveFrame html={html} onMessage={onLive} />
          : children(focus.unit || undefined, focus.n)}
      </div>
    </div>
  )
}
