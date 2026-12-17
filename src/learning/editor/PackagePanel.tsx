/**
 * Learning Builder — el paquete de un recurso: subirlo, verlo y retocarlo.
 *
 * No hay formulario: se trabaja encima de la pieza. El original se sirve en
 * un marco con todo señalado —los textos se escriben en el sitio, las
 * imágenes se pulsan para cambiarlas, y cada bloque trae su barra para
 * añadir encima, añadir debajo o quitar—, y lo que se hace vuelve aquí como
 * un retoque. El archivo no se toca nunca: quitar los retoques devuelve la
 * pieza a como llegó.
 *
 * El mismo panel sirve a los dos casos: una pieza importada, cuyo guion **es**
 * el paquete, y la pieza final que se le adjunta a un OVA, una lectura o una
 * presentación ya producidos.
 *
 * El marco y este panel se hablan por mensajes, y solo se atienden los que
 * vienen del propio marco: cualquier otra ventana podría mandarlos.
 *
 * Un cambio de estructura recarga el marco en vez de tocarlo por dentro. Es
 * más lento y es lo correcto: lo que se ve después de insertar es la pieza
 * servida con sus retoques aplicados, que es exactamente lo que se publica.
 */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useDialogs } from '../../cotizador/ui/dialogs'
import {
  Check, ExternalLink, Image as ImageIcon, Loader2, Plus, RotateCcw, Trash2, Upload, X,
  History, Code2, Search,
  Type, Megaphone, Quote, List, LayoutGrid, Film, MousePointerClick, CircleCheck, BarChart3, Minus,
  Redo2,
  Undo2,
} from 'lucide-react'
import { LB_RISE_COVER, packageEditCount, type LbListItem, type LbPackage, type LbPatch } from '../lib/final'
import { LB_BLOCK_SPECS, newId, type LbBlock, type LbBlockType } from '../lib/blocks'
import { colorVars } from '../lib/contrast'
import type { LbDirectives } from '../lib/directives'
import { escapeHtml, renderBlock } from '../lib/render-ova'
import { KIT_MARK } from '../lib/render-ova-kit'
import { BlockCard, emptyBlock } from './GuionEditor'
import { SourceDialog } from './SourceDialog'
import { learningApi, readAsDataUrl, toBase64, type AiPieceChange, type AiPieceRow } from '../lib/api'
import { DeliveriesList } from './Deliveries'
import { useDeliveries } from '../lib/deliveries'
import { eyebrowCls, fieldCls, sideItemCls } from './ui'

/**
 * Una división de la página abierta, tal como la lee el marco de los propios
 * encabezados del documento. `t`, `i` y `b` dicen por dónde empieza dentro de
 * cada numeración; la numeración sigue siendo la del documento entero, así que
 * esto solo sirve para repartir en el menú lo que ya estaba contado.
 */
type Seccion = { title: string; t: number; i: number; b: number }

type Incoming =
  | {
      source: 'lb-mirror'; type: 'ready'
      textos: number; imagenes: number; bloques: number; secciones?: Seccion[]
      /** Controles de propiedad (color, tamaño, orden) que la pieza declara. */
      propiedades?: number
    }
  | { source: 'lb-mirror'; type: 'prop'; at: number; value: string }
  /** Un texto de los que la pieza guarda dentro de su programa. */
  | { source: 'lb-mirror'; type: 'script'; at: number; value: string }
  | { source: 'lb-mirror'; type: 'reload' }
  | { source: 'lb-mirror'; type: 'undo' | 'redo' }
  /** Una regla del programa o una variable de estilo. */
  | { source: 'lb-mirror'; type: 'rule' | 'style' | 'attr'; at: number; value: string }
  /** Se quiere cambiar la imagen de fondo número `at` de la hoja de estilo. */
  | { source: 'lb-mirror'; type: 'bg'; at: number }
  | { source: 'lb-mirror'; type: 'unpatch'; op: 'style' | 'bg' | 'fmt' | 'html'; at: number; reload?: boolean }
  | { source: 'lb-mirror'; type: 'html'; at: number; html: string }
  | { source: 'lb-mirror'; type: 'link'; at: number; url: string; blank?: boolean }
  | { source: 'lb-mirror'; type: 'media'; at: number; url: string }
  | { source: 'lb-mirror'; type: 'alt'; at: number; value: string }
  | { source: 'lb-mirror'; type: 'aria'; at: number; value: string }
  | { source: 'lb-mirror'; type: 'fmt'; at: number; value: string }
  | { source: 'lb-mirror'; type: 'fmt-many'; rows: Array<{ at: number; value: string }> }
  /** Una lista de los datos de la pieza, rehecha: ítems añadidos, quitados o movidos. */
  | { source: 'lb-mirror'; type: 'list'; at: number; items: LbListItem[] }
  | { source: 'lb-mirror'; type: 'native-add'; kind: string; order: string }
  | { source: 'lb-mirror'; type: 'text'; at: number; value: string }
  | { source: 'lb-mirror'; type: 'image'; at: number; src: string; alt: string; copy?: string; block?: number; index?: number }
  | { source: 'lb-mirror'; type: 'add-before' | 'add-after' | 'remove'; at: number; copy?: string }
  | { source: 'lb-mirror'; type: 'kit-edit' | 'kit-remove' | 'kit-dup'; id: string; src: string }
  | { source: 'lb-mirror'; type: 'outline'; id: string; rows: AiPieceRow[] }
  | { source: 'lb-mirror'; type: 'kit-move'; id: string; where: 'before' | 'after'; at?: number; near?: string }
  /** Duplicar o mover un bloque: su copia limpia, dónde va y, si se movió, cuál se quita. */
  | { source: 'lb-mirror'; type: 'copy-add'; at: number; where: 'before' | 'after'; html: string; removeAt?: number; near?: string }
  | { source: 'lb-mirror'; type: 'copy-dup'; id: string; html: string }
  /** Cambiar el texto de una copia, moverla (at, where) o quitarla (html null). */
  | { source: 'lb-mirror'; type: 'copy-update'; id: string; html: string | null; at?: number; where?: 'before' | 'after'; reload?: boolean; near?: string }
  | { source: 'lb-mirror'; type: 'at'; at: number }

/**
 * Por debajo de tres encabezados no hay índice que valga: son un título y su
 * remate, y partirlos en el menú estorba más de lo que orienta.
 */
const MIN_SECCIONES = 3

/**
 * Cuántos retoques lleva cada división. Cada operación se cuenta en la
 * numeración que le corresponde —los textos con los textos, las imágenes con
 * las imágenes, añadir y quitar con los bloques— porque son tres recorridos
 * distintos y mezclarlos daría el reparto equivocado.
 */
function porSeccion(patches: LbPatch[], secciones: Seccion[]): number[] {
  const total = secciones.map(() => 0)
  if (!secciones.length) return total
  const inicios = {
    text: secciones.map((row) => row.t),
    image: secciones.map((row) => row.i),
    block: secciones.map((row) => row.b),
  }
  for (const row of patches) {
    // Las propiedades no cuelgan de una sección del documento.
    if (row.op === 'prop' || row.op === 'add' || row.op === 'script' || row.op === 'rule' || row.op === 'style' || row.op === 'bg' || row.op === 'attr' || row.op === 'list' || row.op === 'aria') continue
    const starts = row.op === 'text' ? inicios.text : row.op === 'image' ? inicios.image : inicios.block
    let cual = 0
    for (let s = 0; s < starts.length; s += 1) {
      if (starts[s] <= row.at) cual = s
      else break
    }
    total[cual] += 1
  }
  return total
}

/** Lo que cabe subir de una vez; el endpoint aplica el mismo tope. */
export const MAX_PACKAGE_MB = 60

/** Lo que no es un sitio sino un archivo que se reproduce, y su pista. */
const MEDIA_EXT = /\.(mp4|webm|mov|mp3|m4a|ogg|wav|vtt)$/i

/** Lo que admite el selector de archivos, según lo que el recurso admita. */
const ACCEPT_PAQUETE = '.zip,.html,.htm,application/zip,text/html'
const ACCEPT_MEDIOS =
  ',video/mp4,video/webm,video/quicktime,audio/mpeg,audio/mp4,audio/ogg,audio/wav,.vtt,text/vtt'

/**
 * Lo que se puede añadir. Se inserta HTML semántico a secas, sin estilos
 * propios: así lo nuevo hereda la hoja de la pieza y se ve como lo que ya
 * había, en vez de como un parche pegado encima.
 */
const NUEVOS: Array<{ id: string; label: string; html: (texto: string) => string }> = [
  { id: 'parrafo', label: 'Párrafo', html: (t) => `<p>${t}</p>` },
  { id: 'titulo', label: 'Título', html: (t) => `<h2>${t}</h2>` },
  { id: 'subtitulo', label: 'Subtítulo', html: (t) => `<h3>${t}</h3>` },
  {
    id: 'lista',
    label: 'Lista',
    html: (t) => `<ul>${t.split('\n').filter(Boolean).map((line) => `<li>${line}</li>`).join('')}</ul>`,
  },
  { id: 'cita', label: 'Cita', html: (t) => `<blockquote>${t}</blockquote>` },
  { id: 'separador', label: 'Separador', html: () => '<hr>' },
]

function escape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}


/**
 * Inserta un HTML pegado a una copia o a un componente de la biblioteca, antes
 * o después. Lo insertado no
 * tienen sitio propio: cuelgan del bloque de origen que les sirve de ancla, y
 * entre las que comparten ancla la que va después en la lista queda más cerca
 * de él. De ahí que el orden en la lista decida a qué lado cae la nueva.
 */
function insertNear(rows: LbPatch[], copyId: string, side: 'before' | 'after', html: string): LbPatch[] | null {
  const index = rows.findIndex((row) => row.op === 'insert' && (row.html.includes(`data-lb-copia="${copyId}"`) || row.html.includes(`${KIT_MARK}="${copyId}"`)))
  const source = rows[index]
  if (!source || source.op !== 'insert') return null
  const cut = source.where === side ? index : index + 1
  return [...rows.slice(0, cut), { op: 'insert', at: source.at, where: source.where, html }, ...rows.slice(cut)]
}

/**
 * Lo que el asistente necesita de la pieza abierta: leer la página tal como
 * está —numerada por el propio marco— y dejar en ella los retoques que
 * propone. Van por el mismo camino que los hechos a mano, así que se guardan,
 * se ven y se deshacen igual.
 */
export type PieceAssist = {
  outline: () => Promise<{ page: string; rows: AiPieceRow[] } | null>
  apply: (page: string, changes: AiPieceChange[]) => number
}

export function PackagePanel({
  resourceId,
  assist,
  pkg,
  onChange: emit,
  onUploaded,
  onCleared,
  emptyTitle,
  emptyHint,
  saving = 'idle',
  allowMedia,
  directives,
}: {
  /** Con las directivas del workspace se ofrece la biblioteca de componentes. */
  directives?: LbDirectives
  /** Por aquí el asistente lee y retoca la página abierta. */
  assist?: { current: PieceAssist | null }
  resourceId: string
  /** null mientras no haya paquete. */
  pkg: LbPackage | null
  onChange: (next: LbPackage) => void
  onUploaded: (payload: { content: unknown; final: unknown }) => void
  onCleared: (payload: { content: unknown; final: unknown }) => void
  emptyTitle: string
  emptyHint: string
  /** Estado de guardado del builder, para decirlo aquí y no solo arriba. */
  saving?: 'idle' | 'saving' | 'saved'
  /**
   * Si la pieza de este recurso puede ser un archivo reproducible —un MP4, un
   * MP3— además de un sitio. Una pieza importada no: su guion es el paquete.
   */
  allowMedia?: boolean
}) {
  // La entrada abre la pieza publicada, pero no siempre es editable: en un
  // Rise es su reproductor. Lo que se edita es siempre una página.
  const [page, setPage] = useState(pkg?.pages[0]?.path || '')
  const [uploading, setUploading] = useState('')
  const [error, setError] = useState('')
  const [counts, setCounts] = useState<{ textos: number; imagenes: number; bloques: number; propiedades: number } | null>(null)
  /** Las divisiones de la página abierta y en cuál está puesta la vista. */
  const [secciones, setSecciones] = useState<Seccion[]>([])
  const [seccion, setSeccion] = useState(0)
  /** Lo que el marco acaba de señalar y espera respuesta. */
  const [asking, setAsking] = useState<
    | { kind: 'image'; at: number; src: string; alt: string; copy?: string; block?: number; index?: number }
    | { kind: 'bg'; at: number }
    | { kind: 'add'; at: number; where: 'before' | 'after'; copy?: string }
    | { kind: 'kit'; id: string; block: LbBlock }
    | null
  >(null)
  /** Versiones entregadas del paquete (V1, V2…), la más reciente primero. */
  const [newVersion, setNewVersion] = useState(false)
  const { deliveries, live, reload: loadDeliveries } = useDeliveries(resourceId)

  /** El editor del código de la pieza, abierto o no. */
  const [coding, setCoding] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  const [frameKey, setFrameKey] = useState(0)
  const reload = () => setFrameKey((value) => value + 1)
  const awaitingSave = useRef(false)
  useEffect(() => {
    if (awaitingSave.current && saving === 'saved') { awaitingSave.current = false; setFrameKey((value) => value + 1) }
  }, [saving])

  // El paquete cambia en cada tecleo dentro del marco; el manejador tiene que
  // ver siempre el último, y no el que había cuando se registró.
  const latest = useRef(pkg)
  latest.current = pkg
  const pageRef = useRef(page)
  pageRef.current = page

  // ── Deshacer y rehacer ──
  // Cada cambio pasa por aquí antes de salir: lo que había se guarda para poder
  // volver. Los cambios seguidos —teclear una frase, arrastrar un color— cuentan
  // como un solo paso, que es como se deshace en cualquier editor.
  const undoStack = useRef<Array<LbPackage['patches']>>([])
  const redoStack = useRef<Array<LbPackage['patches']>>([])
  const lastChange = useRef(0)
  const [, setHistory] = useState(0)
  const onChange = useCallback(
    (next: LbPackage) => {
      const current = latest.current
      if (current && current.patches !== next.patches) {
        const now = Date.now()
        if (now - lastChange.current > 900) {
          undoStack.current.push(current.patches)
          if (undoStack.current.length > 80) undoStack.current.shift()
        }
        lastChange.current = now
        redoStack.current = []
        setHistory((value) => value + 1)
      }
      // Dos cambios seguidos llegan antes de que la pantalla se repinte: el segundo
      // parte del primero, o lo borraría.
      latest.current = next
      emit(next)
    },
    [emit]
  )
  const travel = useCallback(
    (direction: 'undo' | 'redo') => {
      const from = direction === 'undo' ? undoStack : redoStack
      const to = direction === 'undo' ? redoStack : undoStack
      const current = latest.current
      const target = from.current.pop()
      if (!current || !target) return
      to.current.push(current.patches)
      lastChange.current = 0
      setHistory((value) => value + 1)
      emit({ ...current, patches: target })
      // La pieza se sirve con lo guardado: se recarga cuando el guardado termina.
      awaitingSave.current = true
      window.setTimeout(() => { if (awaitingSave.current) { awaitingSave.current = false; setFrameKey((value) => value + 1) } }, 6000)
    },
    [emit]
  )
  // Otra pieza u otra versión: su historial no sirve para esta.
  useEffect(() => { undoStack.current = []; redoStack.current = []; setHistory((value) => value + 1) }, [resourceId])
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      // Dentro de un campo, Ctrl+Z es del campo.
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      event.preventDefault()
      travel(key === 'y' || event.shiftKey ? 'redo' : 'undo')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [travel])

  /** Añade un retoque a la página abierta, sustituyendo al que hubiera en ese sitio. */
  const patch = useCallback(
    (next: LbPatch, replaceSame = true) => {
      const current = latest.current
      if (!current) return
      const path = pageRef.current
      const previous = current.patches[path] || []
      const kept = replaceSame ? previous.filter((row) => !(row.op === next.op && row.at === next.at)) : previous
      onChange({ ...current, patches: { ...current.patches, [path]: [...kept, next] } })
    },
    [onChange]
  )

  /** Pone un componente junto a un bloque de origen o junto a una copia. */
  const addAt = (where: { at: number; where: 'before' | 'after'; copy?: string }, html: string) => {
    const current = latest.current
    if (typeof where.copy !== 'string' || !current) {
      patch({ op: 'insert', at: where.at, where: where.where, html }, false)
      return
    }
    const path = pageRef.current
    const placed = insertNear(current.patches[path] || [], where.copy, where.where, html)
    if (placed) onChange({ ...current, patches: { ...current.patches, [path]: placed } })
  }

  /** Cambia el HTML de un componente ya insertado, o lo quita si llega null. */
  const replaceKit = useCallback(
    (id: string, html: string | null) => {
      const current = latest.current
      if (!current) return
      const path = pageRef.current
      const mark = `${KIT_MARK}="${id}"`
      const next = (current.patches[path] || []).flatMap((row) => {
        if (row.op !== 'insert' || !row.html.includes(mark)) return [row]
        return html ? [{ ...row, html }] : []
      })
      onChange({ ...current, patches: { ...current.patches, [path]: next } })
    },
    [onChange]
  )

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow) return
      const data = event.data as Incoming
      if (!data || data.source !== 'lb-mirror') return

      switch (data.type) {
        case 'ready':
          setCounts({ textos: data.textos, imagenes: data.imagenes, bloques: data.bloques, propiedades: data.propiedades || 0 })
          setSecciones(data.secciones?.length ? data.secciones : [])
          return
        case 'at':
          setSeccion(data.at)
          return
        case 'text':
          patch({ op: 'text', at: data.at, value: data.value })
          return
        case 'image':
          setAsking({ kind: 'image', at: data.at, src: data.src, alt: data.alt, copy: data.copy, block: data.block, index: data.index })
          return
        case 'prop':
          // Un color, un tamaño o el orden de los bloques: el control ya lo
          // muestra, así que no hace falta recargar la pieza.
          patch({ op: 'prop', at: data.at, value: data.value })
          return
        case 'native-add': {
          // Un bloque nuevo en una lección de Rise: se crea y se coloca en el
          // orden de una sola vez, y se recarga para verlo ya con sus textos.
          const current = latest.current
          if (!current) return
          const path = pageRef.current
          const previous = current.patches[path] || []
          const seq = previous.filter((row) => row.op === 'add').length
          const rest = previous.filter((row) => !(row.op === 'prop' && row.at === 0))
          onChange({
            ...current,
            patches: { ...current.patches, [path]: [...rest, { op: 'add', at: seq, kind: String(data.kind) }, { op: 'prop', at: 0, value: String(data.order) }] },
          })
          // La página de trabajo la arma el servidor: se recarga cuando el
          // retoque ya está guardado, no antes.
          awaitingSave.current = true
          window.setTimeout(() => { if (awaitingSave.current) { awaitingSave.current = false; reload() } }, 6000)
          return
        }
        case 'add-before':
          setAsking({ kind: 'add', at: data.at, where: 'before', copy: data.copy })
          return
        case 'add-after':
          setAsking({ kind: 'add', at: data.at, where: 'after', copy: data.copy })
          return
        case 'remove':
          patch({ op: 'remove', at: data.at })
          reload()
          return
        case 'outline': {
          const waiting = outlines.current.get(data.id)
          outlines.current.delete(data.id)
          waiting?.(Array.isArray(data.rows) ? data.rows : [])
          return
        }
        case 'kit-remove':
          replaceKit(data.id, null)
          reload()
          return
        case 'kit-move':
        case 'kit-dup': {
          // Un componente se mueve o se duplica como una copia: es una
          // inserción más, que cambia de ancla o gana una gemela debajo.
          const current = latest.current
          if (!current) return
          const path = pageRef.current
          const rows = current.patches[path] || []
          const source = rows.find((row) => row.op === 'insert' && row.html.includes(`${KIT_MARK}="${data.id}"`))
          if (!source || source.op !== 'insert') return
          let next: LbPatch[] | null = null
          if (data.type === 'kit-dup') {
            if (!directives) return
            try {
              const block = { ...(JSON.parse(data.src) as LbBlock), id: newId('b') }
              next = insertNear(rows, data.id, 'after', kitHtml(block, directives, newId('k')))
            } catch { return }
          } else if (data.type === 'kit-move') {
            const others = rows.filter((row) => row !== source)
            const where = data.where === 'before' ? 'before' : 'after'
            if (typeof data.near === 'string') next = insertNear(others, data.near, where, source.html)
            else if (Number.isInteger(data.at)) next = [...others, { op: 'insert', at: data.at as number, where, html: source.html }]
          }
          if (!next) return
          onChange({ ...current, patches: { ...current.patches, [path]: next } })
          reload()
          return
        }
        case 'copy-add':
        case 'copy-dup':
        case 'copy-update': {
          const current = latest.current
          if (!current) return
          const path = pageRef.current
          const rows = current.patches[path] || []
          const isCopy = (row: LbPatch, id: string) => row.op === 'insert' && row.html.includes(`data-lb-copia="${id}"`)
          let next: LbPatch[] = rows
          if (data.type === 'copy-add') {
            if (typeof data.html !== 'string') return
            const where = data.where === 'before' ? 'before' : 'after'
            if (typeof data.near === 'string') {
              const placed = insertNear(rows, data.near, where, data.html)
              if (!placed) return
              next = placed
            } else if (Number.isInteger(data.at)) next = [...rows, { op: 'insert', at: data.at, where, html: data.html }]
            else return
            const gone = data.removeAt
            if (Number.isInteger(gone)) next = [...next.filter((row) => !(row.op === 'remove' && row.at === gone)), { op: 'remove', at: gone as number }]
          } else if (data.type === 'copy-dup') {
            const source = rows.find((row) => isCopy(row, data.id))
            if (!source || source.op !== 'insert' || typeof data.html !== 'string') return
            next = insertNear(rows, data.id, 'after', data.html) || rows
          } else {
            const source = rows.find((row) => isCopy(row, data.id))
            if (!source || source.op !== 'insert') return
            const others = rows.filter((row) => row !== source)
            if (data.html === null) next = others
            else if (typeof data.near === 'string') next = insertNear(others, data.near, data.where === 'before' ? 'before' : 'after', data.html) || rows
            else if (Number.isInteger(data.at)) next = [...others, { op: 'insert', at: data.at as number, where: data.where === 'before' ? 'before' : 'after', html: data.html }]
            else next = rows.map((row) => (row === source ? { ...source, html: data.html as string } : row))
          }
          onChange({ ...current, patches: { ...current.patches, [path]: next } })
          if (data.type !== 'copy-update' || data.reload) reload()
          return
        }
        case 'script':
          // Se guarda sin recargar: el programa ya arrancó con el texto anterior
          // y lo nuevo se ve al recargar, que la pieza pide cuando se le dice.
          patch({ op: 'script', at: data.at, value: data.value })
          return
        case 'reload':
          reload()
          return
        case 'undo':
        case 'redo':
          travel(data.type)
          return
        case 'rule':
        case 'style':
        case 'attr':
          patch({ op: data.type, at: data.at, value: data.value })
          return
        case 'list':
          patch({ op: 'list', at: data.at, items: data.items })
          return
        case 'bg':
          setAsking({ kind: 'bg', at: data.at })
          return
        case 'link':
          if (typeof data.url !== 'string') return
          patch(typeof data.blank === 'boolean' ? { op: 'link', at: data.at, url: data.url, blank: data.blank } : { op: 'link', at: data.at, url: data.url })
          return
        case 'media':
          if (typeof data.url === 'string') patch({ op: 'media', at: data.at, url: data.url })
          return
        case 'alt': {
          // Si la imagen ya se cambió aquí, su descripción va con ese cambio.
          const current = latest.current
          if (!current || typeof data.value !== 'string') return
          const path = pageRef.current
          const rows = current.patches[path] || []
          if (rows.some((row) => row.op === 'image' && row.at === data.at)) {
            const next = rows.map((row) => (row.op === 'image' && row.at === data.at ? { ...row, alt: data.value } : row))
            onChange({ ...current, patches: { ...current.patches, [path]: next } })
          } else patch({ op: 'alt', at: data.at, value: data.value })
          return
        }
        case 'aria':
          if (typeof data.value === 'string' && data.value.trim()) patch({ op: 'aria', at: data.at, value: data.value })
          return
        case 'fmt':
          // Ya se ve en la pieza: no hace falta recargarla.
          patch({ op: 'fmt', at: data.at, value: data.value })
          return
        case 'fmt-many': {
          // El mismo aspecto para varios bloques: un solo cambio, que se deshace de una vez.
          const current = latest.current
          const rows = Array.isArray(data.rows) ? data.rows.filter((row) => row && Number.isInteger(row.at) && typeof row.value === 'string').slice(0, 400) : []
          if (!current || !rows.length) return
          const path = pageRef.current
          const touched = new Set(rows.map((row) => row.at))
          const kept = (current.patches[path] || []).filter((row) => !(row.op === 'fmt' && touched.has(row.at)))
          const added: LbPatch[] = rows.filter((row) => row.value).map((row) => ({ op: 'fmt', at: row.at, value: row.value }))
          onChange({ ...current, patches: { ...current.patches, [path]: [...kept, ...added] } })
          return
        }
        case 'unpatch': {
          // Volver al original es quitar el retoque, no guardar otro encima.
          const current = latest.current
          if (!current || (data.op !== 'style' && data.op !== 'bg' && data.op !== 'fmt' && data.op !== 'html')) return
          const path = pageRef.current
          const kept = (current.patches[path] || []).filter((row) => !(row.op === data.op && (row as { at?: number }).at === data.at))
          onChange({ ...current, patches: { ...current.patches, [path]: kept } })
          if (data.reload) reload()
          return
        }
        case 'html':
          // Ya se ve en la pieza: no hace falta recargarla.
          if (typeof data.html === 'string') patch({ op: 'html', at: data.at, html: data.html })
          return
        case 'kit-edit':
          try { setAsking({ kind: 'kit', id: data.id, block: JSON.parse(data.src) as LbBlock }) } catch { /* sin fuente no hay qué editar */ }
          return
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [patch, replaceKit, onChange, travel, directives])

  // ── El asistente ──
  const outlines = useRef(new Map<string, (rows: AiPieceRow[]) => void>())
  /** Leer y retocar la página abierta: lo usan el asistente y «Buscar y reemplazar». */
  const tools = useRef<PieceAssist | null>(null)
  useEffect(() => {
    const api: PieceAssist = {
      outline: () => new Promise((resolve) => {
        const target = frame.current?.contentWindow
        const path = pageRef.current
        if (!target || !path) { resolve(null); return }
        const id = newId('o')
        const timer = window.setTimeout(() => { outlines.current.delete(id); resolve(null) }, 4000)
        outlines.current.set(id, (rows) => { window.clearTimeout(timer); resolve({ page: path, rows }) })
        target.postMessage({ source: 'lb-panel', type: 'outline', id }, window.location.origin)
      }),
      apply: (path, changes) => {
        const current = latest.current
        // La propuesta es de una página: si ya se abrió otra, no se aplica a ciegas.
        if (!current || path !== pageRef.current) return 0
        let rows = [...(current.patches[path] || [])]
        let done = 0
        for (const change of changes) {
          if (change.op === 'text') {
            // Los espacios de los bordes los conserva la pieza al aplicar el texto: aquí sobran.
            rows = [...rows.filter((row) => !(row.op === 'text' && row.at === change.at)), { op: 'text', at: change.at, value: change.value.trim() }]
          } else if (change.op === 'remove') {
            if (!rows.some((row) => row.op === 'remove' && row.at === change.at)) rows.push({ op: 'remove', at: change.at })
          } else if (directives && path !== LB_RISE_COVER) {
            rows.push({ op: 'insert', at: change.at, where: change.where, html: kitHtml({ ...change.block, id: newId('b') }, directives, newId('k')) })
          } else continue
          done += 1
        }
        if (!done) return 0
        // Se recarga cuando ya está guardado: lo que se ve es la pieza servida con sus retoques.
        awaitingSave.current = true
        onChange({ ...current, patches: { ...current.patches, [path]: rows } })
        return done
      },
    }
    tools.current = api
    if (assist) assist.current = api
    return () => { tools.current = null; if (assist) assist.current = null }
  })

  useEffect(() => {
    if (pkg && !pkg.pages.some((row) => row.path === page)) setPage(pkg.pages[0]?.path || '')
  }, [pkg, page])

  // Mientras la página nueva carga, lo de la anterior ya no vale: el menú se
  // queda vacío un instante en vez de ofrecer saltos que no llevan a nada.
  useEffect(() => {
    setCounts(null)
    setSecciones([])
    setSeccion(0)
  }, [page, frameKey])

  /** Saltar a una sección. La pieza se queda donde está; solo se desplaza. */
  const irA = (at: number) => {
    setSeccion(at)
    frame.current?.contentWindow?.postMessage({ source: 'lb-panel', type: 'goto', at }, window.location.origin)
  }

  const aceptados = allowMedia ? ACCEPT_PAQUETE + ACCEPT_MEDIOS : ACCEPT_PAQUETE

  const upload = async (file: File, mode: 'version' | 'replace' = 'replace', notes?: string) => {
    setError('')
    setUploading('Preparando…')
    try {
      const buffer = new Uint8Array(await file.arrayBuffer())
      const begin = await learningApi.importPkg.begin(resourceId, buffer.length)
      const size = begin.maxPartBytes
      const parts = Math.ceil(buffer.length / size)
      for (let index = 0; index < parts; index += 1) {
        setUploading(`Subiendo ${index + 1} de ${parts}…`)
        await learningApi.importPkg.part(
          resourceId,
          begin.uploadId,
          index,
          toBase64(buffer.subarray(index * size, (index + 1) * size))
        )
      }
      // Un medio no se abre: se guarda y se sirve. Se reconoce por lo que es y
      // no por un botón aparte, porque desde fuera es el mismo gesto: esta es
      // la pieza que se entrega.
      const esMedio = !!allowMedia && MEDIA_EXT.test(file.name)
      setUploading(esMedio ? 'Guardando el archivo…' : 'Abriendo el paquete…')
      onUploaded(await learningApi.importPkg.ingest(
        resourceId, begin.uploadId, parts, file.name,
        { mode, notes, ...(esMedio ? { as: 'media' as const } : {}) }
      ))
      setNewVersion(false)
      reload()
      void loadDeliveries()
    } catch (caught: any) {
      setError(caught?.message || 'No se pudo subir el paquete')
    } finally {
      setUploading('')
    }
  }

  const { confirm, dialogs } = useDialogs()
  const clearPackage = async () => {
    // Quitar el paquete se lleva todas sus versiones entregadas y sus retoques.
    const ok = await confirm('Se eliminan la pieza producida, todas sus versiones entregadas (V1, V2…) y los retoques hechos sobre ella. No se puede deshacer.\n\nPara corregirla sin perder el historial, sube una versión nueva.', { title: '¿Eliminar la pieza producida?', okLabel: 'Eliminar', danger: true })
    if (!ok) return
    setError('')
    setUploading('Eliminando…')
    try {
      onCleared(await learningApi.importPkg.clear(resourceId))
    } catch (caught: any) {
      setError(caught?.message || 'No se pudo eliminar el paquete')
    } finally {
      setUploading('')
    }
  }

  if (!pkg) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-500">
            <Upload size={24} />
          </div>
          <h3 className="text-lb-lg font-black tracking-tight">{emptyTitle}</h3>
          <p className="mt-2 text-lb-base leading-relaxed text-slate-500">{emptyHint}</p>
          <PackageButton uploading={uploading} onPick={upload} accept={aceptados} />
          {error && <p className="mt-3 text-lb-sm font-semibold text-rose-600">{error}</p>}
          <p className="mt-4 text-lb-xs text-slate-500">
            Un SCORM, un sitio comprimido o una página HTML
            {allowMedia ? ', o el archivo si la pieza es un video o un audio' : ''}. Hasta{' '}
            {MAX_PACKAGE_MB} MB.
          </p>
        </div>
      </div>
    )
  }

  const pagePatches = pkg.patches[page] || []
  const previewBase = learningApi.previewUrl(resourceId)

  // Una lectura es un solo archivo, pero se lee por secciones y así es como
  // hay que poder recorrerla. Cuando el paquete trae varias páginas, las
  // secciones cuelgan de la que esté abierta y las páginas siguen mandando.
  const hayIndice = secciones.length >= MIN_SECCIONES
  const unaSola = pkg.pages.length === 1
  const soloSecciones = unaSola && hayIndice
  const conteo = hayIndice ? porSeccion(pagePatches, secciones) : []

  return (
    <div className="grid h-full grid-cols-1 md:grid-cols-[236px_minmax(0,1fr)]">
      {dialogs}
      <aside className="flex min-h-0 flex-col border-b border-slate-200 bg-slate-50 p-3 md:border-b-0 md:border-r">
        <div className={`mb-1 px-3 ${eyebrowCls}`}>
          {soloSecciones ? `Secciones · ${secciones.length}` : `Páginas · ${pkg.pages.length}`}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {soloSecciones
            ? secciones.map((row, index) => (
                <SeccionRow
                  key={index}
                  n={index + 1}
                  title={row.title}
                  active={seccion === index}
                  count={conteo[index]}
                  onClick={() => irA(index)}
                />
              ))
            : pkg.pages.map((row, index) => {
                const count = (pkg.patches[row.path] || []).length
                const abierta = page === row.path
                return (
                  <Fragment key={row.id}>
                    <button onClick={() => setPage(row.path)} className={sideItemCls(abierta)} title={row.path}>
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-lb-2xs font-bold ${
                          abierta ? 'bg-white/20' : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <span className="truncate">{row.title}</span>
                      {count > 0 && (
                        <span
                          className={`ml-auto shrink-0 text-lb-2xs font-bold ${
                            abierta ? 'text-white/80' : 'text-emerald-600'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                    {abierta && hayIndice && (
                      <div className="my-1 ml-4 border-l border-slate-200 pl-1">
                        {secciones.map((sub, at) => (
                          <SeccionRow
                            key={at}
                            n={at + 1}
                            title={sub.title}
                            active={seccion === at}
                            count={conteo[at]}
                            onClick={() => irA(at)}
                            anidada
                          />
                        ))}
                      </div>
                    )}
                  </Fragment>
                )
              })}
        </div>

        <DeliveriesList resourceId={resourceId} deliveries={deliveries} piece="package" />

        <FindReplace tools={tools} page={page} />

        <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
          <div className="flex items-center justify-between text-lb-xs">
            <span className="text-slate-500">Retoques</span>
            <b className={packageEditCount(pkg) ? 'text-emerald-600' : ''}>{packageEditCount(pkg)}</b>
          </div>
          <div className="flex items-center gap-1.5 text-lb-xs text-slate-500">
            {saving === 'saving' ? (
              <>
                <Loader2 size={11} className="animate-spin" /> Guardando…
              </>
            ) : (
              <>
                <Check size={11} className="text-emerald-500" /> Todo guardado
              </>
            )}
          </div>
          {packageEditCount(pkg) > 0 && (
            <button
              onClick={() => {
                onChange({ ...pkg, patches: {} })
                reload()
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-xs font-semibold text-slate-600 hover:bg-white"
            >
              <RotateCcw size={12} /> Descartar todo
            </button>
          )}
          <button
            onClick={() => setNewVersion(true)}
            disabled={!!uploading}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-lb-accent-600 px-3 py-1.5 text-lb-xs font-bold text-white hover:bg-lb-accent-700 disabled:opacity-50"
          >
            <Upload size={12} /> Subir nueva versión (V{live + 1})
          </button>
          <PackageButton
            uploading={uploading}
            onPick={(file) => upload(file, 'replace')}
            compact
            label={`Reemplazar la V${live}`}
            accept={aceptados}
          />
          <button
            onClick={clearPackage}
            disabled={!!uploading}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-xs font-semibold text-slate-500 hover:bg-white hover:text-rose-600 disabled:opacity-50"
          >
            <Trash2 size={12} /> Eliminar la pieza
          </button>
          {error && <p className="text-lb-xs font-semibold text-rose-600">{error}</p>}
        </div>
      </aside>

      <div className="relative flex min-h-0 min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 text-lb-xs">
          <span className="font-mono text-slate-500">{page}</span>
          {hayIndice && secciones[seccion] && (
            <span className="min-w-0 max-w-[40ch] truncate font-semibold text-slate-700">
              {secciones[seccion].title}
            </span>
          )}
          {counts && (
            <span className="text-slate-500">
              {counts.textos} textos · {counts.imagenes} imágenes ·{' '}
              {counts.propiedades ? `${counts.propiedades} propiedades` : `${counts.bloques} bloques`}
            </span>
          )}
          <div className="flex-1" />
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label="Historial de cambios">
            <button
              type="button"
              onClick={() => travel('undo')}
              disabled={!undoStack.current.length}
              title="Deshacer el último cambio (Ctrl/Cmd + Z)"
              aria-label="Deshacer"
              className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <Undo2 size={13} /> Deshacer
            </button>
            <button
              type="button"
              onClick={() => travel('redo')}
              disabled={!redoStack.current.length}
              title="Rehacer lo deshecho (Ctrl/Cmd + Mayús + Z)"
              aria-label="Rehacer"
              className="inline-flex items-center border-l border-slate-300 px-2 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <Redo2 size={13} />
            </button>
          </div>
          {pagePatches.length > 0 && (
            <button
              onClick={() => {
                const rest = { ...pkg.patches }
                delete rest[page]
                onChange({ ...pkg, patches: rest })
                reload()
              }}
              className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-rose-600"
            >
              <RotateCcw size={12} /> Descartar esta página ({pagePatches.length})
            </button>
          )}
          <button
            onClick={() => setCoding(true)}
            title="Editar el HTML, el CSS y el JavaScript de la pieza"
            className="inline-flex items-center gap-1 font-semibold text-lb-accent-600 hover:underline"
          >
            <Code2 size={12} /> Código
          </button>
          <a
            href={page === LB_RISE_COVER ? previewBase : `${previewBase}&path=${encodeURIComponent(page)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-lb-accent-600 hover:underline"
          >
            <ExternalLink size={12} /> Ver sin editar
          </a>
        </div>

        {/* La lección de Rise nativo ya trae su propio aviso dentro del lienzo
            (lb-rise-native); repetirlo aquí lo mostraba dos veces seguidas. */}
        {page === LB_RISE_COVER ? (
          <p className="border-b border-slate-100 bg-amber-50/60 px-3 py-1.5 text-lb-xs text-amber-800">
            Esta es la portada con la que abre el curso. Pulsa el título, el botón, la presentación o el nombre de una
            lección para reescribirlos, y la imagen para cambiarla. En la presentación puedes dar formato, duplicar,
            mover y quitar párrafos.
          </p>
        ) : !counts?.propiedades && (
          <p className="border-b border-slate-100 bg-amber-50/60 px-3 py-1.5 text-lb-xs text-amber-800">
            Pulsa un texto para reescribirlo o una imagen para cambiarla; en cada bloque, la barra de la esquina añade
            encima, añade debajo o lo quita. La diagramación y los estilos son los del original y no se tocan.
          </p>
        )}

        <iframe
          key={`${page}-${frameKey}`}
          ref={frame}
          title="Pieza producida"
          src={`${previewBase}&edit=1&path=${encodeURIComponent(page)}`}
          className="min-h-0 w-full flex-1 border-0 bg-white"
        />

        {newVersion && (
          <NewVersionDialog
            next={live + 1}
            uploading={uploading}
            accept={aceptados}
            pickLabel={allowMedia ? 'Elegir el paquete o el archivo' : 'Elegir el paquete (SCORM, ZIP o HTML)'}
            onClose={() => setNewVersion(false)}
            onSubmit={(file, notes) => upload(file, 'version', notes)}
          />
        )}
        {asking?.kind === 'image' && (
          <ImageDialog
            resourceId={resourceId}
            current={asking}
            onClose={() => setAsking(null)}
            onPick={(url, alt) => {
              // La imagen de una copia o de un bloque reescrito no tiene número:
              // vive dentro del HTML de su retoque, y ahí se cambia.
              const inside = typeof asking.copy === 'string' || Number.isInteger(asking.block)
              if (inside) {
                const rows = pkg.patches[page] || []
                const next = rows.map((row) => {
                  const mine =
                    typeof asking.copy === 'string'
                      ? row.op === 'insert' && row.html.includes(`data-lb-copia="${asking.copy}"`)
                      : row.op === 'html' && row.at === asking.block
                  if (!mine || (row.op !== 'insert' && row.op !== 'html')) return row
                  const holder = document.createElement('template')
                  holder.innerHTML = row.html
                  const image = holder.content.querySelectorAll('img')[asking.index || 0]
                  if (!image) return row
                  image.setAttribute('src', url)
                  image.removeAttribute('srcset')
                  if (alt !== undefined) image.setAttribute('alt', alt)
                  return { ...row, html: holder.innerHTML }
                })
                onChange({ ...pkg, patches: { ...pkg.patches, [page]: next } })
              } else patch({ op: 'image', at: asking.at, url, alt })
              setAsking(null)
              reload()
            }}
          />
        )}
        {asking?.kind === 'bg' && (
          <ImageDialog
            resourceId={resourceId}
            current={{ src: '', alt: '' }}
            onClose={() => setAsking(null)}
            onPick={(url) => {
              patch({ op: 'bg', at: asking.at, url })
              setAsking(null)
              reload()
            }}
          />
        )}
        {coding && (
          <SourceDialog
            resourceId={resourceId}
            initialPath={page}
            patchCount={pagePatches.length}
            onClose={() => setCoding(false)}
            onSaved={reload}
          />
        )}
        {asking?.kind === 'kit' && directives && (
          <ComponentDialog
            directives={directives}
            initial={asking.block}
            onClose={() => setAsking(null)}
            onAdd={(block) => {
              replaceKit(asking.id, kitHtml(block, directives, asking.id))
              setAsking(null)
              reload()
            }}
          />
        )}
        {asking?.kind === 'add' && directives && (
          <ComponentDialog
            directives={directives}
            onClose={() => setAsking(null)}
            onAdd={(block) => {
              addAt(asking, kitHtml(block, directives, newId('k')))
              setAsking(null)
              reload()
            }}
          />
        )}
        {asking?.kind === 'add' && !directives && (
          <AddDialog
            onClose={() => setAsking(null)}
            onAdd={(html) => {
              addAt(asking, html)
              setAsking(null)
              reload()
            }}
          />
        )}
      </div>
    </div>
  )
}

/**
 * Una sección en el menú. Pulsarla no cambia de página —la pieza es una sola—
 * sino que lleva el marco hasta ella, igual que haría su propio índice.
 */
function SeccionRow({
  n, title, active, count, onClick, anidada,
}: {
  n: number
  title: string
  active: boolean
  count: number
  onClick: () => void
  anidada?: boolean
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-1.5 text-left ${
        anidada ? 'text-lb-xs' : 'text-lb-sm'
      } ${active ? 'bg-lb-accent-600 font-semibold text-white' : 'text-slate-600 hover:bg-white'}`}
    >
      <span
        className={`w-5 shrink-0 text-right text-lb-2xs font-bold tabular-nums ${
          active ? 'text-white/70' : 'text-slate-500'
        }`}
      >
        {n}
      </span>
      <span className="truncate">{title}</span>
      {count > 0 && (
        <span className={`ml-auto shrink-0 text-lb-2xs font-bold ${active ? 'text-white/80' : 'text-emerald-600'}`}>
          {count}
        </span>
      )}
    </button>
  )
}

/**
 * Cambiar una imagen: subiendo un archivo, que va al almacenamiento del
 * cliente, o pegando la dirección de una que ya esté en línea.
 */
function ImageDialog({
  resourceId,
  current,
  onClose,
  onPick,
}: {
  resourceId: string
  current: { src: string; alt: string }
  onClose: () => void
  onPick: (url: string, alt: string) => void
}) {
  const [url, setUrl] = useState('')
  const [alt, setAlt] = useState(current.alt)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const subir = async (file: File) => {
    setBusy('Subiendo…')
    setError('')
    try {
      const payload = await learningApi.media.image(resourceId, await readAsDataUrl(file), file.name)
      onPick(payload.url, alt)
    } catch (caught: any) {
      setError(caught?.message || 'No se pudo subir la imagen')
      setBusy('')
    }
  }

  return (
    <Overlay title="Cambiar la imagen" onClose={onClose}>
      <img src={current.src} alt="" className="mb-3 max-h-40 w-full rounded-lg border border-slate-200 object-contain" />
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void subir(file)
        }}
      />
      <label className="mb-2 block text-lb-sm">
        <span className="mb-1 block font-semibold text-slate-600">Texto alternativo</span>
        <input value={alt} onChange={(event) => setAlt(event.target.value)} className={fieldCls} />
      </label>
      <button
        onClick={() => input.current?.click()}
        disabled={!!busy}
        className="mb-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-lb-accent-600 px-4 py-2.5 text-lb-base font-bold text-white hover:bg-lb-accent-700 disabled:opacity-60"
      >
        {busy ? <Loader2 size={15} className="animate-spin" /> : <ImageIcon size={15} />}
        {busy || 'Subir una imagen del equipo'}
      </button>
      <div className="mb-1 text-lb-xs text-slate-500">o pega la dirección de una que ya esté en línea</div>
      <div className="flex gap-2">
        <input value={url} onChange={(event) => setUrl(event.target.value)} className={fieldCls} placeholder="https://…" />
        <button
          onClick={() => url.trim() && onPick(url.trim(), alt)}
          disabled={!url.trim()}
          className="shrink-0 rounded-lg border border-slate-300 px-3 text-lb-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          Usar
        </button>
      </div>
      {error && <p className="mt-3 text-lb-sm font-semibold text-rose-600">{error}</p>}
    </Overlay>
  )
}

/**
 * El HTML de un componente de la biblioteca, listo para insertarse en la
 * pieza: lleva la marca del workspace en su envoltorio y su propia fuente,
 * para poder volver a abrirlo en el formulario.
 */
function kitHtml(block: LbBlock, directives: LbDirectives, id: string): string {
  const brand = directives.graphic
  const vars = [
    colorVars(brand), `--lb-radius:${brand.corners}px`,
  ].join(';')
  return `<div class="lb-kit" ${KIT_MARK}="${escapeHtml(id)}" data-lb-kit-src="${escapeHtml(JSON.stringify(block))}" style="${escapeHtml(vars)}">${renderBlock(block, 0)}</div>`
}

type LibraryEntry = { type: LbBlockType; variant?: string; label: string; hint?: string }

/**
 * La biblioteca, ordenada como la de Rise: por lo que el bloque es para quien
 * arma la pieza, no por cómo está hecho. Cada variante es una entrada propia
 * —«Lista numerada», «Frase sobre color»—, así que se elige lo que se quiere
 * ver y no un tipo que después hay que configurar.
 */
const LIBRARY: Array<{ id: string; label: string; icon: typeof Type; entries: LibraryEntry[] }> = [
  {
    id: 'texto', label: 'Texto', icon: Type, entries: [
      { type: 'paragraph', label: 'Párrafo' },
      { type: 'heading', variant: 'h2', label: 'Título' },
      { type: 'heading', variant: 'h3', label: 'Subtítulo' },
      { type: 'compare', label: 'Columnas', hint: 'Dos o más columnas de texto, lado a lado.' },
      { type: 'table', label: 'Tabla' },
    ],
  },
  {
    id: 'declaracion', label: 'Declaración', icon: Megaphone, entries: [
      { type: 'statement', variant: 'a', label: 'Frase centrada' },
      { type: 'statement', variant: 'b', label: 'Frase con filete' },
      { type: 'statement', variant: 'c', label: 'Frase sobre color' },
      { type: 'note', variant: 'info', label: 'Nota · dato clave' },
      { type: 'note', variant: 'warning', label: 'Nota · advertencia' },
      { type: 'note', variant: 'success', label: 'Nota · buena práctica' },
      { type: 'note', variant: 'example', label: 'Nota · ejemplo' },
      { type: 'note', variant: 'key', label: 'Banda · idea clave' },
      { type: 'note', variant: 'important', label: 'Banda · importante' },
      { type: 'note', variant: 'question', label: 'Banda · pregunta orientadora' },
      { type: 'note', variant: 'remember', label: 'Banda · para recordar' },
      { type: 'note', variant: 'case', label: 'Banda · aplicación al caso' },
    ],
  },
  { id: 'cita', label: 'Cita', icon: Quote, entries: [{ type: 'quote', label: 'Cita con autor' }] },
  {
    id: 'lista', label: 'Lista', icon: List, entries: [
      { type: 'list', variant: 'numbered', label: 'Lista numerada' },
      { type: 'list', variant: 'checklist', label: 'Lista de casillas' },
      { type: 'list', variant: 'bulleted', label: 'Lista con viñetas' },
      { type: 'objectives', label: 'Objetivos' },
    ],
  },
  {
    id: 'imagen', label: 'Imagen y galería', icon: LayoutGrid, entries: [
      { type: 'image', variant: 'wide', label: 'Imagen a todo el ancho' },
      { type: 'image', variant: 'aside', label: 'Imagen y texto' },
      { type: 'gallery', label: 'Galería en cuadrícula' },
      { type: 'carousel', variant: 'plain', label: 'Carrusel' },
      { type: 'carousel', variant: 'band', label: 'Carrusel sobre banda de color' },
    ],
  },
  {
    id: 'multimedia', label: 'Multimedia', icon: Film, entries: [
      { type: 'video', label: 'Video' },
      { type: 'audio', label: 'Audio o pódcast' },
      { type: 'embed', label: 'Incrustado', hint: 'Una página, un formulario o un recurso externo dentro de la pieza.' },
      { type: 'links', label: 'Enlaces y adjuntos' },
    ],
  },
  {
    id: 'interactivo', label: 'Interactivo', icon: MousePointerClick, entries: [
      { type: 'accordion', label: 'Acordeón' },
      { type: 'tabs', label: 'Pestañas' },
      { type: 'hotspots', label: 'Gráfico etiquetado', hint: 'Una imagen con marcadores que se abren al tocarlos.' },
      { type: 'process', variant: 'stepper', label: 'Proceso paso a paso' },
      { type: 'process', variant: 'cards', label: 'Proceso en tarjetas' },
      { type: 'timeline', label: 'Línea de tiempo' },
      { type: 'flashcards', label: 'Tarjetas que giran' },
      { type: 'sorting', label: 'Actividad de clasificación' },
      { type: 'scenario', label: 'Escenario' },
    ],
  },
  {
    id: 'comprobacion', label: 'Comprobación', icon: CircleCheck, entries: [
      { type: 'check', variant: 'choice', label: 'Opción única' },
      { type: 'check', variant: 'multiple', label: 'Respuesta múltiple' },
      { type: 'check', variant: 'fillin', label: 'Completar el espacio' },
      { type: 'check', variant: 'matching', label: 'Emparejar' },
      { type: 'truefalse', label: 'Verdadero o falso' },
      { type: 'reveal', label: 'Tarjetas de respuesta' },
    ],
  },
  { id: 'cifras', label: 'Cifras', icon: BarChart3, entries: [{ type: 'stats', label: 'Cifras destacadas' }] },
  {
    id: 'divisor', label: 'Divisor', icon: Minus, entries: [
      { type: 'divider', variant: 'line', label: 'Filete' },
      { type: 'divider', variant: 'space', label: 'Espacio' },
    ],
  },
]

/** Sin tildes ni mayúsculas, para que «pestanas» encuentre «Pestañas». */
function plain(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

/** Elegir un componente de la biblioteca y rellenarlo antes de insertarlo. */
function ComponentDialog({ directives, initial, onClose, onAdd }: {
  directives: LbDirectives
  initial?: LbBlock
  onClose: () => void
  onAdd: (block: LbBlock) => void
}) {
  const [block, setBlock] = useState<LbBlock | null>(initial || null)
  const [group, setGroup] = useState('')
  const [query, setQuery] = useState('')
  // Solo lo que el workspace tiene habilitado. «Continuar» pasa de lección en
  // el motor por bloques y aquí no hay a dónde, así que no está en la lista.
  const enabled = new Set<LbBlockType>(directives.instructional.blocks)
  const groups = LIBRARY
    .map((row) => ({ ...row, entries: row.entries.filter((entry) => enabled.has(entry.type)) }))
    .filter((row) => row.entries.length)
  const needle = plain(query.trim())
  const shown = groups
    .filter((row) => needle || !group || row.id === group)
    .map((row) => ({
      ...row,
      entries: needle
        ? row.entries.filter((entry) => plain(`${entry.label} ${row.label} ${LB_BLOCK_SPECS[entry.type].label} ${entry.hint || LB_BLOCK_SPECS[entry.type].hint || ''}`).includes(needle))
        : row.entries,
    }))
    .filter((row) => row.entries.length)
  const pick = (entry: LibraryEntry) => {
    const next = emptyBlock(entry.type)
    setBlock(entry.variant ? { ...next, variant: entry.variant } : next)
  }
  const vacio = block ? !renderBlock(block, 0).replace(/<[^>]+>/g, '').trim() && !/<(img|audio|video|iframe|hr)\b/.test(renderBlock(block, 0)) : true

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="flex max-h-full w-full max-w-4xl flex-col rounded-2xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <h4 className="text-lb-base font-black tracking-tight">
            {block ? LB_BLOCK_SPECS[block.type].label : 'Biblioteca de componentes'}
          </h4>
          <div className="flex-1" />
          {block && !initial && (
            <button onClick={() => setBlock(null)} className="rounded px-2 py-1 text-lb-sm font-semibold text-slate-500 hover:bg-slate-100">Elegir otro</button>
          )}
          <button onClick={onClose} className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><X size={15} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!block ? (
            <div className="flex flex-col gap-4 sm:flex-row">
              <nav className="flex shrink-0 gap-1 overflow-x-auto sm:w-48 sm:flex-col sm:overflow-visible" aria-label="Tipos de bloque">
                <button
                  onClick={() => { setGroup(''); setQuery('') }}
                  aria-pressed={!group && !needle}
                  className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-lb-sm font-semibold ${!group && !needle ? 'bg-lb-accent-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  <LayoutGrid size={15} /> Todos
                </button>
                {groups.map((row) => (
                  <button
                    key={row.id}
                    onClick={() => { setGroup(row.id); setQuery('') }}
                    aria-pressed={group === row.id && !needle}
                    className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-lb-sm font-semibold ${group === row.id && !needle ? 'bg-lb-accent-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <row.icon size={15} /> {row.label}
                    <span className="ml-auto pl-2 text-lb-2xs font-bold opacity-60">{row.entries.length}</span>
                  </button>
                ))}
              </nav>
              <div className="min-w-0 flex-1">
                <label className="relative mb-3 block">
                  <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    className={`${fieldCls} pl-9`}
                    placeholder="Buscar un bloque: acordeón, lista, video…"
                    aria-label="Buscar un bloque"
                    autoFocus
                  />
                </label>
                {!shown.length && (
                  <p className="rounded-lg bg-slate-50 px-3 py-6 text-center text-lb-sm text-slate-500">Ningún bloque coincide con «{query.trim()}».</p>
                )}
                {shown.map((row) => (
                  <section key={row.id} className="mb-4">
                    <h5 className="mb-1.5 flex items-center gap-1.5 text-lb-2xs font-bold uppercase tracking-wide text-slate-500">
                      <row.icon size={13} /> {row.label}
                    </h5>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {row.entries.map((entry) => (
                        <button
                          key={`${entry.type}-${entry.variant || ''}`}
                          onClick={() => pick(entry)}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left hover:border-lb-accent-400 hover:shadow-sm focus-visible:border-lb-accent-500"
                        >
                          <span className="block text-lb-sm font-bold text-slate-800">{entry.label}</span>
                          <span className="mt-0.5 block text-lb-xs leading-snug text-slate-500">{entry.hint || LB_BLOCK_SPECS[entry.type].hint}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </div>
          ) : (
            <BlockCard
              key={block.id}
              block={block}
              index={0}
              directives={directives}
              issues={[]}
              onChange={setBlock}
              onMove={() => undefined}
              onDuplicate={() => undefined}
              onRemove={() => (initial ? onClose() : setBlock(null))}
            />
          )}
        </div>
        {block && (
          <div className="flex items-center gap-3 border-t border-slate-100 px-4 py-3">
            <p className="flex-1 text-lb-xs text-slate-500">Se inserta con los colores de la marca del workspace y la tipografía de la pieza.</p>
            <button
              onClick={() => onAdd(block)}
              disabled={vacio}
              className="inline-flex items-center gap-2 rounded-xl bg-lb-accent-600 px-4 py-2.5 text-lb-base font-bold text-white hover:bg-lb-accent-700 disabled:opacity-40"
            >
              <Plus size={15} /> {initial ? 'Guardar cambios' : 'Insertar en la pieza'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** Añadir contenido nuevo junto a un bloque. */
function AddDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (html: string) => void }) {
  const [tipo, setTipo] = useState(NUEVOS[0])
  const [texto, setTexto] = useState('')
  const necesitaTexto = tipo.id !== 'separador'

  return (
    <Overlay title="Añadir contenido" onClose={onClose}>
      <div className="mb-3 grid grid-cols-3 gap-1.5">
        {NUEVOS.map((row) => (
          <button
            key={row.id}
            onClick={() => setTipo(row)}
            className={`rounded-lg px-2 py-2 text-lb-sm font-semibold ${
              tipo.id === row.id ? 'bg-lb-accent-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {row.label}
          </button>
        ))}
      </div>
      {necesitaTexto && (
        <textarea
          value={texto}
          onChange={(event) => setTexto(event.target.value)}
          rows={tipo.id === 'lista' ? 4 : 3}
          className={`${fieldCls} mb-1 leading-relaxed`}
          placeholder={tipo.id === 'lista' ? 'Un elemento por línea' : 'Escribe el contenido'}
          autoFocus
        />
      )}
      <p className="mb-3 text-lb-xs text-slate-500">
        Se inserta como {tipo.label.toLowerCase()} de la propia pieza, así que hereda sus estilos.
      </p>
      <button
        onClick={() => onAdd(tipo.html(escape(texto.trim())))}
        disabled={necesitaTexto && !texto.trim()}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-lb-accent-600 px-4 py-2.5 text-lb-base font-bold text-white hover:bg-lb-accent-700 disabled:opacity-40"
      >
        <Plus size={15} /> Añadir
      </button>
    </Overlay>
  )
}

function Overlay({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 grid place-items-center bg-slate-900/40 p-6" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center gap-2">
          <h4 className="text-lb-base font-black tracking-tight">{title}</h4>
          <div className="flex-1" />
          <button
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded text-slate-500 hover:bg-slate-100"
            aria-label="Cerrar"
          >
            <X size={15} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function PackageButton({
  uploading,
  onPick,
  compact,
  label = 'Elegir archivo',
  accept = ACCEPT_PAQUETE,
}: {
  uploading: string
  onPick: (file: File) => void
  compact?: boolean
  label?: string
  accept?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onPick(file)
        }}
      />
      <button
        onClick={() => input.current?.click()}
        disabled={!!uploading}
        className={
          compact
            ? 'inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-lb-xs font-semibold text-slate-600 hover:bg-white disabled:opacity-50'
            : 'mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-lb-accent-600 px-5 py-2.5 text-lb-base font-bold text-white hover:bg-lb-accent-700 disabled:opacity-60'
        }
      >
        {uploading ? <Loader2 size={compact ? 12 : 15} className="animate-spin" /> : <Upload size={compact ? 12 : 15} />}
        {uploading || label}
      </button>
    </>
  )
}

/** Base64 sin desbordar la pila: los trozos llegan a dos megas. */
/**
 * Subir una versión nueva: el archivo y qué se ajustó. La nota es la que
 * cuenta la historia en el historial y en la revisión; no es obligatoria,
 * pero sin ella la trazabilidad se queda en «algo cambió».
 */
function NewVersionDialog({
  next, uploading, onClose, onSubmit, accept = ACCEPT_PAQUETE,
  pickLabel = 'Elegir el paquete (SCORM, ZIP o HTML)',
}: {
  next: number
  uploading: string
  onClose: () => void
  onSubmit: (file: File, notes: string) => void
  accept?: string
  /** Cómo se llama aquí lo que se elige: un paquete, o también un archivo. */
  pickLabel?: string
}) {
  const [file, setFile] = useState<File | null>(null)
  const [notes, setNotes] = useState('')
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="absolute inset-0 z-30 grid place-items-center bg-slate-900/40 p-4" onClick={uploading ? undefined : onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <History size={17} className="text-lb-accent-600" />
          <h3 className="flex-1 text-lb-lg font-bold">Subir la V{next}</h3>
          <button onClick={onClose} disabled={!!uploading} aria-label="Cerrar" className="text-slate-500 hover:text-slate-700"><X size={16} /></button>
        </div>
        <p className="mt-1.5 text-lb-sm leading-relaxed text-slate-500">
          La versión vigente queda guardada con sus archivos, sus retoques y sus comentarios. La V{next} pasa a ser la
          que se publica y la que se revisa.
        </p>
        <input
          ref={input}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(event) => { setFile(event.target.files?.[0] || null); event.target.value = '' }}
        />
        <button
          onClick={() => input.current?.click()}
          disabled={!!uploading}
          className="mt-4 flex w-full items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-3 text-left text-lb-sm hover:border-lb-accent-400 disabled:opacity-60"
        >
          <Upload size={15} className="text-slate-500" />
          <span className={`min-w-0 flex-1 truncate ${file ? 'font-semibold text-slate-700' : 'text-slate-500'}`}>
            {file ? file.name : pickLabel}
          </span>
        </button>
        <label className="mt-3 block text-lb-sm font-semibold text-slate-600">
          ¿Qué se ajustó?
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
            disabled={!!uploading}
            placeholder="Ajustes atendidos de la revisión: pregunta problema bajo la foto, color del botón…"
            className={`mt-1 ${fieldCls}`}
          />
        </label>
        <button
          onClick={() => file && onSubmit(file, notes)}
          disabled={!file || !!uploading}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-lb-accent-600 px-4 py-2.5 text-lb-base font-bold text-white hover:bg-lb-accent-700 disabled:opacity-50"
        >
          {uploading ? <><Loader2 size={15} className="animate-spin" /> {uploading}</> : <><Upload size={15} /> Subir la V{next}</>}
        </button>
      </div>
    </div>
  )
}


/** Lo que se busca, como expresión: literal, sin que un punto o un paréntesis signifiquen otra cosa. */
function findPattern(text: string, exact: boolean): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), exact ? 'g' : 'gi')
}

/**
 * Buscar y reemplazar en los textos de la página abierta. Primero se cuenta,
 * y solo entonces se ofrece reemplazar: son muchos textos de una vez, y se
 * guardan como un solo cambio que «Deshacer» revierte entero.
 */
function FindReplace({ tools, page }: { tools: { current: PieceAssist | null }; page: string }) {
  const [open, setOpen] = useState(false)
  const [find, setFind] = useState('')
  const [put, setPut] = useState('')
  const [exact, setExact] = useState(false)
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<{ page: string; hits: number; changes: AiPieceChange[] } | null>(null)
  const [note, setNote] = useState('')

  // Lo contado vale para lo que se buscó y para la página en que se buscó.
  useEffect(() => { setFound(null); setNote('') }, [find, put, exact, page])

  const search = async () => {
    if (!find || !tools.current) return
    setBusy(true); setNote('')
    try {
      const outline = await tools.current.outline()
      if (!outline) { setNote('La página todavía está cargando. Inténtalo de nuevo.'); return }
      const pattern = findPattern(find, exact)
      let hits = 0
      const changes: AiPieceChange[] = []
      for (const row of outline.rows) {
        if (row.k !== 't' || typeof row.text !== 'string') continue
        const count = (row.text.match(pattern) || []).length
        if (!count) continue
        hits += count
        changes.push({ op: 'text', at: row.n, value: row.text.replace(pattern, () => put) })
      }
      setFound({ page: outline.page, hits, changes })
      if (!hits) setNote('No aparece en los textos de esta página.')
    } finally { setBusy(false) }
  }

  const replace = () => {
    if (!found || !found.hits || !tools.current) return
    const done = tools.current.apply(found.page, found.changes)
    setFound(null)
    setNote(done
      ? `${found.hits} ${found.hits === 1 ? 'reemplazo hecho' : 'reemplazos hechos'} en ${done} ${done === 1 ? 'texto' : 'textos'}.`
      : 'La página cambió: vuelve a buscar.')
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-3 flex w-full items-center gap-1.5 border-t border-slate-200 pt-3 text-lb-xs font-semibold text-slate-600 hover:text-lb-accent-700">
        <Search size={12} /> Buscar y reemplazar
      </button>
    )
  }
  return (
    <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
      <div className="flex items-center justify-between">
        <span className={eyebrowCls}>Buscar y reemplazar</span>
        <button type="button" onClick={() => setOpen(false)} className="text-lb-2xs font-semibold text-slate-400 hover:text-slate-600">Cerrar</button>
      </div>
      <input value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void search() }} placeholder="Buscar en esta página" aria-label="Texto que se busca" className={fieldCls} />
      <input value={put} onChange={(e) => setPut(e.target.value)} placeholder="Reemplazar por" aria-label="Texto que lo reemplaza" className={fieldCls} />
      <label className="flex items-center gap-1.5 text-lb-xs text-slate-600">
        <input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} /> Distinguir mayúsculas
      </label>
      {found && found.hits > 0 ? (
        <button type="button" onClick={replace} className="w-full rounded-lg bg-lb-accent-600 px-3 py-1.5 text-lb-xs font-bold text-white hover:bg-lb-accent-700">
          Reemplazar {found.hits === 1 ? 'la coincidencia' : `las ${found.hits} coincidencias`}
        </button>
      ) : (
        <button type="button" disabled={!find || busy} onClick={() => void search()} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-lb-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          {busy ? 'Buscando…' : 'Buscar'}
        </button>
      )}
      {found && found.hits > 0 && (
        <p className="text-lb-2xs leading-snug text-slate-500">En {found.changes.length} {found.changes.length === 1 ? 'texto' : 'textos'} de esta página. Se guarda como un solo cambio.</p>
      )}
      {found && !found.hits && find.trim().includes(' ') && (
        <p className="text-lb-2xs leading-snug text-slate-500">Una frase que cambia de formato a la mitad —parte en negrita, parte no— se busca por trozos.</p>
      )}
      {note && <p className="text-lb-2xs leading-snug text-slate-600" role="status">{note}</p>}
    </div>
  )
}
