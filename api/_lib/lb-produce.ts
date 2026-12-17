/**
 * Learning Builder · la IA del recurso producido, en los formatos que no son
 * bloques.
 *
 * El OVA y la lectura tienen su guía en ai.ts (los bloques del workspace). Las
 * presentaciones interactivas, los pódcast, los videos y las rutas guardan
 * otra forma de JSON: aquí se le describe a la IA cada una, campo por campo,
 * con las reglas que importan para producir (planos que suman la duración,
 * intervenciones con su hablante, puntos activos con posición).
 *
 * Lo que la IA no puede producir —el audio locutado, el video montado, los
 * fotogramas, los fondos— no se pierde al aplicar su propuesta: se conserva
 * del contenido anterior para cada pieza que mantenga su id.
 */
import type { LbDirectives } from '../../src/learning/lib/directives.js'
import { familyOf, type LbFamily, type LbResourceContent } from '../../src/learning/lib/content.js'

const SHAPES: Record<Exclude<LbFamily, 'blocks' | 'mirror'>, string> = {
  scenes: `Presentación interactiva por escenas. JSON:
{
  "cover": { "kicker": "", "title": "", "subtitle": "", "summary": "" },
  "scenes": [
    { "id": "", "title": "", "intro": "texto que se lee sin tocar nada",
      "hotspots": [ { "id": "", "x": 0-100, "y": 0-100, "shape": "pin", "label": "rótulo corto", "body": "lo que aparece al pulsarlo" } ] }
  ]
}
Reglas: entre 3 y 6 puntos activos por escena, repartidos (x e y en porcentaje, sin encimarse); "label" de pocas palabras; "body" con la explicación completa.`,
  podcast: `Pódcast a varias voces. JSON:
{
  "cover": { "kicker": "", "title": "", "subtitle": "", "summary": "" },
  "speakers": [ { "id": "v1", "name": "", "role": "conduce | experta invitada | …", "style": "indicación de interpretación" } ],
  "cues": [ { "id": "", "part": "intro | dialogue | insight | question | outro", "speakerId": "v1", "title": "rótulo del tramo", "text": "lo que se locuta, completo", "notes": "música, efecto o pausa (no se locuta)" } ]
}
Reglas: entre 2 y 3 hablantes; cada intervención con su "speakerId" (las cortinillas, sin hablante); escrito para el oído: frases cortas, sin listas ni paréntesis; empieza con "intro" y cierra con "outro".`,
  video: `Guion técnico de video por planos. JSON:
{
  "cover": { "kicker": "", "title": "", "subtitle": "", "summary": "" },
  "shots": [ { "id": "", "title": "", "kind": "title | talking | broll | screencast | animation | interview | outro", "seconds": 10, "narration": "lo que se dice (es también la transcripción)", "visual": "lo que se ve: plano, imagen, gráfico", "onScreen": "rótulo sobre la imagen", "notes": "indicaciones de producción (no se publican)" } ]
}
Reglas: "seconds" realistas para la locución (unas 2,5 palabras por segundo); abre con un plano "title" (la cortinilla de inicio) y cierra con uno "outro" (la cortinilla de cierre), los dos sin "narration"; la suma de los planos es la duración del video. Cada plano lleva una sola idea y no pasa de 20 segundos: si se dice más, son dos planos. "visual" describe una imagen que se pueda dibujar o encontrar en un banco, sin textos dentro; los textos van en "onScreen", cortos y tomados de lo que se dice (varios rótulos, uno por renglón).`,
  route: `Ruta de aprendizaje de un curso. JSON:
{
  "cover": { "kicker": "", "title": "", "subtitle": "", "summary": "" },
  "competencies": [""],
  "audience": "", "prerequisites": "", "assessment": "",
  "modules": [ { "id": "", "title": "", "summary": "", "outcome": "", "weeks": 2,
    "activities": [ { "id": "", "title": "", "kind": "OVA | LECTURA | INTERACTIVE | PODCAST | VIDEO | TALLER | FORO | EVALUACION | ENCUENTRO | PROYECTO", "mode": "autonomo | acompanado | sincronico", "hours": 2, "description": "", "evidence": "qué entrega o demuestra el estudiante" } ] } ]
}
Reglas: cada módulo con su resultado ("outcome") y entre 2 y 6 actividades; las horas suman la dedicación real del curso.`,
}

/** La forma del JSON de un formato que no es de bloques; null para los de bloques y las piezas importadas. */
export function produceShape(kind: string): string | null {
  const family = familyOf(kind)
  return family === 'blocks' || family === 'mirror' ? null : SHAPES[family]
}

/** ¿Trae la propuesta algo con que trabajar? */
export function hasSubstance(kind: string, content: LbResourceContent): boolean {
  const any = content as any
  switch (familyOf(kind)) {
    case 'scenes': return Array.isArray(any.scenes) && any.scenes.length > 0
    case 'podcast': return Array.isArray(any.cues) && any.cues.some((cue: any) => cue.text)
    case 'video': return Array.isArray(any.shots) && any.shots.length > 0
    case 'route': return Array.isArray(any.modules) && any.modules.length > 0
    case 'mirror': return false
    default: return Array.isArray(any.lessons) && any.lessons.length > 0
  }
}

const STOP = new Set(['para', 'como', 'desde', 'entre', 'sobre', 'tema', 'leccion', 'pantalla', 'parte', 'cada', 'esta', 'este', 'estas', 'estos', 'donde', 'cuando', 'hacia', 'hasta', 'según', 'segun'])

/** Las palabras con peso de un texto, sin tildes ni palabras vacías. */
function keywords(text: string): Set<string> {
  return new Set(
    String(text || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .split(/[^a-z0-9ñ]+/)
      .filter((word) => word.length > 3 && !STOP.has(word)),
  )
}

/**
 * Las fotos que ya estaban en las lecciones no se pierden al rehacer el
 * recurso desde el guion: la IA no produce imágenes, así que cada foto vuelve
 * a la lección que más se parece a la suya y, dentro de ella, a la pantalla
 * que acompañaba (por las palabras de su título y de su texto alternativo),
 * justo después de ese título, donde el motor la pone al lado de la prosa. Las
 * palabras poco comunes pesan más que las que se repiten en todo el recurso
 * («matriz», «estrategia»). Una foto que abría su lección vuelve a abrirla.
 * Si nada se parece, va a la lección que ocupa el mismo lugar relativo. Una
 * foto que la propuesta ya trae no se repite.
 */
function keepLessonImages(before: any, after: any) {
  const oldLessons: any[] = Array.isArray(before.lessons) ? before.lessons : []
  const newLessons: any[] = Array.isArray(after.lessons) ? after.lessons : []
  if (!oldLessons.length || !newLessons.length) return
  const present = new Set<string>()
  for (const lesson of newLessons) for (const block of lesson.blocks || []) if (block.type === 'image' && block.media?.url) present.add(block.media.url)

  // Cada foto anterior, con lo que la rodeaba.
  type Photo = { block: any; words: Set<string>; lessonWords: Set<string>; atStart: boolean; place: number }
  const photos: Photo[] = []
  oldLessons.forEach((lesson, li) => {
    let heading = ''
    for (const block of lesson.blocks || []) {
      if (block.type === 'heading' && block.variant !== 'h3') heading = String(block.text || '')
      if (block.type !== 'image' || !block.media?.url || present.has(block.media.url)) continue
      photos.push({
        block,
        words: keywords(`${heading} ${block.media.alt || ''} ${block.caption || ''}`),
        lessonWords: keywords(lesson.title),
        atStart: !heading,
        place: oldLessons.length > 1 ? li / (oldLessons.length - 1) : 0,
      })
    }
  })
  if (!photos.length) return

  // Los lugares posibles: el comienzo de cada lección y cada título de pantalla.
  type Spot = { lesson: number; index: number; words: Set<string>; taken: boolean }
  const spots: Spot[] = []
  const lessonWords: Array<Set<string>> = []
  newLessons.forEach((lesson, li) => {
    const all = keywords(lesson.title)
    spots.push({ lesson: li, index: -1, words: keywords(lesson.title), taken: false })
    ;(lesson.blocks || []).forEach((block: any, bi: number) => {
      if (block.type !== 'heading' || block.variant === 'h3') return
      const words = keywords(block.text)
      words.forEach((word) => all.add(word))
      spots.push({ lesson: li, index: bi, words, taken: false })
    })
    lessonWords.push(all)
  })
  // Peso de cada palabra: cuanto más se repite entre las pantallas, menos dice.
  const df = new Map<string, number>()
  for (const spot of spots) for (const word of spot.words) df.set(word, (df.get(word) || 0) + 1)
  const score = (a: Set<string>, b: Set<string>) => {
    let total = 0
    for (const word of a) if (b.has(word)) total += 1 / (df.get(word) || 1)
    return total
  }

  const inserts: Array<{ spot: Spot; block: any }> = []
  for (const photo of photos) {
    const words = new Set([...photo.words, ...photo.lessonWords])
    let lesson = -1
    let best = 0
    lessonWords.forEach((set, li) => {
      const value = score(words, set) + score(photo.lessonWords, keywords(newLessons[li].title)) * 2
      const near = 1 - Math.abs(photo.place - (newLessons.length > 1 ? li / (newLessons.length - 1) : 0))
      if (value + near * 0.01 > best) { best = value + near * 0.01; lesson = li }
    })
    if (best < 0.05) lesson = Math.round(photo.place * (newLessons.length - 1))
    const own = spots.filter((spot) => spot.lesson === lesson && !spot.taken)
    const start = own.find((spot) => spot.index === -1)
    let chosen: Spot | undefined = photo.atStart ? start : undefined
    if (!chosen) {
      let top = 0
      for (const spot of own) {
        const value = score(photo.words, spot.words)
        if (value > top) { top = value; chosen = spot }
      }
    }
    chosen = chosen || start || own[0] || spots.find((spot) => !spot.taken)
    if (!chosen) break
    chosen.taken = true
    inserts.push({ spot: chosen, block: photo.block })
  }

  // De atrás hacia adelante, para que los índices sigan valiendo.
  inserts
    .sort((x, y) => y.spot.lesson - x.spot.lesson || y.spot.index - x.spot.index)
    .forEach(({ spot, block }) => {
      const blocks = newLessons[spot.lesson].blocks || (newLessons[spot.lesson].blocks = [])
      blocks.splice(spot.index + 1, 0, structuredClone(block))
    })
}

/**
 * Vuelve a poner en la propuesta lo que la IA no produce y ya existía: audio,
 * película, fotogramas, fondos e imágenes de las piezas que conservan su id.
 */
export function keepMedia(kind: string, previous: LbResourceContent, next: LbResourceContent): LbResourceContent {
  const before = previous as any
  const after = structuredClone(next) as any
  const byId = (list: any[] | undefined) => new Map((list || []).map((item) => [item.id, item]))
  switch (familyOf(kind)) {
    case 'podcast': {
      const cues = byId(before.cues)
      const speakers = byId(before.speakers)
      for (const cue of after.cues || []) if (!cue.audio && cues.get(cue.id)?.audio) cue.audio = cues.get(cue.id).audio
      for (const speaker of after.speakers || []) if (!speaker.voiceId && speakers.get(speaker.id)?.voiceId) speaker.voiceId = speakers.get(speaker.id).voiceId
      if (!after.master && before.master) after.master = before.master
      break
    }
    case 'video': {
      const shots = byId(before.shots)
      for (const shot of after.shots || []) {
        const old = shots.get(shot.id)
        for (const key of ['still', 'stills', 'clip', 'baked']) if (!shot[key] && old?.[key]) shot[key] = old[key]
      }
      if (!after.film && before.film) after.film = before.film
      if (!after.production && before.production) after.production = before.production
      break
    }
    case 'scenes': {
      const scenes = byId(before.scenes)
      for (const scene of after.scenes || []) {
        const old = scenes.get(scene.id)
        if (!old) continue
        if (!scene.background && old.background) scene.background = old.background
        const spots = byId(old.hotspots)
        for (const spot of scene.hotspots || []) if (!spot.media && spots.get(spot.id)?.media) spot.media = spots.get(spot.id).media
      }
      break
    }
    default:
      // El diseño (Rise o presentación) lo elige quien produce, no la IA.
      if (before.layout && !after.layout) after.layout = before.layout
      keepLessonImages(before, after)
      break
  }
  if (before.cover?.media && after.cover && !after.cover.media) after.cover.media = before.cover.media
  const art = (before.cover as { art?: string } | undefined)?.art
  if (art && after.cover) (after.cover as { art?: string }).art = art
  return after as LbResourceContent
}

// ── Ajustar una sola parte del recurso ───────────────────────────────────────

/** Lo que se le pide a la IA para ajustar los textos de una parte, y solo esos. */
export function partPrompt(at: {
  workspace: string; title: string; kind: string; course: string; directives: LbDirectives
  rows: Array<{ n: number; label: string; text: string }>; around: string; instruction: string
}): string {
  const style = at.directives.instructional.ai
  return `Eres editor de recursos educativos digitales de ${at.workspace}. Ajustas UNA parte del recurso «${at.title}» (${at.kind}${at.course ? `, curso «${at.course}»` : ''}). Lo demás del recurso no se toca.

ESTILO DEL WORKSPACE:
Tono: ${style.tone}
Nivel de lectura: ${style.readingLevel}
${style.instructions ? `Manual de estilo del cliente:\n${style.instructions}` : ''}
${at.around ? `\nLO QUE VA ALREDEDOR (solo para que no desentone ni se repita; no lo cambies):\n${at.around}\n` : ''}
LOS TEXTOS DE ESTA PARTE, cada uno con su número y su función:
${JSON.stringify(at.rows)}

PETICIÓN:
${at.instruction}

Devuelve SOLO este JSON, sin Markdown alrededor:
{ "summary": "qué cambiaste, en una frase corta", "changes": [ { "n": 0, "value": "el texto nuevo, completo" } ] }

REGLAS
- En "changes" van solo los textos que cambian, cada uno entero y con su número. No se pueden crear ni eliminar textos.
- Conserva la función de cada texto: un título sigue siendo un título corto, un rótulo sigue siendo un rótulo.
- Conserva los enlaces [texto](dirección), las fórmulas, las citas y los marcadores del texto original; los saltos de párrafo son una línea en blanco. Puedes usar **negrita** y *cursiva*, nada de HTML.
- Si es una pregunta con opciones, no cambies cuál es verdadera ni lo que afirma cada una, y cuida que sigan teniendo una extensión parecida.
- No inventes cifras, fuentes, citas ni nombres. Un ejemplo que se pida puede ser ilustrativo, sin datos que parezcan reales.
- Escribe en español formal y natural, con la ortografía de la RAE, salvo que el texto esté en otro idioma.
- Si la petición no se puede cumplir así, devuelve "changes": [] y di por qué en "summary".`
}

/** Los textos que la IA propone para una parte del recurso, saneados; null si no dijo nada que sirva. */
export function finishPart(data: any): { changes: Array<{ n: number; value: string }>; summary: string } | null {
  const rows: any[] = Array.isArray(data?.changes) ? data.changes.slice(0, 120) : []
  const changes = rows.flatMap((row) => {
    const n = Number.isInteger(row?.n) && row.n >= 0 ? (row.n as number) : null
    const value = typeof row?.value === 'string' ? row.value.replace(/<\/?[a-z][^>]*>/gi, '').trim().slice(0, 6000) : ''
    return n !== null && value ? [{ n, value }] : []
  })
  const summary = typeof data?.summary === 'string' ? data.summary.trim().slice(0, 700) : ''
  return changes.length || summary ? { changes, summary } : null
}
