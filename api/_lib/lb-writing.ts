/**
 * Learning Builder · el agente que escribe la Escritura y el Guion.
 *
 * Arma el prompt con todo lo que el recurso ya sabe de sí mismo —la planeación
 * del curso y del programa, los insumos del experto, lo que ya está escrito y,
 * para el Guion, la Escritura de la que parte— y dice qué forma debe tener el
 * documento según el tipo de recurso: un video se guioniza por escenas («lo
 * que se dice / lo que se ve»), un OVA por pantallas, un cuestionario con sus
 * claves y retroalimentaciones.
 *
 * La respuesta es HTML con una lista corta de etiquetas. No se publica tal
 * cual: el editor lo carga en TipTap (que descarta lo que no conoce) y lo que
 * se guarda es su JSON, que renderDocHtml vuelve a escribir.
 */
import { planningPrompt, type LbPlanningContext } from './lb-planning.js'
import type { LbDirectives } from '../../src/learning/lib/directives.js'
import { kindSpec } from '../../src/learning/lib/resources.js'

export type LbWritingStage = 'TEXTO' | 'GUION'

/** Cómo se organiza el guion de cada tipo de recurso. */
const GUION_SHAPE: Record<string, string> = {
  OVA: `Guion por pantallas. Para cada pantalla un <h2> con «Pantalla N · Título» y después una tabla de dos columnas (<th>Campo</th><th>Contenido</th>) con estas filas: Texto en pantalla, Interacción (acordeón, pestañas, pasos, tarjetas, comprobación…), Imagen o recurso gráfico sugerido, Nota de producción. Incluye una pantalla de presentación con resultados de aprendizaje y una de cierre con síntesis.`,
  LECTURA: `Guion de lectura interactiva por apartados: <h2> por apartado, el texto completo en párrafos, y al final de cada apartado una «Comprobación» con una pregunta de selección única (cuatro opciones de igual extensión, la correcta marcada con «(correcta)» y su retroalimentación).`,
  VIDEO: `Guion técnico de video por escenas: una tabla con las columnas <th>Escena</th><th>Lo que se dice</th><th>Lo que se ve</th><th>Tiempo</th>. «Lo que se dice» es la locución completa; «Lo que se ve» describe plano, texto en pantalla y gráficos. Al final, la duración total estimada.`,
  PODCAST: `Guion de pódcast a varias voces: una tabla con <th>Voz</th><th>Texto</th><th>Nota (música, efecto, pausa)</th>, con apertura, desarrollo y cierre. Indica la duración estimada.`,
  INTERACTIVE: `Guion de presentación interactiva por escenas: <h2> por escena con su fondo sugerido, y una tabla de puntos activos con <th>Punto</th><th>Qué muestra al pulsarlo</th>.`,
  INFOGRAFIA: `Guion de infografía: título, subtítulo, los bloques de información en el orden de lectura (una tabla con <th>Bloque</th><th>Texto</th><th>Dato o ícono</th>), la jerarquía visual y la fuente de cada dato.`,
  JUEGO: `Guion de juego: propósito de aprendizaje, mecánica, niveles o retos (tabla <th>Reto</th><th>Qué hace quien juega</th><th>Retroalimentación</th>), puntaje y condición de victoria.`,
  ROUTE: `Ruta de aprendizaje por módulos: <h2> por módulo con sus resultados, temas y una tabla de actividades (<th>Actividad</th><th>Tipo</th><th>Peso</th><th>Duración</th>).`,
  CUESTIONARIO: `Cuestionario: para cada pregunta un <h3> «Pregunta N», el enunciado (un caso breve cuando sirva para analizar), cuatro opciones a), b), c) y d) de igual extensión y sin opciones parcialmente correctas, la clave («Respuesta correcta: …») y la retroalimentación de cada opción.`,
  TAREA: `Tarea: propósito, consigna, pasos numerados, entregable (formato, extensión), criterios de evaluación y una rúbrica en tabla (<th>Criterio</th><th>Excelente</th><th>Aceptable</th><th>Insuficiente</th>).`,
  IMPORT: `Guion del recurso por partes, con su texto completo y las notas de producción de cada parte.`,
}

/** Qué contiene la Escritura según el tipo: contenido para aprender o base de la actividad. */
function escrituraShape(kind: string): string {
  if (kind === 'CUESTIONARIO') return 'El contenido base del cuestionario: lo que se evalúa, los conceptos y casos de los que saldrán las preguntas, con sus fuentes.'
  if (kind === 'TAREA') return 'El contenido base de la tarea: el propósito, los conceptos que pone en juego y el caso o problema que la sostiene, con sus fuentes.'
  return 'El contenido temático completo del recurso: introducción, desarrollo por temas (<h2> por tema, <h3> por subtema), ejemplos situados en el contexto del curso, una síntesis y las referencias. Prosa completa, no listas de frases sueltas.'
}

export function writingPrompt(options: {
  stage: LbWritingStage
  mode: 'draft' | 'revise'
  workspaceName: string
  directives: LbDirectives
  resource: { kind: string; title: string; course?: string | null; unit?: string | null }
  planning: LbPlanningContext[]
  sources: Array<{ name: string; text: string }>
  current: string
  escritura?: string
  instruction: string
  web: boolean
}): string {
  const { stage, mode, directives, resource } = options
  const spec = kindSpec(resource.kind)
  const ai = directives.instructional.ai
  const budget = 50_000
  const perSource = options.sources.length ? Math.max(4000, Math.floor(budget / options.sources.length)) : 0
  const corpus = options.sources.map((source) => `### INSUMO: ${source.name}\n${source.text.slice(0, perSource)}`).join('\n\n')
  const shape = stage === 'GUION' ? GUION_SHAPE[resource.kind] || GUION_SHAPE.OVA : escrituraShape(resource.kind)

  return `Eres ${stage === 'GUION' ? 'diseñador instruccional y guionista' : 'autor disciplinar'} de ${options.workspaceName}. Escribes ${stage === 'GUION' ? 'el GUION (la adecuación instruccional, narrativa y didáctica)' : 'la ESCRITURA (el contenido)'} de un recurso de tipo «${spec.label}» titulado «${resource.title}», del curso «${resource.course || '—'}», unidad «${resource.unit || '—'}».
${planningPrompt(options.planning)}

${stage === 'GUION' && options.escritura ? `ESCRITURA APROBADA DE LA QUE PARTE ESTE GUION (respeta su contenido; adécualo, no lo reemplaces):\n${options.escritura}\n` : ''}
${corpus ? `INSUMOS DEL EXPERTO DISCIPLINAR (fuente principal de contenido):\n${corpus}\n` : ''}
${options.current ? `LO QUE YA ESTÁ ESCRITO:\n${options.current}\n` : ''}
${options.instruction ? `INDICACIÓN DE QUIEN ESCRIBE:\n${options.instruction}\n` : ''}
${mode === 'revise' ? 'TAREA: devuelve el documento completo ya modificado según la indicación, conservando intacto lo que la indicación no toca.' : 'TAREA: escribe el documento completo.'}

FORMA DEL DOCUMENTO:
${shape}

ESTILO DEL WORKSPACE:
Tono: ${ai.tone}
Nivel de lectura: ${ai.readingLevel}
Norma de citación: ${ai.citationStyle}
${ai.instructions ? `Manual de estilo:\n${ai.instructions}` : ''}

REGLAS:
- Español formal de Colombia, claro y sin lenguaje comercial. Tratamiento coherente en todo el documento.
- ${options.web
    ? 'Puedes buscar en la web para actualizar datos, normas y ejemplos. Prefiere fuentes académicas, oficiales o de organismos reconocidos. Cada dato tomado de la web se cita en el texto y entra en «sources».'
    : 'No tienes búsqueda web: usa solo los insumos, la planeación y lo ya escrito. No inventes cifras, normas ni referencias.'}
- No inventes referencias bibliográficas: cita solo fuentes reales que estén en los insumos, en la planeación o que hayas consultado.
- El HTML solo puede usar: h2, h3, p, strong, em, ul, ol, li, blockquote, table, tr, th, td, a (con href https). Nada de estilos, clases, scripts ni imágenes.

Devuelve SOLO un objeto JSON, sin Markdown alrededor, con esta forma exacta:
{ "html": "<h2>…</h2><p>…</p>", "notes": "una o dos frases: qué hiciste y qué falta decidir", "sources": [ { "title": "", "url": "https://…" } ] }`
}

/**
 * Lo que devolvió la IA, ya normalizado. Sin búsqueda web, una fuente solo se
 * acepta si su dirección aparece en lo que se le dio (insumos, planeación, lo
 * escrito): así no se cuela una referencia inventada con apariencia de real.
 */
export function finishWriting(data: any, webSources: Array<{ title: string; url: string }> = [], knownText?: string) {
  const html = typeof data?.html === 'string' ? data.html.slice(0, 400_000) : ''
  const listed: Array<{ title: string; url: string }> = Array.isArray(data?.sources) ? data.sources : []
  const seen = new Set<string>()
  const sources = [...listed, ...webSources]
    .map((row) => ({ title: String(row?.title || row?.url || '').slice(0, 300), url: String(row?.url || '').slice(0, 1000) }))
    .filter((row) => /^https?:\/\//i.test(row.url) && !seen.has(row.url) && seen.add(row.url))
    .filter((row) => knownText === undefined || knownText.includes(row.url))
    .slice(0, 30)
  return { html, notes: typeof data?.notes === 'string' ? data.notes.slice(0, 600) : '', sources }
}
