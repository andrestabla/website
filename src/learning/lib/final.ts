/**
 * Learning Builder · la pieza final de un recurso.
 *
 * Un recurso tiene dos caras. El **guion** es lo que se edita y lo que la
 * revisión comprueba: lecciones y bloques, escenas, planos, intervenciones.
 * La **pieza final** es lo que se le entregó al cliente: el HTML producido con
 * sus imágenes, el paquete Rise, el MP4 con sus subtítulos.
 *
 * Mientras no haya pieza final, el recurso se publica desde su guion. En
 * cuanto la hay, manda ella — y se sirve tal cual salió de producción, byte a
 * byte, porque cualquier reinterpretación deja de verse igual. Esa es la
 * única forma honesta de prometer fidelidad: no recrear, servir.
 *
 * La capa de edición sigue funcionando encima (ver lb-mirror-html.ts): se
 * corrige el texto número N de la página P sin tocar el archivo original.
 *
 * Lo importa la UI y también el API, así que no puede depender de React.
 */
import { ident, num, safeUrl, str } from './common.js'

/** Una página HTML dentro del paquete. */
export type LbPackagePage = {
  id: string
  /** Ruta dentro del paquete: index.html, res/tema2.html… */
  path: string
  title: string
}

/**
 * Un retoque sobre la pieza original. Nunca se reescribe el archivo: se
 * guarda la lista de retoques y se aplican encima al servirlo, de modo que
 * quitar uno devuelve la pieza a como llegó.
 *
 * Cada retoque apunta a una posición dentro del documento, y hay tres
 * numeraciones distintas porque se cuentan cosas distintas: los textos
 * sueltos, las imágenes y los bloques. Las tres las calcula el navegador con
 * el mismo recorrido, y por eso no pueden discrepar entre el editor y lo
 * publicado.
 */
export type LbPatch =
  /** Cambiar el texto suelto número `at`. */
  | { op: 'text'; at: number; value: string }
  /** Cambiar la imagen número `at` por otra. */
  | { op: 'image'; at: number; url: string; alt?: string }
  /** Meter contenido nuevo junto al bloque número `at`. */
  | { op: 'insert'; at: number; where: 'before' | 'after'; html: string }
  /** Quitar el bloque número `at`. */
  | { op: 'remove'; at: number }
  /**
   * Dar otro valor a la propiedad número `at`: un color, un tamaño, el orden
   * de los bloques. Solo existe en las piezas que las declaran —las lecciones
   * de un Rise hecho con sus propios bloques (api/_lib/lb-rise-native.ts)—;
   * en las demás no hay propiedad que numerar y el retoque no hace nada.
   */
  | { op: 'prop'; at: number; value: string }
  /**
   * Crear un bloque nuevo en una lección de Rise nativo. `at` es su número de
   * orden entre los creados (0, 1, 2…) y `kind` qué se crea: un tipo del
   * catálogo («text», «accordion»…) o la copia de un bloque de la lección
   * («copy:7»). Dónde queda lo dice la propiedad de orden, como para los demás.
   */
  | { op: 'add'; at: number; kind: string }
  /**
   * Cambiar el texto número `at` de los que la pieza guarda dentro de su
   * programa —la retroalimentación de un ítem, un aviso, un rótulo que el
   * script pinta al responder— y que por eso no son nodos del documento
   * (api/_lib/lb-script-text.ts). Se reescribe en el script al servir la página.
   */
  | { op: 'script'; at: number; value: string }
  /**
   * Cambiar la regla número `at` del programa de la pieza: un número o un
   * sí/no del que depende cómo se comporta (umbral, intentos, bandas).
   */
  | { op: 'rule'; at: number; value: string }
  /** Cambiar la variable de estilo número `at` de la hoja de la pieza (un color, una medida). */
  | { op: 'style'; at: number; value: string }
  /** Cambiar la imagen de fondo número `at` de la hoja de estilo de la pieza. */
  | { op: 'bg'; at: number; url: string }
  /**
   * Cambiar el dato número `at` de los que la página lleva en sus elementos
   * (atributos `data-…`): cuál opción es la correcta, a qué categoría va una ficha.
   */
  | { op: 'attr'; at: number; value: string }
  /**
   * Rehacer la lista número `at` de los datos del programa: qué elementos
   * quedan y en qué orden. Así se añaden, se quitan y se mueven ítems.
   */
  | { op: 'list'; at: number; items: LbListItem[] }
  /**
   * Dar formato al bloque número `at`: color, tamaño, negrita, cursiva o
   * alineación, como declaraciones de estilo de una lista cerrada.
   */
  | { op: 'fmt'; at: number; value: string }
  /**
   * Reescribir por dentro el bloque número `at`: es lo que queda cuando a una
   * parte de su texto se le da negrita, cursiva o color.
   */
  | { op: 'html'; at: number; html: string }
  /** Cambiar adónde lleva el enlace número `at`, y si abre en otra pestaña. */
  | { op: 'link'; at: number; url: string; blank?: boolean }
  /** Cambiar el origen del video, el audio o el incrustado número `at`. */
  | { op: 'media'; at: number; url: string }
  /** Cambiar el texto alternativo de la imagen número `at`. */
  | { op: 'alt'; at: number; value: string }
  /** Cambiar lo que anuncia el lector de pantalla (aria-label) en el elemento número `at`. */
  | { op: 'aria'; at: number; value: string }

/**
 * Un elemento de una lista rehecha: un número es el elemento original de esa
 * posición; un objeto es una copia nueva del elemento `from`, con los textos y
 * los valores que cambia respecto de él (por su orden dentro del elemento).
 */
export type LbListItem = number | { from: number; texts?: Record<string, string>; rules?: Record<string, string> }

export const LB_PATCH_OPS = ['text', 'image', 'insert', 'remove', 'prop', 'add', 'script', 'rule', 'style', 'bg', 'attr', 'list', 'fmt', 'html', 'link', 'media', 'alt', 'aria'] as const

/**
 * Lo que hace falta para servir un paquete: por dónde se entra, qué páginas
 * tiene y qué se le ha retocado. Lo comparten la pieza importada —cuyo guion
 * ES su paquete— y la pieza final de cualquier otro tipo.
 */
export type LbPackage = {
  /**
   * El archivo que abre la pieza publicada. No tiene por qué ser una de las
   * páginas: un Rise abre por su reproductor y se edita por lecciones, que
   * no son archivos.
   */
  entry: string
  /** Las unidades editables: páginas del sitio, o lecciones del Rise. */
  pages: LbPackagePage[]
  /** Los retoques de cada página, en orden. Lo demás se sirve intacto. */
  patches: Record<string, LbPatch[]>
  /**
   * Los retoques tal como van en el editor mientras no se confirman. Editar
   * no cambia lo que se entrega: lo que se retoca se guarda aquí, solo lo ve
   * quien edita, y pasa a `patches` —lo publicado, la vista previa, la
   * descarga— cuando se confirman los cambios. Sin este campo no hay nada
   * pendiente.
   */
  draft?: Record<string, LbPatch[]>
}

/** Los retoques que ve quien edita: los pendientes de confirmar, si los hay. */
export function workingPatches(pkg: LbPackage): Record<string, LbPatch[]> {
  return pkg.draft ?? pkg.patches
}

/** En cuántas páginas hay retoques sin confirmar. */
export function pendingPages(pkg: LbPackage | null | undefined): number {
  if (!pkg?.draft) return 0
  const paths = new Set([...Object.keys(pkg.draft), ...Object.keys(pkg.patches)])
  let count = 0
  for (const path of paths) {
    if (JSON.stringify(pkg.draft[path] || []) !== JSON.stringify(pkg.patches[path] || [])) count += 1
  }
  return count
}

export const LB_FINAL_KINDS = ['PACKAGE', 'MEDIA'] as const
export type LbFinalKind = (typeof LB_FINAL_KINDS)[number]

export type LbFinal = LbPackage & {
  /** PACKAGE: sitio HTML con sus archivos · MEDIA: un solo archivo reproducible. */
  kind: LbFinalKind
  /**
   * Si esta pieza es la que se entrega. Lo decide quien edita: adjuntarla no
   * obliga a publicarla, y a veces se quiere tener el original guardado
   * mientras se sigue entregando lo que sale del guion.
   */
  deliver: boolean
  origin: {
    fileName: string
    importedAt: string
    bytes: number
    files: number
    /** Cuando el paquete traía imsmanifest. */
    scormVersion?: string
    manifestTitle?: string
  }
  /** Solo MEDIA: el archivo servido y, si lo hay, su pista de subtítulos. */
  media?: {
    url: string
    contentType: string
    captionsUrl?: string
    posterUrl?: string
    seconds?: number
  }
}

/**
 * La portada de un Rise. No es un archivo ni una lección, pero se edita como
 * una página más (api/_lib/lb-rise-cover.ts), la primera.
 */
export const LB_RISE_COVER = '~leccion/portada.html'

// ── Saneamiento ──────────────────────────────────────────────────────────────

const MAX_PAGES = 300
const MAX_PATCHES_PER_PAGE = 2000

/** Ruta dentro del paquete: relativa, sin subir de directorio ni salir a la red. */
export function safePath(value: unknown): string {
  const raw = str(value, 400).trim().replace(/\\/g, '/').replace(/^\/+/, '')
  if (!raw || raw.includes('..') || /^[a-z]+:/i.test(raw)) return ''
  return raw
}

function sanitizePatch(value: unknown): LbPatch | null {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const at = Number(raw.at)
  if (!Number.isInteger(at) || at < 0 || at > 99_999) return null

  switch (raw.op) {
    case 'text':
      return { op: 'text', at, value: str(raw.value, 8000) }
    case 'image': {
      const url = safeUrl(raw.url)
      if (!url) return null
      const alt = str(raw.alt, 300)
      return alt ? { op: 'image', at, url, alt } : { op: 'image', at, url }
    }
    case 'insert': {
      const html = str(raw.html, 60_000)
      if (!html) return null
      return { op: 'insert', at, where: raw.where === 'before' ? 'before' : 'after', html }
    }
    case 'remove':
      return { op: 'remove', at }
    case 'prop': {
      const value = str(raw.value, 4000).trim()
      // Colores, números y listas de posiciones: nada que pueda llevar marcado.
      return /^[#0-9a-zA-Z.,]{1,4000}$/.test(value) ? { op: 'prop', at, value } : null
    }
    case 'script':
      return { op: 'script', at, value: str(raw.value, 8000) }
    case 'rule': {
      const value = str(raw.value, 20).trim()
      return /^(\d{1,9}(\.\d{1,6})?|true|false)$/.test(value) ? { op: 'rule', at, value } : null
    }
    case 'style': {
      const value = str(raw.value, 80).trim()
      // Un valor de CSS a secas: nada que pueda cerrar la regla o abrir otra.
      return /^[#\w\s.,%()'"\/-]{1,80}$/.test(value) ? { op: 'style', at, value } : null
    }
    case 'list': {
      if (!Array.isArray(raw.items) || raw.items.length > 200) return null
      const items: LbListItem[] = []
      const index = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 2000 ? value : null)
      const record = (value: unknown, max: number, valid: (text: string) => boolean) => {
        const out: Record<string, string> = {}
        if (!value || typeof value !== 'object') return out
        for (const [key, text] of Object.entries(value as Record<string, unknown>).slice(0, 400)) {
          if (/^\d{1,4}$/.test(key) && typeof text === 'string' && text.length <= max && valid(text)) out[key] = text
        }
        return out
      }
      for (const item of raw.items as unknown[]) {
        if (typeof item === 'number') { const at = index(item); if (at === null) return null; items.push(at); continue }
        if (!item || typeof item !== 'object') return null
        const from = index((item as { from?: unknown }).from)
        if (from === null) return null
        items.push({
          from,
          texts: record((item as { texts?: unknown }).texts, 8000, () => true),
          rules: record((item as { rules?: unknown }).rules, 20, (text) => /^(\d{1,9}(\.\d{1,6})?|true|false)$/.test(text)),
        })
      }
      return { op: 'list', at, items }
    }
    case 'link': {
      // A una página, a un correo, a un teléfono o a otro punto de la pieza:
      // nada que pueda ejecutar código al pulsarlo.
      const url = str(raw.url, 1200).trim()
      if (!url || /[\u0000-\u0020<>"'`]/.test(url)) return null
      const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)
      if (scheme && !/^(https?|mailto|tel)$/i.test(scheme[1])) return null
      return typeof raw.blank === 'boolean' ? { op: 'link', at, url, blank: raw.blank } : { op: 'link', at, url }
    }
    case 'media': {
      const url = str(raw.url, 1200).trim()
      return /^https:\/\/[^\s<>"'`]+$/i.test(url) ? { op: 'media', at, url } : null
    }
    case 'alt':
      return { op: 'alt', at, value: str(raw.value, 300) }
    case 'aria': {
      const value = str(raw.value, 400).replace(/\s+/g, ' ').trim()
      return value ? { op: 'aria', at, value } : null
    }
    case 'html': {
      const html = str(raw.html, 60_000)
      return html.trim() ? { op: 'html', at, html } : null
    }
    case 'fmt': {
      // Solo propiedades de texto y valores sin nada que pueda cargar un recurso.
      const allowed = ['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'padding-top', 'padding-bottom', 'border-radius', 'width', 'height', 'margin-left', 'margin-right', 'display', 'overflow', 'border', 'box-shadow', 'line-height', 'text-transform', 'letter-spacing']
      const kept: string[] = []
      for (const part of str(raw.value, 400).split(';')) {
        const cut = part.indexOf(':')
        if (cut < 1) continue
        const name = part.slice(0, cut).trim().toLowerCase()
        const value = part.slice(cut + 1).trim()
        if (allowed.includes(name) && /^[#\w .%-]{1,30}$/.test(value) && (name !== 'display' || value === 'block') && (name !== 'overflow' || value === 'hidden')) kept.push(`${name}:${value}`)
      }
      return kept.length ? { op: 'fmt', at, value: kept.join(';') } : null
    }
    case 'attr': {
      const value = str(raw.value, 60).trim()
      return /^[\w .,:;#%\/-]{0,60}$/.test(value) ? { op: 'attr', at, value } : null
    }
    case 'bg': {
      const url = safeUrl(raw.url)
      return /^https:\/\//i.test(url) ? { op: 'bg', at, url } : null
    }
    case 'add': {
      const kind = str(raw.kind, 40).trim()
      return /^[a-z][a-z-]{1,23}(:\d{1,4})?$/.test(kind) ? { op: 'add', at, kind } : null
    }
    default:
      return null
  }
}

function sanitizePage(value: unknown): LbPackagePage | null {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const path = safePath(raw.path)
  if (!path) return null
  return { id: ident(raw.id, 'pg'), path, title: str(raw.title, 240) || path }
}

export function sanitizePackage(value: unknown): LbPackage {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>

  const pages: LbPackagePage[] = []
  for (const candidate of Array.isArray(raw.pages) ? (raw.pages as unknown[]).slice(0, MAX_PAGES) : []) {
    const page = sanitizePage(candidate)
    if (page) pages.push(page)
  }
  // Todo paquete con lecciones de Rise tiene su portada, también los que se
  // importaron antes de que se pudiera editar.
  if (pages.some((page) => page.path.startsWith('~leccion/')) && !pages.some((page) => page.path === LB_RISE_COVER)) {
    pages.unshift({ id: 'pg-portada', path: LB_RISE_COVER, title: 'Portada' })
  }

  const known = new Set(pages.map((page) => page.path))

  const patches: Record<string, LbPatch[]> = {}
  const add = (path: string, patch: LbPatch) => {
    // Un retoque sobre una página que ya no está en el paquete no se aplica
    // nunca: se descarta para que el guion no acumule restos invisibles.
    if (!known.has(path)) return
    ;(patches[path] ||= []).push(patch)
  }

  const readPatches = (source: unknown, into: (path: string, patch: LbPatch) => void) => {
    for (const [rawKey, list] of Object.entries((source && typeof source === 'object' ? source : {}) as Record<string, unknown>)) {
      const path = safePath(rawKey)
      if (!path || !Array.isArray(list)) continue
      for (const candidate of (list as unknown[]).slice(0, MAX_PATCHES_PER_PAGE)) {
        const patch = sanitizePatch(candidate)
        if (patch) into(path, patch)
      }
    }
  }
  readPatches(raw.patches, add)

  // Los retoques sin confirmar, si los hay. Un borrador vacío también cuenta:
  // dice que lo pendiente es haberlo quitado todo.
  let draft: Record<string, LbPatch[]> | undefined
  if (raw.draft && typeof raw.draft === 'object' && !Array.isArray(raw.draft)) {
    const pending: Record<string, LbPatch[]> = {}
    readPatches(raw.draft, (path, patch) => { if (known.has(path)) (pending[path] ||= []).push(patch) })
    draft = pending
  }

  // Formato anterior: `edits[ruta][índice] = texto`. Se lee para no perder lo
  // que ya estuviera guardado; se escribe siempre en el nuevo.
  const legacy = (raw.edits && typeof raw.edits === 'object' ? raw.edits : {}) as Record<string, unknown>
  for (const [rawKey, value] of Object.entries(legacy)) {
    const path = safePath(rawKey)
    if (!path || !value || typeof value !== 'object') continue
    for (const [slot, text] of Object.entries(value as Record<string, unknown>).slice(0, MAX_PATCHES_PER_PAGE)) {
      if (!/^\d{1,5}$/.test(slot)) continue
      add(path, { op: 'text', at: Number(slot), value: str(text, 8000) })
    }
  }

  const pkg: LbPackage = { entry: safePath(raw.entry) || pages[0]?.path || '', pages, patches }
  if (draft) pkg.draft = draft
  return pkg
}

/**
 * La pieza final guardada en `LbResource.assets`. Devuelve null cuando no hay
 * ninguna, que es el caso normal mientras el recurso está en producción.
 */
export function sanitizeFinal(value: unknown): LbFinal | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const kind: LbFinalKind = raw.kind === 'MEDIA' ? 'MEDIA' : 'PACKAGE'

  const rawOrigin = (raw.origin && typeof raw.origin === 'object' ? raw.origin : {}) as Record<string, unknown>
  const origin: LbFinal['origin'] = {
    fileName: str(rawOrigin.fileName, 300),
    importedAt: str(rawOrigin.importedAt, 40),
    bytes: num(rawOrigin.bytes, 0, 0, Number.MAX_SAFE_INTEGER),
    files: num(rawOrigin.files, 0, 0, 100_000),
  }
  const scormVersion = str(rawOrigin.scormVersion, 40); if (scormVersion) origin.scormVersion = scormVersion
  const manifestTitle = str(rawOrigin.manifestTitle, 300); if (manifestTitle) origin.manifestTitle = manifestTitle

  const base = sanitizePackage(raw)
  // Por omisión se entrega: quien adjunta una pieza final casi siempre la
  // adjunta para entregarla, y desmarcarlo es un gesto deliberado.
  const deliver = raw.deliver !== false

  if (kind === 'MEDIA') {
    const rawMedia = (raw.media && typeof raw.media === 'object' ? raw.media : {}) as Record<string, unknown>
    const url = safeUrl(rawMedia.url)
    // Un MEDIA sin archivo no es nada: se descarta entero.
    if (!url) return null
    const media: NonNullable<LbFinal['media']> = {
      url,
      contentType: str(rawMedia.contentType, 120) || 'application/octet-stream',
    }
    const captionsUrl = safeUrl(rawMedia.captionsUrl); if (captionsUrl) media.captionsUrl = captionsUrl
    const posterUrl = safeUrl(rawMedia.posterUrl); if (posterUrl) media.posterUrl = posterUrl
    if (rawMedia.seconds !== undefined) media.seconds = num(rawMedia.seconds, 0, 0, 360000)
    return { ...base, kind, deliver, origin, media }
  }

  // Un PACKAGE sin páginas o sin entrada no sirve para nada.
  if (!base.pages.length || !base.entry) return null
  return { ...base, kind, deliver, origin }
}

// ── Utilidades ───────────────────────────────────────────────────────────────

export function packageEditCount(value: LbPackage | null | undefined): number {
  if (!value) return 0
  return Object.values(value.patches).reduce((total, list) => total + list.length, 0)
}

export function pageAt(value: LbPackage | null | undefined, path: string): LbPackagePage | null {
  if (!value) return null
  const wanted = safePath(path)
  if (!wanted) return value.pages[0] || null
  return value.pages.find((page) => page.path === wanted) || null
}

/** Texto corto del estado de la pieza final, para la ficha y la biblioteca. */
export function describeFinal(final: LbFinal | null): string {
  if (!final) return 'Sin pieza final'
  if (final.kind === 'MEDIA') {
    const mb = final.origin.bytes ? ` · ${(final.origin.bytes / 1024 / 1024).toFixed(1)} MB` : ''
    return `Archivo final${final.media?.captionsUrl ? ' con subtítulos' : ''}${mb}`
  }
  const edits = packageEditCount(final)
  return `Paquete de ${final.origin.files} archivo(s)${edits ? ` · ${edits} retoque(s)` : ''}`
}
