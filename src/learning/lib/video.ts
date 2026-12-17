/**
 * Learning Builder · video.
 *
 * Un video se compone antes de rodarse: el guion técnico es una lista de
 * planos, y cada plano dice cuánto dura, qué se ve, qué se dice y qué texto
 * aparece en pantalla. De esa lista salen tres cosas sin trabajo extra: el
 * storyboard que revisa el cliente, los capítulos del reproductor y la
 * transcripción accesible.
 *
 * Por eso el recurso vive igual antes y después de la pieza final: mientras no
 * haya video montado se publica el guion; cuando lo hay, el mismo guion se
 * convierte en su índice. La duración de cada plano da el punto exacto al que
 * salta cada capítulo, así que el índice es correcto desde el primer día.
 *
 * Lo importa la UI y también el API, así que no puede depender de React.
 */
import type { LbCover, LbMedia } from './blocks.js'
import type { LbDirectives } from './directives.js'
import {
  clock, coverAnchors, coverIssues, ident, newLbId, num, pick, safeUrl, sanitizeCover, sanitizeMedia, str,
  type LbAnchorTarget, type LbIssue,
} from './common.js'

export const LB_SHOT_KINDS = ['title', 'talking', 'broll', 'screencast', 'animation', 'interview', 'outro'] as const
export type LbShotKind = (typeof LB_SHOT_KINDS)[number]

export const LB_SHOT_KIND_LABEL: Record<LbShotKind, string> = {
  title: 'Cortinilla de inicio',
  talking: 'A cámara',
  broll: 'Recurso',
  screencast: 'Captura de pantalla',
  animation: 'Animación',
  interview: 'Entrevista',
  outro: 'Cortinilla de cierre',
}

/** Las cortinillas no llevan locución: una apertura o un cierre que habla es un plano más. */
export const isBumper = (shot: LbShot | undefined): shot is LbShot => !!shot && (shot.kind === 'title' || shot.kind === 'outro') && !shot.narration?.trim()
/** Cómo se llama lo que es un plano. */
export const shotKindLabel = (shot: LbShot) => (shot.narration?.trim() && shot.kind === 'title' ? 'Apertura' : shot.narration?.trim() && shot.kind === 'outro' ? 'Cierre' : LB_SHOT_KIND_LABEL[shot.kind])

/** Lo que dura cada cortinilla, en segundos. */
export const BUMPER_SECONDS = { title: 4, outro: 5 } as const
const bumper = (kind: 'title' | 'outro'): LbShot => ({ id: newLbId('p'), title: LB_SHOT_KIND_LABEL[kind], kind, seconds: BUMPER_SECONDS[kind] })

/** Todo video abre y cierra con su cortinilla: agrega la que falte. */
export function withBumpers(content: LbVideoContent): LbVideoContent {
  const { shots } = content
  const opens = isBumper(shots[0]) && shots[0].kind === 'title'
  const closes = shots.length > 1 && isBumper(shots[shots.length - 1]) && shots[shots.length - 1].kind === 'outro'
  if (!shots.length || (opens && closes)) return content
  return { ...content, shots: [...(opens ? [] : [bumper('title')]), ...shots, ...(closes ? [] : [bumper('outro')])] }
}

export type LbShot = {
  id: string
  title: string
  kind: LbShotKind
  /** Duración del plano en segundos: de aquí salen los capítulos. */
  seconds: number
  /** Qué se ve. */
  visual?: string
  /** Qué se dice: es también la transcripción. */
  narration?: string
  /** Rótulo que aparece sobre la imagen. */
  onScreen?: string
  /** La imagen del plano: la del storyboard y la que se monta en el video. */
  still?: LbMedia
  /** Más imágenes para un plano largo: se reparten el tiempo con la primera. */
  stills?: LbMedia[]
  /** Un video propio para el plano (a cámara, captura de pantalla); con `sound`, se oye el suyo y no la locución. */
  clip?: { url: string; sound?: boolean }
  /** La imagen ya trae su texto dibujado: se muestra entera y el rótulo no se repite encima. */
  baked?: boolean
  /** Indicaciones de producción: no se publican. */
  notes?: string
}

export type LbVideoContent = {
  cover: LbCover
  /** La pieza montada, cuando existe. */
  film?: {
    url: string
    poster?: string
    /** Pista de subtítulos WebVTT. */
    captionsUrl?: string
    /** Los mismos subtítulos, en texto: así salen también fuera de la web, donde el archivo no se deja leer. */
    captions?: string
    /** El mismo video en vertical, para redes y teléfono. */
    verticalUrl?: string
    /** Cuando lo produjo el builder: de qué producción salió y cómo estaba cada plano. */
    made?: { job: string; at: string; trial?: boolean; shots: string[] }
  }
  /** Cómo se produce: la voz, la música y los formatos elegidos. */
  production?: LbVideoProduction
  /** La versión aprobada del guion de la que salió la locución (video-script.ts). */
  script?: { version: number }
  shots: LbShot[]
}

export type LbVideoProduction = {
  voice: string
  music: string
  /** Solo con música propia: el archivo subido. */
  musicUrl?: string
  vertical?: boolean
  /** Subtítulos dibujados sobre la imagen, además de la pista. */
  burn?: boolean
}

// ── Saneamiento ──────────────────────────────────────────────────────────────

const MAX_SHOTS = 120
/** Imágenes de más que admite un plano. */
export const MAX_STILLS = 5

function sanitizeShot(value: unknown, index: number): LbShot {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const shot: LbShot = {
    id: ident(raw.id, 'p'),
    title: str(raw.title, 200) || `Plano ${index + 1}`,
    kind: pick(raw.kind, LB_SHOT_KINDS, 'broll'),
    // Con un decimal: al producir, la duración sale de la voz real y de ella dependen los capítulos.
    seconds: num(Number(raw.seconds) * 10, 100, 10, 36000) / 10,
  }
  const visual = str(raw.visual, 2000); if (visual) shot.visual = visual
  const narration = str(raw.narration, 4000); if (narration) shot.narration = narration
  const onScreen = str(raw.onScreen, 400); if (onScreen) shot.onScreen = onScreen
  const still = sanitizeMedia(raw.still); if (still) shot.still = still
  const stills = (Array.isArray(raw.stills) ? raw.stills : []).slice(0, MAX_STILLS).flatMap((row) => { const media = sanitizeMedia(row); return media ? [media] : [] })
  if (shot.still && stills.length) shot.stills = stills
  const rawClip = (raw.clip && typeof raw.clip === 'object' ? raw.clip : {}) as Record<string, unknown>
  const clipUrl = safeUrl(rawClip.url); if (clipUrl) shot.clip = { url: clipUrl, ...(rawClip.sound ? { sound: true } : {}) }
  if (raw.baked) shot.baked = true
  const notes = str(raw.notes, 2000); if (notes) shot.notes = notes
  return shot
}

export function sanitizeVideo(value: unknown): LbVideoContent {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const shots = (Array.isArray(raw.shots) ? (raw.shots as unknown[]).slice(0, MAX_SHOTS) : []).map(sanitizeShot)
  const content: LbVideoContent = { cover: sanitizeCover(raw.cover), shots }
  // Las placas que antes se llamaban «Cabecera» y «Cierre» son ahora cortinillas: toman su nombre, su duración y el título del recurso.
  for (const shot of shots) {
    if (!isBumper(shot) || shot.clip || shot.title !== (shot.kind === 'title' ? 'Cabecera' : 'Cierre')) continue
    const kind = shot.kind as 'title' | 'outro'
    shot.title = LB_SHOT_KIND_LABEL[kind]
    // Con un video ya montado, lo demás se queda como se montó.
    if ((raw.film as { url?: unknown } | undefined)?.url) continue
    shot.seconds = Math.min(shot.seconds, BUMPER_SECONDS[kind])
    if (shot.onScreen === content.cover.title) delete shot.onScreen
  }

  const rawFilm = (raw.film && typeof raw.film === 'object' ? raw.film : {}) as Record<string, unknown>
  const url = safeUrl(rawFilm.url)
  if (url) {
    content.film = { url }
    const poster = safeUrl(rawFilm.poster); if (poster) content.film.poster = poster
    const captionsUrl = safeUrl(rawFilm.captionsUrl); if (captionsUrl) content.film.captionsUrl = captionsUrl
    const captions = str(rawFilm.captions, 120_000); if (/^\uFEFF?WEBVTT/.test(captions)) content.film.captions = captions
    const verticalUrl = safeUrl(rawFilm.verticalUrl); if (verticalUrl) content.film.verticalUrl = verticalUrl
    const made = (rawFilm.made && typeof rawFilm.made === 'object' ? rawFilm.made : null) as Record<string, unknown> | null
    if (made && Array.isArray(made.shots)) {
      content.film.made = {
        job: str(made.job, 40), at: str(made.at, 40), ...(made.trial ? { trial: true } : {}),
        shots: made.shots.slice(0, MAX_SHOTS).map((row) => str(row, 60)),
      }
    }
  }
  if (raw.production && typeof raw.production === 'object') content.production = sanitizeProduction(raw.production)
  const version = Number((raw.script as { version?: unknown } | undefined)?.version)
  if (Number.isInteger(version) && version > 0) content.script = { version }
  return content
}

export function sanitizeProduction(value: unknown): LbVideoProduction {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const musicUrl = safeUrl(raw.musicUrl)
  const music = str(raw.music, 20)
  return {
    voice: LB_VIDEO_VOICES.some((row) => row.key === raw.voice) ? String(raw.voice) : LB_VIDEO_VOICES[0].key,
    music: music === 'propia' && !musicUrl ? 'ninguna' : LB_VIDEO_MUSIC.some((row) => row.key === music) ? music : 'piano',
    ...(musicUrl ? { musicUrl } : {}),
    ...(raw.vertical ? { vertical: true } : {}),
    ...(raw.burn ? { burn: true } : {}),
  }
}

export function scaffoldVideo(title: string): LbVideoContent {
  return {
    cover: { title, summary: '', outcomes: [] },
    shots: [
      bumper('title'),
      { id: newLbId('p'), title: 'Planteamiento', kind: 'talking', seconds: 30, visual: '', narration: '' },
      bumper('outro'),
    ],
  }
}

// ── Validación ───────────────────────────────────────────────────────────────

export function validateVideo(content: LbVideoContent, directives: LbDirectives): LbIssue[] {
  const rules = directives.instructional.rules
  const issues: LbIssue[] = coverIssues(content.cover, rules)

  if (!content.shots.length) {
    issues.push({ level: 'error', message: 'El guion no tiene ningún plano.' })
  }

  for (const shot of content.shots) {
    if (!shot.visual && !shot.still) {
      issues.push({
        level: 'warning', blockId: shot.id,
        message: `El plano «${shot.title}» no describe qué se ve ni trae fotograma.`,
      })
    }
    if (shot.still?.url && rules.requireImageAlt && !shot.still.alt) {
      issues.push({
        level: 'error', blockId: shot.id,
        message: `El fotograma de «${shot.title}» no tiene texto alternativo.`,
      })
    }
  }

  const spoken = content.shots.filter((shot) => (shot.narration || '').trim()).length
  if (!spoken) {
    issues.push({ level: 'warning', message: 'Ningún plano tiene locución: no habrá transcripción.' })
  }

  if (content.film?.made?.trial) {
    issues.push({ level: 'error', message: 'El video es de prueba: lleva la voz sintética del Mac. Prodúcelo con una voz definitiva antes de publicarlo.' })
  }
  const drift = filmDrift(content)
  if (drift.length) {
    issues.push({
      level: 'warning',
      message: `El video ya no coincide con el guion: ${drift.slice(0, 4).join('; ')}${drift.length > 4 ? ` y ${drift.length - 4} más` : ''}. Actualízalo en «Producir y publicar».`,
    })
  }

  if (content.film?.url && !content.film.captionsUrl && !content.film.captions) {
    issues.push({
      level: 'warning',
      message: 'El video montado no trae subtítulos; la transcripción por planos queda como alternativa.',
    })
  }

  const total = videoSeconds(content)
  if (total > 900) {
    issues.push({
      level: 'warning',
      message: `El guion suma ${clock(total)}: por encima de quince minutos la atención se cae.`,
    })
  }

  return issues
}

// ── Producción ───────────────────────────────────────────────────────────────

/** Las voces que ofrece el builder. Las cuatro primeras son colombianas, del catálogo de Magnific. */
export const LB_VIDEO_VOICES = [
  { key: '846', name: 'Valentina Santos', detail: 'Mujer, cálida y natural', magnific: 846 },
  { key: '1286', name: 'Ignacio Bustamante', detail: 'Hombre, locutor profesional', magnific: 1286 },
  { key: '612', name: 'Sofía Ramírez', detail: 'Mujer, cercana y conversacional', magnific: 612 },
  { key: '1297', name: 'Gonzalo Quintana', detail: 'Hombre, paisa, cálido', magnific: 1297 },
  { key: 'prueba', name: 'Voz de prueba', detail: 'Sin costo, para ver el ritmo antes de gastar. No se publica', magnific: 0 },
] as const

/** Las camas musicales; la propia se sube, y las demás se crean una vez por workspace y se reutilizan. */
export const LB_VIDEO_MUSIC = [
  { key: 'piano', name: 'Piano sobrio', prompt: 'Solo piano, sober and reflective, sparse notes, slow tempo' },
  { key: 'calida', name: 'Guitarra cálida', prompt: 'Warm nylon guitar and soft pads, hopeful and calm, gentle movement' },
  { key: 'marimba', name: 'Marimba suave', prompt: 'Colombian Pacific marimba de chonta with soft hand percussion, warm, light movement' },
  { key: 'pulso', name: 'Pulso electrónico discreto', prompt: 'Minimal electronic pulse with soft synthesizers, steady, modern and discreet' },
  { key: 'propia', name: 'Mi música', prompt: '' },
  { key: 'ninguna', name: 'Sin música', prompt: '' },
] as const

/** Créditos de Magnific: la voz cobra por carácter; la música, por pista. */
export const voiceCredits = (text: string) => Math.ceil(text.trim().length * 0.2)
export const MUSIC_CREDITS = 80

/** La marca que resume cómo está un plano: si cambia, el video montado ya no lo refleja. */
export function shotMark(shot: LbShot): string {
  const says = (shot.narration || '').trim()
  const parts = [
    shot.kind, says, (shot.onScreen || '').trim(), shot.clip?.url || '', shot.clip?.sound ? 1 : 0, shot.baked ? 1 : 0,
    shot.still?.url || '', ...(shot.stills || []).map((row) => row.url),
    // Con voz, la duración la pone la voz; sin ella, la que se escribió.
    says || shot.clip?.sound ? '' : shot.seconds,
  ].join('\u0001')
  let hash = 5381
  for (let i = 0; i < parts.length; i += 1) hash = ((hash * 33) ^ parts.charCodeAt(i)) >>> 0
  return `${shot.id}:${hash.toString(36)}`
}

/** Qué cambió en el guion desde que se montó el video, plano por plano; vacío si coincide o si el video no lo hizo el builder. */
export function filmDrift(content: LbVideoContent): string[] {
  const made = content.film?.made
  if (!made) return []
  const now = content.shots.map(shotMark)
  if (now.length === made.shots.length && now.every((mark, i) => mark === made.shots[i])) return []
  const idOf = (mark: string) => mark.slice(0, mark.lastIndexOf(':'))
  const before = new Map(made.shots.map((mark) => [idOf(mark), mark]))
  const changes = content.shots.flatMap((shot, i) => {
    const old = before.get(shot.id)
    return !old ? [`«${shot.title}» es nuevo`] : old !== now[i] ? [`«${shot.title}» cambió`] : []
  })
  const left = made.shots.filter((mark) => !content.shots.some((shot) => shot.id === idOf(mark))).length
  if (left) changes.push(left === 1 ? 'se quitó un plano' : `se quitaron ${left} planos`)
  return changes.length ? changes : ['cambió el orden de los planos']
}

/** ¿Le falta imagen a este plano? Las cortinillas llevan la marca. */
export const lacksImage = (shot: LbShot) => !shot.still?.url && !shot.clip?.url && shot.kind !== 'title' && shot.kind !== 'outro'

/** Lo que se le pide a la imagen de un plano: lo que se ve o, si no está escrito, lo que se dice. */
export const briefOf = (shot: LbShot) => (shot.visual || shot.narration || '').replace(/\s+/g, ' ').trim().slice(0, 900)

/** Lo que tarda en decirse un texto en voz alta; las cifras se leen más largas de lo que se escriben. */
export function spokenSeconds(text: string): number {
  return Math.round(String(text || '').trim().split(/\s+/).filter(Boolean).reduce((sum, word) => {
    const digits = word.match(/\d/g)?.length ?? 0
    return sum + (word.match(/\p{L}/gu)?.length ?? 0) / 14 + (digits >= 4 ? 1.1 : digits ? digits * 0.33 + 0.15 : 0) + (/[.:;?!]/.test(word) ? 0.35 : word.endsWith(',') ? 0.1 : 0)
  }, 0))
}

/** La duración de cada plano, ajustada a lo que se dice en él. */
export function retimeShots(shots: LbShot[]): LbShot[] {
  return shots.map((shot) => {
    const says = spokenSeconds(shot.narration || '')
    return says && !shot.clip?.sound ? { ...shot, seconds: Math.max(3, says + 1) } : shot
  })
}

// ── Dividir y unir ───────────────────────────────────────────────────────────

/** Un plano con más locución que esto cansa con una sola imagen. */
export const LONG_SHOT = 35

/** Dónde partir lo que se dice: entre dos frases, lo más cerca de la mitad; si es una sola, tras una coma. */
function middleOf(text: string): number {
  const half = text.length / 2
  const nearest = (rule: RegExp) => [...text.matchAll(rule)].map((m) => m.index + m[0].length).filter((at) => at > 0 && at < text.length)
    .sort((a, b) => Math.abs(a - half) - Math.abs(b - half))[0]
  const sentence = nearest(/[.!?…][»”")]*\s+|\n+/g)
  return sentence ?? nearest(/[,;:]\s+/g) ?? nearest(/\s+/g) ?? 0
}

/** ¿Se puede partir? Hace falta más de una palabra, y que la voz no venga dentro de un video. */
export const canSplit = (shot: LbShot) => !shot.clip?.sound && (shot.narration || '').trim().split(/\s+/).length > 1

/**
 * Parte un plano en dos sin cambiar una palabra de lo que se dice. `at` es el
 * cursor de quien escribe; sin él, se parte entre frases. Las imágenes de más
 * pasan al segundo, y la duración total sigue igual.
 */
export function splitShot(shots: LbShot[], id: string, at?: number): LbShot[] {
  if (shots.length >= MAX_SHOTS) return shots
  return shots.flatMap((shot) => {
    if (shot.id !== id || !canSplit(shot)) return [shot]
    const text = shot.narration!.trim()
    const lead = shot.narration!.length - shot.narration!.trimStart().length
    let cut = at === undefined ? 0 : at - lead
    // El cursor en mitad de una palabra la deja entera en el primero.
    if (cut > 0) while (cut < text.length && !/\s/.test(text[cut]) && !/\s/.test(text[cut - 1])) cut += 1
    if (cut <= 0 || !text.slice(0, cut).trim() || !text.slice(cut).trim()) cut = middleOf(text)
    const says = [text.slice(0, cut).trim(), text.slice(cut).trim()]
    if (!says[0] || !says[1]) return [shot]
    const share = spokenSeconds(says[0]) / Math.max(1, spokenSeconds(says[0]) + spokenSeconds(says[1]))
    const first = Math.min(shot.seconds - 0.5, Math.max(0.5, Math.round(shot.seconds * share * 10) / 10))
    const labels = (shot.onScreen || '').split('\n').filter((line) => line.trim())
    const keep = Math.ceil(labels.length / 2)
    const [still, ...rest] = shot.stills || []
    const { stills: _stills, baked: _baked, clip: _clip, ...base } = shot
    return [
      { ...shot, narration: says[0], seconds: first, onScreen: labels.slice(0, keep).join('\n') || undefined, stills: undefined },
      {
        ...base, id: newLbId('p'), title: `${shot.title} (2)`.slice(0, 200), narration: says[1], seconds: Math.round((shot.seconds - first) * 10) / 10,
        onScreen: labels.slice(keep).join('\n') || undefined, still, stills: rest.length ? rest : undefined, ...(still && shot.baked ? { baked: true } : {}),
      },
    ]
  })
}

/** Parte los planos largos las veces que haga falta. */
export function splitLong(shots: LbShot[]): LbShot[] {
  let out = shots
  for (let turn = 0; turn < MAX_SHOTS; turn += 1) {
    const long = out.find((shot) => canSplit(shot) && spokenSeconds(shot.narration || '') > LONG_SHOT)
    const next = long ? splitShot(out, long.id) : out
    if (next.length === out.length) return out
    out = next
  }
  return out
}

/** ¿Se puede unir con el que sigue? Ni las cortinillas ni los videos se mezclan. */
export function canJoin(shots: LbShot[], index: number): boolean {
  const pair = [shots[index], shots[index + 1]]
  return pair.every((shot) => shot && !shot.clip && shot.kind !== 'title' && shot.kind !== 'outro')
    && pair.reduce((sum, shot) => sum + (shot.narration?.length || 0), 0) < 3900
    && pair.reduce((sum, shot) => sum + (shot.still?.url ? 1 : 0) + (shot.stills?.length || 0), 0) <= MAX_STILLS + 1
}

/** Une un plano con el que sigue: lo que se dice, seguido; las imágenes, una tras otra. */
export function joinShots(shots: LbShot[], index: number): LbShot[] {
  if (!canJoin(shots, index)) return shots
  const [a, b] = [shots[index], shots[index + 1]]
  const both = (key: 'narration' | 'visual' | 'onScreen' | 'notes', max: number) => [...new Set([a[key]?.trim(), b[key]?.trim()].filter(Boolean))].join('\n').slice(0, max) || undefined
  const [still, ...stills] = [a, b].flatMap((shot) => [...(shot.still?.url ? [shot.still] : []), ...(shot.stills || [])])
  const joined: LbShot = {
    ...a,
    narration: [a.narration?.trim(), b.narration?.trim()].filter(Boolean).join(/[.!?…»”"]$/.test(a.narration?.trim() || '') ? '\n' : ' ') || undefined,
    visual: both('visual', 2000), onScreen: both('onScreen', 400), notes: both('notes', 2000),
    seconds: Math.round((a.seconds + b.seconds) * 10) / 10,
    still, stills: stills.length ? stills : undefined, baked: (a.baked && b.baked) || undefined,
  }
  return [...shots.slice(0, index), joined, ...shots.slice(index + 2)]
}

// ── Utilidades ───────────────────────────────────────────────────────────────

export function videoSeconds(content: LbVideoContent): number {
  return Math.round(content.shots.reduce((total, shot) => total + shot.seconds, 0) * 10) / 10
}

/** Punto de entrada de cada plano, acumulando duraciones. */
export function shotStarts(content: LbVideoContent): number[] {
  const starts: number[] = []
  let elapsed = 0
  for (const shot of content.shots) {
    starts.push(elapsed)
    elapsed += shot.seconds
  }
  return starts
}

export function videoAnchorTargets(content: LbVideoContent): LbAnchorTarget[] {
  const targets = coverAnchors(content.cover)
  const starts = shotStarts(content)
  content.shots.forEach((shot, index) => {
    targets.push({
      anchor: `block:${shot.id}`,
      kind: 'block',
      label: `${clock(starts[index])} · ${shot.title}`,
      preview: (shot.narration || shot.visual || '').slice(0, 120),
      depth: 1,
    })
  })
  return targets
}
