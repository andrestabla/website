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
Reglas: "seconds" realistas para la locución (unas 2,5 palabras por segundo); abre con "title" y cierra con "outro"; la suma de los planos es la duración del video.`,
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
      for (const shot of after.shots || []) if (!shot.still && shots.get(shot.id)?.still) shot.still = shots.get(shot.id).still
      if (!after.film && before.film) after.film = before.film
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
      break
  }
  if (before.cover?.media && after.cover && !after.cover.media) after.cover.media = before.cover.media
  return after as LbResourceContent
}
