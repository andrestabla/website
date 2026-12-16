/**
 * Learning Builder · el montaje de los videos.
 *
 * Recibe las voces, las imágenes y la música ya listas y arma el MP4 con
 * ffmpeg. Todo cuelga de la voz: los tiempos reales de cada palabra mandan
 * sobre los subtítulos, sobre el momento en que entra cada imagen y sobre la
 * duración de cada plano, que es la que después ordena los capítulos del
 * reproductor. Las imágenes no se mueven; pasan de una a otra con un fundido.
 *
 * El método es el de los videos de Cerdo Pensante (scripts/montaje-video.mjs),
 * llevado a los planos y a la marca de cada workspace.
 */
import { execFile } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const FFMPEG = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg'
const FFPROBE = process.env.FFPROBE_BIN || '/opt/homebrew/bin/ffprobe'

export const FPS = 30
export type Format = 'horizontal' | 'vertical'
/** El cuadro y, dentro de él, dónde va la imagen. */
export const FORMATS = {
  horizontal: { w: 1920, h: 1080, box: { x: 0, y: 0, w: 1920, h: 1080 } },
  vertical: { w: 1080, h: 1920, box: { x: 0, y: 560, w: 1080, h: 608 } },
} as const

/** Aire alrededor de la voz en cada plano, en segundos. */
const AIR = { first: 0.6, before: 0.45, after: 0.55, last: 1.1 }
/** Fundido entre imágenes: empieza antes de la palabra y termina cuando ya se oye. */
const FADE = 15
const LEAD = 9
/** Lo que aguanta una foto quieta antes de pedir otro encuadre. */
export const MAX_HOLD = 10
const X264 = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-r', String(FPS), '-video_track_timescale', '15360']

const frames = (s: number) => Math.round(s * FPS)
const sec = (n: number) => (n / FPS).toFixed(4)
const num = (n: number, d = 1) => n.toFixed(d).replace('.', ',').replace('-', '−')

export async function ffmpeg(args: string[]): Promise<string> {
  try {
    return (await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...args], { maxBuffer: 40 * 1024 * 1024 })).stderr
  } catch (e: any) {
    throw new Error(`El montaje falló: ${String(e.stderr || e.message).trim().slice(-500)}`)
  }
}

/** Corre tareas de a pocas a la vez, en orden. */
export async function inBatches<T, R>(items: T[], size: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i) }
  }))
  return out
}

export async function probe(file: string) {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate,duration:format=duration', '-of', 'json', file])
  const data = JSON.parse(stdout)
  const stream = (type: string) => data.streams.find((row: any) => row.codec_type === type)
  return { video: stream('video'), audio: stream('audio'), seconds: Number(data.format.duration) }
}

type Silence = { from: number; to: number }
async function silences(file: string, db: number, min: number): Promise<{ total: number; list: Silence[] }> {
  const total = (await probe(file)).seconds
  const text = await ffmpeg(['-i', file, '-vn', '-af', `silencedetect=n=${db}dB:d=${min}`, '-f', 'null', '-'])
  const list: Silence[] = []
  for (const m of text.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (m[1] === 'start') list.push({ from: Math.max(0, Number(m[2])), to: total })
    else if (list.length) list[list.length - 1].to = Number(m[2])
  }
  return { total, list }
}

type Speech = { from: number; to: number; pauses: Silence[] }
/** Dónde empieza y dónde termina de verdad la voz dentro de su archivo, y sus pausas. */
async function speech(file: string): Promise<Speech> {
  const { total, list } = await silences(file, -38, 0.16)
  const from = list[0] && list[0].from < 0.05 ? list[0].to : 0
  const last = list[list.length - 1]
  const to = last && last.to > total - 0.06 ? last.from : total
  if (!(to > from)) throw new Error('Una de las voces llegó en silencio.')
  return { from, to, pauses: list.filter((row) => row.from > from && row.to < to) }
}

// ── Texto y tiempos ──────────────────────────────────────────────────────────

export type TimedText = { text: string; startSeconds: number; endSeconds: number }
type Word = { text: string; from: number; to: number }

const wordsOf = (text: string) => text.trim().split(/\s+/).filter(Boolean)
const isFigure = (word: string) => /\d/.test(word)

/** Segundos que toma decir una palabra: las cifras se leen más largas de lo que se escriben. */
function wordSeconds(word: string): number {
  const letters = word.match(/\p{L}/gu)?.length ?? 0
  const digits = word.match(/\d/g)?.length ?? 0
  return (letters / 15.6 + (digits >= 4 ? 1.1 : digits ? digits * 0.33 + 0.15 : 0) + (word.startsWith('%') ? 0.55 : 0)) * 1.06
}

/**
 * Lleva los tiempos medidos a las palabras del guion. Se emparejan por letras,
 * no por posición, porque los signos van por aparte. null si lo que se locutó
 * no es lo que dice el guion.
 */
export function align(times: TimedText[], says: string): Word[] | null {
  const useful = (s: string) => [...s.normalize('NFC').toLowerCase()].filter((c) => /[\p{L}\p{N}%]/u.test(c))
  const letters: Array<{ c: string; from: number; to: number }> = []
  for (const t of times) {
    const chars = useful(t.text)
    chars.forEach((c, i) => {
      const step = (t.endSeconds - t.startSeconds) / chars.length
      letters.push({ c, from: t.startSeconds + step * i, to: t.startSeconds + step * (i + 1) })
    })
  }
  const out: Word[] = []
  let i = 0
  for (const text of wordsOf(says)) {
    const chars = useful(text)
    for (let k = 0; k < chars.length; k += 1) if (letters[i + k]?.c !== chars[k]) return null
    const before = out[out.length - 1]?.to ?? 0
    out.push(chars.length ? { text, from: letters[i].from, to: letters[i + chars.length - 1].to } : { text, from: before, to: before })
    i += chars.length
  }
  return i === letters.length ? out : null
}

/** Sin tiempos medidos: reparte por lo que tarda cada palabra y ancla los puntos en las pausas reales. */
function spread(says: string, voice: Speech): Word[] {
  const words = wordsOf(says)
  const pause = (w: string) => (/[.:;?!][»”")]*$/.test(w) ? 0.3 : /,$/.test(w) ? 0.08 : 0)
  const weights = words.map((w) => Math.max(0.08, wordSeconds(w)))
  const total = words.reduce((sum, w, i) => sum + weights[i] + (i < words.length - 1 ? pause(w) : 0), 0)
  const k = (voice.to - voice.from) / total
  let t = voice.from
  const out = words.map((text, i) => {
    const word = { text, from: t, to: t + weights[i] * k }
    t = word.to + pause(text) * k
    return word
  })
  const anchors = [{ i: 0, t: voice.from }]
  out.forEach((w, i) => {
    if (i === out.length - 1 || !pause(w.text)) return
    const near = voice.pauses.map((p) => ({ t: p.to, d: Math.abs(p.to - out[i + 1].from) })).sort((a, b) => a.d - b.d)[0]
    if (near && near.d < 0.9 && near.t > anchors[anchors.length - 1].t + 0.3) anchors.push({ i: i + 1, t: near.t })
  })
  const raw = out.map((w) => ({ ...w }))
  anchors.forEach((a, n) => {
    const b = anchors[n + 1] ?? { i: out.length, t: voice.to }
    const o0 = raw[a.i].from
    const o1 = b.i < out.length ? raw[b.i].from : voice.to
    for (let j = a.i; j < b.i; j += 1) {
      out[j].from = a.t + ((raw[j].from - o0) / (o1 - o0)) * (b.t - a.t)
      out[j].to = a.t + ((raw[j].to - o0) / (o1 - o0)) * (b.t - a.t)
    }
  })
  return out
}

function timeWords(says: string, voice: Speech, times?: TimedText[]): { words: Word[]; measured: boolean } {
  const got = times?.length ? align(times, says) : null
  const credible = !!got && Math.abs(got[0].from - voice.from) < 0.4 && Math.abs(got[got.length - 1].to - voice.to) < 0.5
    && got.every((w, i) => !i || w.from >= got[i - 1].from)
  const words = credible ? got! : spread(says, voice)
  words[0].from = Math.max(words[0].from, voice.from)
  words[words.length - 1].to = voice.to
  return { words, measured: credible }
}

const LINKS = new Set('a al ante bajo cada como con contra cuando de del desde donde el en entre es esa ese esta este fue ha han la las le les lo los más me mi muy ni no o para pero por que qué quien quién se ser si sin sobre son su sus también tan te tres tu un una unas unos y ya'.split(' '))
const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const endsSentence = (w: string) => /[.?!][»”")]*$/.test(w)

/** Qué tan feo es cortar después de la palabra i: los signos invitan, los enlaces y las cifras no. */
function cutCost(words: string[], i: number): number {
  const end = words[i]
  const next = words[i + 1]
  if (!next || endsSentence(end)) return 0
  if (/[:;]$/.test(end)) return 1
  if (/,$/.test(end)) return LINKS.has(bare(end)) ? 12 : 2
  let cost = 6
  if (LINKS.has(bare(end))) cost += 14
  if (isFigure(end) || next.startsWith('%')) cost += 22
  if (/^\p{Lu}/u.test(end) && /^\p{Lu}/u.test(next)) cost += 12
  if (/^(y|o|que|pero|para|en|con|si|entre|de|del)$/i.test(next)) cost -= 3
  return cost
}

export type Cue = { text: string; from: number; to: number }
/** Parte la locución en subtítulos que se leen de un golpe, cada uno con su tiempo real. */
export function subtitles(timed: Word[]): Cue[] {
  const words = timed.map((w) => w.text)
  const n = words.length
  const best = new Array(n + 1).fill(Infinity)
  const start = new Array(n + 1).fill(0)
  best[0] = 0
  for (let j = 1; j <= n; j += 1) {
    let length = -1
    for (let i = j - 1; i >= 0; i -= 1) {
      length += words[i].length + 1
      if (length > 52 && i < j - 1) break
      const lasts = timed[j - 1].to - timed[i].from
      const inside = words.slice(i, j - 1).filter(endsSentence).length
      const cost = best[i] + cutCost(words, j - 1) + 3 + Math.max(0, length - 42) * 2 + (Math.max(0, 22 - length) / 6) ** 2
        + inside * 7 + Math.max(0, 1.1 - lasts) * 14 + Math.max(0, lasts - 4) * 4
      if (cost < best[j]) { best[j] = cost; start[j] = i }
    }
  }
  const cues: Cue[] = []
  for (let j = n; j > 0; j = start[j]) cues.unshift({ text: words.slice(start[j], j).join(' '), from: timed[start[j]].from - 0.05, to: timed[j - 1].to })
  cues.forEach((cue, i) => {
    const next = cues[i + 1]
    cue.to = next && next.from - cue.to < 0.6 ? next.from : cue.to + 0.25
  })
  return cues
}

// ── Plan ─────────────────────────────────────────────────────────────────────

/** Lo que hace falta saber de un plano para montarlo. `visuals` dice de cuántas imágenes dispone y cuáles admiten otro encuadre. */
export type SceneInput = {
  id: string
  title: string
  says: string
  /** Duración escrita en el guion: manda cuando no hay voz. */
  seconds: number
  voice?: string
  times?: TimedText[]
  /** Un video con su propio sonido. */
  clip?: string
  visuals: Array<{ photo: boolean }>
}
export type Support = { visual: number; detail: boolean; at: number; shown: number }
export type ScenePlan = {
  id: string; title: string; says: string
  frames: number
  voice?: string
  clip?: string
  speech?: Speech
  before: number
  measured: boolean
  cues: Cue[]
  supports: Support[]
}

/** Parte un tramo en n pedazos parejos, cortando donde la frase respira. */
function cutsFor(words: Word[], a: number, b: number, n: number): number[] {
  const texts = words.map((w) => w.text)
  const cuts = [a]
  const span = words[b - 1].to - words[a].from
  for (let k = 1; k < n; k += 1) {
    const ideal = words[a].from + (span * k) / n
    let pick = -1
    let low = Infinity
    for (let x = cuts[cuts.length - 1] + 1; x < b - (n - k - 1); x += 1) {
      const cost = cutCost(texts, x - 1) + 5 * Math.abs(words[x].from - ideal)
      if (cost < low) { low = cost; pick = x }
    }
    if (pick < 0) break
    cuts.push(pick)
  }
  return cuts
}

/** Cuándo entra cada imagen: con voz, en la palabra que abre su tramo; sin ella, a partes iguales. */
function placeSupports(visuals: SceneInput['visuals'], words: Word[], shift: number, total: number): Support[] {
  const starts: Array<{ visual: number; detail: boolean; at: number; word: number }> = []
  if (words.length >= visuals.length * 2) {
    cutsFor(words, 0, words.length, visuals.length).forEach((word, i) => starts.push({ visual: i, detail: false, word, at: i ? words[word].from + shift : 0 }))
  } else visuals.forEach((_, i) => starts.push({ visual: i, detail: false, word: -1, at: (total * i) / visuals.length }))

  // Una foto que se queda más de la cuenta pasa a un detalle de sí misma; un esquema, en cambio, se deja leer.
  const out: typeof starts = []
  starts.forEach((row, i) => {
    out.push(row)
    const end = starts[i + 1]?.at ?? total
    if (!visuals[row.visual].photo || end - row.at <= MAX_HOLD) return
    const parts = Math.ceil((end - row.at) / (MAX_HOLD - 1.5))
    const last = starts[i + 1]?.word ?? words.length
    if (row.word >= 0 && last - row.word >= parts * 2) {
      cutsFor(words, row.word, last, parts).slice(1).forEach((word, k) => out.push({ visual: row.visual, detail: k % 2 === 0, word, at: words[word].from + shift }))
    } else for (let k = 1; k < parts; k += 1) out.push({ visual: row.visual, detail: k % 2 === 1, word: -1, at: row.at + ((end - row.at) * k) / parts })
  })
  return out.map((row, i) => ({ visual: row.visual, detail: row.detail, at: row.at, shown: (out[i + 1]?.at ?? total) - row.at }))
}

/** Mide las voces y decide cuánto dura cada plano y cuándo entra cada imagen y cada subtítulo. */
export async function planScenes(scenes: SceneInput[]): Promise<ScenePlan[]> {
  return inBatches(scenes, 4, async (scene, i) => {
    const base = { id: scene.id, title: scene.title, says: scene.says }
    if (scene.clip) {
      const total = frames((await probe(scene.clip)).seconds)
      const heard = scene.says ? await speech(scene.clip).catch(() => null) : null
      const timed = heard ? timeWords(scene.says, heard) : null
      return {
        ...base, frames: total, clip: scene.clip, before: 0, measured: true, speech: heard || undefined,
        cues: timed ? subtitles(timed.words).map((cue) => ({ ...cue, from: Math.max(0, cue.from) })) : [],
        supports: placeSupports(scene.visuals, timed?.words ?? [], 0, total / FPS),
      }
    }
    if (!scene.voice) {
      const total = frames(Math.max(2, scene.seconds))
      return { ...base, frames: total, before: 0, measured: true, cues: [], supports: placeSupports(scene.visuals, [], 0, total / FPS) }
    }
    const heard = await speech(scene.voice)
    const { words, measured } = timeWords(scene.says, heard, scene.times)
    const before = i ? AIR.before : AIR.first
    const total = frames(before + (heard.to - heard.from) + (i === scenes.length - 1 ? AIR.last : AIR.after))
    const shift = before - heard.from
    return {
      ...base, frames: total, voice: scene.voice, speech: heard, before, measured,
      cues: subtitles(words).map((cue) => ({ text: cue.text, from: Math.max(0, cue.from + shift), to: cue.to + shift })),
      supports: placeSupports(scene.visuals, words, shift, total / FPS),
    }
  })
}

/** La pista de subtítulos del reproductor, con los tiempos del video entero. */
export function webVtt(plan: ScenePlan[]): string {
  const stamp = (s: number) => {
    const ms = Math.max(0, Math.round(s * 1000))
    const pad = (n: number, size = 2) => String(n).padStart(size, '0')
    return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`
  }
  const clean = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  let start = 0
  const rows: string[] = []
  for (const scene of plan) {
    for (const cue of scene.cues) rows.push(`${stamp(start + cue.from)} --> ${stamp(start + cue.to)}\n${clean(cue.text)}`)
    start += scene.frames / FPS
  }
  return `WEBVTT\n\n${rows.join('\n\n')}\n`
}

// ── Imagen ───────────────────────────────────────────────────────────────────

/** Una imagen a cuadro completo, o un video propio colocado sobre su fondo. `last` es su último cuadro. */
export type Visual = { still: string; detail?: string; clip?: string; last: string }

/** El clip a 30 cuadros por segundo, sin sonido y puesto en su sitio del cuadro. */
export async function prepareClip(source: string, base: string, format: Format, out: string): Promise<Visual> {
  const { box } = FORMATS[format]
  await ffmpeg([
    '-i', source, '-loop', '1', '-framerate', String(FPS), '-i', base, '-an', '-filter_complex',
    `[0:v]scale=${box.w}:${box.h}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1,fps=${FPS}[c];[1:v][c]overlay=${box.x}+(${box.w}-w)/2:${box.y}+(${box.h}-h)/2:shortest=1[s]`,
    '-map', '[s]', '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p', out,
  ])
  const last = `${out}.png`
  await ffmpeg(['-sseof', '-0.3', '-i', out, '-update', '1', last])
  return { still: last, clip: out, last }
}

async function composeScene(options: {
  scene: ScenePlan; visuals: Visual[]; label?: string; cues?: string[]; previous?: string; first: boolean; last: boolean; ink: string; out: string
}): Promise<void> {
  const { scene, visuals, label, cues, previous, out } = options
  const inputs: string[] = []
  const filters: string[] = []
  let count = 0
  const input = (...args: string[]) => { inputs.push(...args); count += 1; return count - 1 }

  const cuts = scene.supports.map((row) => (row.at ? Math.max(1, frames(row.at) - LEAD) : 0))
  const tracks = scene.supports.map((row, i) => {
    const visual = visuals[row.visual]
    return {
      clip: row.detail ? undefined : visual.clip,
      still: row.detail && visual.detail ? visual.detail : visual.still,
      at: cuts[i],
      length: (cuts[i + 1] ?? scene.frames) - cuts[i] + (i < cuts.length - 1 ? FADE : 0),
    }
  })
  if (previous) tracks.unshift({ clip: undefined, still: previous, at: -1, length: FADE })
  tracks.forEach((track, i) => {
    const n = track.clip ? input('-i', track.clip) : input('-framerate', String(FPS), '-i', track.still)
    const hold = track.clip ? `tpad=stop_mode=clone:stop=${track.length}` : 'loop=loop=-1:size=1:start=0'
    filters.push(`[${n}:v]setsar=1,format=yuv420p,${hold},setpts=N/(${FPS}*TB),fps=${FPS},trim=end_frame=${track.length},settb=1/${FPS}[d${i}]`)
  })
  let top = '[d0]'
  for (let i = 1; i < tracks.length; i += 1) {
    filters.push(`${top}[d${i}]xfade=transition=fade:duration=${sec(FADE)}:offset=${sec(Math.max(0, tracks[i].at))}[x${i}]`)
    top = `[x${i}]`
  }
  if (label) {
    const n = input('-framerate', String(FPS), '-i', label)
    const from = previous ? FADE : 12
    const length = Math.max(20, scene.frames - from)
    filters.push(
      `[${n}:v]format=rgba,loop=loop=-1:size=1:start=0,setpts=N/(${FPS}*TB),fps=${FPS},trim=end_frame=${length},fade=t=in:s=0:n=9:alpha=1,settb=1/${FPS},setpts=PTS+${from}[lb]`,
      `${top}[lb]overlay=0:0:eof_action=pass[l]`,
    )
    top = '[l]'
  }
  cues?.forEach((plate, i) => {
    const n = input('-i', plate)
    const cue = scene.cues[i]
    filters.push(`${top}[${n}:v]overlay=0:0:enable='between(n,${frames(cue.from)},${frames(cue.to) - 1})'[s${i}]`)
    top = `[s${i}]`
  })
  if (options.first) { filters.push(`${top}fade=t=in:s=0:n=${FADE}:color=${options.ink}[in]`); top = '[in]' }
  if (options.last) { filters.push(`${top}fade=t=out:s=${scene.frames - 18}:n=18:color=${options.ink}[fin]`); top = '[fin]' }
  await ffmpeg([...inputs, '-filter_complex', filters.join(';'), '-map', top, '-frames:v', String(scene.frames), ...X264, out])
}

// ── Sonido ───────────────────────────────────────────────────────────────────

const STEREO = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo'

/** Las voces, cada una en su lugar exacto: solo el tramo en que se habla, con el aire de su plano. */
async function narration(plan: ScenePlan[], out: string): Promise<string> {
  const inputs: string[] = []
  const tracks = plan.map((scene, i) => {
    const samples = scene.frames * 1600
    if (scene.clip) {
      inputs.push('-i', scene.clip)
      return `[${i}:a]${STEREO},loudnorm=I=-18:TP=-2:LRA=11,aresample=48000,afade=t=in:d=0.05,apad,atrim=end_sample=${samples},asetpts=PTS-STARTPTS[a${i}]`
    }
    if (!scene.voice || !scene.speech) {
      inputs.push('-f', 'lavfi', '-t', sec(scene.frames), '-i', 'anullsrc=r=48000:cl=stereo')
      return `[${i}:a]${STEREO},apad,atrim=end_sample=${samples}[a${i}]`
    }
    inputs.push('-i', scene.voice)
    const from = Math.max(0, scene.speech.from - 0.04)
    const wait = Math.max(0, Math.round((scene.before - (scene.speech.from - from)) * 48_000))
    return `[${i}:a]${STEREO},atrim=${from.toFixed(4)}:${(scene.speech.to + 0.12).toFixed(4)},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,adelay=${wait}S|${wait}S,apad,atrim=end_sample=${samples}[a${i}]`
  })
  await ffmpeg([...inputs, '-filter_complex', `${tracks.join(';')};${plan.map((_, i) => `[a${i}]`).join('')}concat=n=${plan.length}:v=0:a=1[n]`, '-map', '[n]', '-c:a', 'pcm_s16le', out])
  return out
}

/** La cama musical del largo que haga falta: las repeticiones se funden entre sí y no se notan. */
async function musicBed(music: string, seconds: number, dir: string): Promise<string> {
  const clean = join(dir, 'musica-limpia.wav')
  const hush = 'silenceremove=start_periods=1:start_threshold=-45dB'
  await ffmpeg(['-i', music, '-vn', '-af', `aresample=48000,aformat=channel_layouts=stereo,${hush},areverse,${hush},areverse,loudnorm=I=-18:TP=-2:LRA=11,aresample=48000`, '-c:a', 'pcm_s16le', clean])
  const one = (await probe(clean)).seconds
  const cross = Math.min(4, one / 4)
  const times = Math.max(1, Math.ceil((seconds - cross) / (one - cross)))
  const out = join(dir, 'cama.wav')
  const filters: string[] = []
  let top = '[0:a]'
  for (let i = 1; i < times; i += 1) { filters.push(`${top}[${i}:a]acrossfade=d=${cross.toFixed(2)}:c1=qsin:c2=qsin[c${i}]`); top = `[c${i}]` }
  filters.push(`${top}apad,atrim=0:${seconds.toFixed(4)},afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, seconds - 2.5).toFixed(3)}:d=2.5[s]`)
  await ffmpeg([...Array.from({ length: times }, () => ['-i', clean]).flat(), '-filter_complex', filters.join(';'), '-map', '[s]', '-c:a', 'pcm_s16le', out])
  return out
}

/** Voz y música —que se agacha cuando hay voz—, a −16 LUFS en dos pasadas. */
export async function soundtrack(plan: ScenePlan[], music: string | null, dir: string): Promise<{ voice: string; mix: string; silent: boolean }> {
  const voice = await narration(plan, join(dir, 'narracion.wav'))
  const raw = join(dir, 'mezcla-cruda.wav')
  const spoken = plan.some((scene) => scene.voice || scene.clip)
  if (music) {
    const bed = await musicBed(music, (await probe(voice)).seconds, dir)
    await ffmpeg([
      '-i', voice, '-i', bed, '-filter_complex',
      `[1:a]volume=${spoken ? 0.3 : 0.9}[m];[0:a]asplit=2[v][guide];[m][guide]sidechaincompress=threshold=0.02:ratio=8:attack=30:release=500[md];[v][md]amix=inputs=2:duration=first:normalize=0[s]`,
      '-map', '[s]', '-c:a', 'pcm_f32le', raw,
    ])
  } else await ffmpeg(['-i', voice, '-c:a', 'pcm_f32le', raw])
  const mix = join(dir, 'mezcla.wav')
  const target = 'I=-16:TP=-1.5:LRA=11'
  const report = await ffmpeg(['-i', raw, '-af', `loudnorm=${target}:print_format=json`, '-f', 'null', '-'])
  const m = JSON.parse(report.slice(report.lastIndexOf('{'), report.lastIndexOf('}') + 1))
  const silent = !Number.isFinite(Number(m.input_i))
  await ffmpeg(['-i', raw, '-af', silent ? 'aresample=48000' : `loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000`, '-c:a', 'pcm_s16le', mix])
  return { voice, mix, silent }
}

// ── Armado ───────────────────────────────────────────────────────────────────

export type SceneLook = { visuals: Visual[]; label?: string; cues?: string[] }

export async function assemble(options: { format: Format; plan: ScenePlan[]; looks: SceneLook[]; mix: string; ink: string; dir: string; onScene?: (done: number) => void }): Promise<string> {
  const { format, plan, looks, dir } = options
  let done = 0
  const lastOf = (i: number) => {
    const support = plan[i].supports[plan[i].supports.length - 1]
    const visual = looks[i].visuals[support.visual]
    return support.detail && visual.detail ? visual.detail : visual.last
  }
  const parts = plan.map((_, i) => join(dir, `plano-${format}-${i}.mp4`))
  await inBatches(plan, 3, async (scene, i) => {
    await composeScene({
      scene, visuals: looks[i].visuals, label: looks[i].label, cues: looks[i].cues,
      previous: i ? lastOf(i - 1) : undefined, first: !i, last: i === plan.length - 1, ink: options.ink, out: parts[i],
    })
    options.onScene?.(++done)
  })
  const list = join(dir, `lista-${format}.txt`)
  writeFileSync(list, parts.map((part) => `file '${part}'`).join('\n'))
  const total = plan.reduce((sum, scene) => sum + scene.frames, 0)
  const audio = join(dir, 'audio.m4a')
  if (!existsSync(audio)) await ffmpeg(['-i', options.mix, '-af', `${STEREO},apad,atrim=end_sample=${total * 1600}`, '-c:a', 'aac', '-b:a', '160k', audio])
  const out = join(dir, `video-${format}.mp4`)
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-i', audio, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-movflags', '+faststart', out])
  return out
}

// ── Revisión ─────────────────────────────────────────────────────────────────

export type Check = { name: string; ok: boolean; detail: string }

/** Mide los archivos terminados contra lo que se pidió. */
export async function measure(options: { plan: ScenePlan[]; files: Partial<Record<Format, string>>; sound: { voice: string; silent: boolean } }): Promise<Check[]> {
  const { plan, files, sound } = options
  const checks: Check[] = []
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail })
  const total = plan.reduce((sum, scene) => sum + scene.frames, 0)

  const wrong: string[] = []
  for (const [format, file] of Object.entries(files) as Array<[Format, string]>) {
    const m = await probe(file)
    if (m.video?.width !== FORMATS[format].w || m.video?.height !== FORMATS[format].h) wrong.push(`${format}: mide ${m.video?.width}×${m.video?.height}`)
    if (m.video?.r_frame_rate !== `${FPS}/1`) wrong.push(`${format}: va a ${m.video?.r_frame_rate} cuadros`)
    const dv = Number(m.video?.duration), da = Number(m.audio?.duration)
    if (Math.abs(dv - total / FPS) > 0.1 || Math.abs(da - dv) > 0.1) wrong.push(`${format}: la imagen dura ${num(dv, 2)} s y el sonido ${num(da, 2)} s`)
  }
  add('Archivo', !wrong.length, wrong.join('; ') || `${num(total / FPS)} s a ${FPS} cuadros por segundo, con imagen y sonido parejos.`)

  // Se escucha la narración ya montada y se compara con lo que dicen los subtítulos.
  const { list } = await silences(sound.voice, -38, 0.16)
  let t = 0, worst = 0, where = ''
  const guessed: string[] = []
  for (const scene of plan) {
    if (scene.voice && scene.speech && scene.cues.length) {
      const from = t + scene.before
      const to = from + scene.speech.to - scene.speech.from
      const starts = list.find((row) => Math.abs(row.to - from) < 0.8)?.to ?? (t ? Infinity : 0)
      const ends = list.find((row) => Math.abs(row.from - to) < 0.8)?.from ?? Infinity
      const error = Math.max(Math.abs(t + scene.cues[0].from - starts), Math.abs(ends - to))
      if (error > worst) { worst = error; where = scene.title }
      if (!scene.measured) guessed.push(`«${scene.title}»`)
    }
    t += scene.frames / FPS
  }
  if (plan.some((scene) => scene.voice)) {
    add('Voz y subtítulos', worst <= 0.3, worst > 0.3
      ? `En «${where}» el subtítulo se separa ${Number.isFinite(worst) ? `${num(worst, 2)} s` : 'demasiado'} de la voz.`
      : guessed.length
        ? `Van con la voz. En ${guessed.length === plan.filter((scene) => scene.voice).length ? 'todos los planos' : guessed.join(', ')} los tiempos se calcularon con las pausas de la voz, no palabra por palabra.`
        : `Cada subtítulo usa el tiempo real de sus palabras; la mayor diferencia es de ${num(worst, 2)} s.`)
  }
  const cutShort = plan.filter((scene) => scene.cues.length && scene.cues.map((cue) => cue.text).join(' ') !== wordsOf(scene.says).join(' '))
  if (plan.some((scene) => scene.cues.length)) add('Texto completo', !cutShort.length, cutShort.length ? `Faltan palabras en los subtítulos de ${cutShort.map((scene) => `«${scene.title}»`).join(', ')}.` : 'Los subtítulos dicen todo lo que dice la voz.')

  const main = files.horizontal || Object.values(files)[0]!
  if (sound.silent) add('Sonido', false, 'El video no tiene ni voz ni música.')
  else {
    const report = await ffmpeg(['-i', main, '-vn', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'])
    const sum = report.slice(report.lastIndexOf('Summary:'))
    const lufs = Number(sum.match(/I:\s+(-?[\d.]+) LUFS/)?.[1])
    const peak = Number(sum.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1])
    const ok = Math.abs(lufs + 16) <= 1.8 && peak <= -0.5
    add('Sonido', ok, `Volumen de ${num(lufs)} LUFS y pico de ${num(peak)} dB${ok ? ', dentro de lo recomendado' : '; lo recomendado es −16 LUFS con el pico bajo −0,5 dB'}.`)
  }
  const dark = await ffmpeg(['-i', main, '-an', '-vf', 'scale=320:-2,blackdetect=d=0.5:pic_th=0.98:pix_th=0.04', '-f', 'null', '-'])
  add('Cuadros vacíos', !/black_start/.test(dark), /black_start/.test(dark) ? 'Hay un tramo en negro.' : 'No hay tramos en negro.')
  return checks
}

/** Hojas de cuatro cuadros, tomados del video terminado, para mirarlo plano por plano. */
export async function contactSheets(plan: ScenePlan[], file: string, format: Format, dir: string): Promise<Array<{ name: string; text: string }>> {
  let start = 0
  const moments = plan.flatMap((scene) => {
    const from = start
    start += scene.frames
    return scene.supports.filter((row) => !row.detail).map((row) => ({ scene, frame: from + frames(row.at + row.shown / 2), image: row.visual }))
  })
  const [w, h, tile] = format === 'horizontal' ? [960, 540, '2x2'] : [480, 854, '4x1']
  const groups = Array.from({ length: Math.ceil(moments.length / 4) }, (_, i) => moments.slice(i * 4, i * 4 + 4))
  return inBatches(groups, 3, async (group, n) => {
    const name = `hoja-${format}-${n + 1}.jpg`
    await ffmpeg([
      ...group.flatMap((m) => ['-ss', sec(m.frame), '-i', file]),
      '-filter_complex', `${group.map((_, x) => `[${x}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=${w}:${h},setsar=1[c${x}]`).join(';')};${group.map((_, x) => `[c${x}]`).join('')}concat=n=${group.length}:v=1:a=0,tile=${tile}:padding=8:color=0x888888[s]`,
      '-map', '[s]', '-frames:v', '1', '-update', '1', '-q:v', '3', join(dir, name),
    ])
    const places = format === 'horizontal' ? ['arriba a la izquierda', 'arriba a la derecha', 'abajo a la izquierda', 'abajo a la derecha'] : ['primero', 'segundo', 'tercero', 'cuarto']
    return { name, text: group.map((m, x) => `${places[x]}: plano ${m.scene.id}, imagen ${m.image + 1}`).join('; ') }
  })
}
