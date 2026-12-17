/**
 * Learning Builder · asistencia de IA.
 *
 * Dos trabajos, ambos gobernados por las directivas del workspace:
 *
 *  - `draft`: produce el recurso completo. Parte del Guion de la etapa 2 si
 *    existe —es lo que se aprobó para producir—, de la Escritura si no, y de
 *    los insumos del experto. En un OVA o una lectura solo usa los bloques que
 *    el workspace habilita; en los demás formatos (interactiva, pódcast, video,
 *    ruta) la forma la describe lb-produce.ts.
 *  - `revise`: una petición puntual sobre lo ya producido (reescribir un
 *    apartado, añadir una comprobación, acortar un plano).
 *  - `piece`: lo mismo, pero sobre la pieza producida —el HTML que se
 *    entrega—. No la reescribe: propone retoques puntuales sobre la página
 *    abierta (cambiar un texto, quitar un bloque, insertar un componente), que
 *    son los mismos que hace a mano quien edita, y se deshacen igual.
 *
 * La IA nunca escribe directo en la base de datos: devuelve una propuesta que
 * el editor muestra para aceptar o descartar. Todo lo que vuelve pasa por el
 * saneador antes de llegar a la UI.
 */
import { AiOfflineError, aiRoute, ownJson } from '../_lib/lb-ai-route.js'
import { denied, guard, requireModule } from '../_lib/lb-auth.js'
import { lbDataSources, lbSources, loadResource } from '../_lib/lb-store.js'
import { planningContextFor, planningPrompt } from '../_lib/lb-planning.js'
import { canEditStage } from '../../src/learning/lib/roles.js'
import { enqueueAiJob, readAiJob } from '../_lib/lb-ai-queue.js'
import { LB_BLOCK_SPECS, sanitizeBlock, type LbBlock, type LbBlockType } from '../../src/learning/lib/blocks.js'
import { familyOf, sanitizeResourceContent, validateResourceContent, type LbResourceContent } from '../../src/learning/lib/content.js'
import { kindSpec } from '../../src/learning/lib/resources.js'
import { approvedScript, stageDocText } from '../_lib/lb-stages.js'
import { applyScript, hasScript } from '../../src/learning/lib/video-script.js'
import { withBumpers, type LbVideoContent } from '../../src/learning/lib/video.js'
import { finishPart, hasSubstance, keepMedia, partPrompt, produceShape } from '../_lib/lb-produce.js'
import type { LbDirectives } from '../../src/learning/lib/directives.js'

type VercelRequest = any
type VercelResponse = any

/** Cuánto insumo se le pasa al modelo. Por encima de esto se trunca por documento. */
const SOURCE_BUDGET = 60_000

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** Describe al modelo, en su propio lenguaje, los bloques que puede usar. */
function blockGuide(allowed: LbBlockType[]): string {
  return allowed
    .map((type) => {
      const spec = LB_BLOCK_SPECS[type]
      const variants = spec.variants ? ` · variant: ${spec.variants.map((v) => v.value).join(' | ')}` : ''
      const itemFields = spec.itemFields ? ` · items[]: { ${spec.itemFields.join(', ')} }` : ''
      const fields = spec.fields.filter((field) => field !== 'items' && field !== 'piles')
      const own = fields.length ? ` · campos: ${fields.join(', ')}` : ''
      const piles = spec.fields.includes('piles') ? ' · piles[]: { id, title } (las categorías; cada item lleva en pileId el id de la suya)' : ''
      return `- "${type}" (${spec.label}): ${spec.hint}${own}${variants}${itemFields}${piles}`
    })
    .join('\n')
}

function rulesGuide(directives: LbDirectives): string {
  const structure = directives.instructional
  const rules = structure.rules
  const ai = structure.ai
  const sections = structure.sections
    .map((section) => `  · ${section.key} → «${section.title}»${section.required ? ' (obligatoria)' : ''}${section.hint ? `: ${section.hint}` : ''}`)
    .join('\n')
  return `Cada lección se llama "${structure.lessonLabel}".
Secciones que debe cubrir el OVA (usa sectionKey con la clave exacta):
${sections}
Entre ${structure.minLessons} y ${structure.maxLessons} lecciones.
Comprobaciones: mínimo ${rules.minChecksPerLesson} por lección y ${rules.minChecksTotal} en total.
Párrafos de máximo ${rules.maxParagraphChars} caracteres.
${rules.requireImageAlt ? 'Toda imagen necesita texto alternativo.' : ''}
${rules.requireCoverSummary ? 'La portada necesita un resumen de presentación.' : ''}
${rules.requireOutcomes ? 'La portada necesita resultados de aprendizaje.' : ''}
Tono: ${ai.tone}
Nivel de lectura: ${ai.readingLevel}
Alrededor de ${ai.blocksPerLesson} bloques por lección.
Norma de citación cuando uses una fuente de datos: ${ai.citationStyle}.
${ai.instructions ? `Manual de estilo del cliente:\n${ai.instructions}` : ''}`
}

const SHAPE = `Devuelve SOLO un objeto JSON con esta forma exacta:
{
  "cover": { "kicker": "", "title": "", "subtitle": "", "summary": "", "outcomes": ["…"] },
  "lessons": [
    { "title": "", "kicker": "", "sectionKey": "", "blocks": [ { "type": "", "variant": "", "text": "", "caption": "", "brief": "", "items": [ { "title": "", "description": "" } ], "piles": [ { "id": "", "title": "" } ] } ] }
  ]
}
Reglas del JSON: sin comentarios, sin campos fuera de los descritos, sin Markdown alrededor.
En el texto puedes usar **negrita** y *cursiva*; nada de HTML.
No inventes cifras, fuentes ni citas que no estén en los insumos.`

/**
 * Cómo se produce un OVA desde su guion por pantallas: cada pantalla del guion
 * es una pantalla del OVA, con el mismo título, el mismo texto y el mismo
 * mecanismo. El motor ya dibuja la portada, el menú, la ayuda y el cierre.
 */
const GUION_TO_BLOCKS = `CÓMO PASAR EL GUION AL OVA (una pantalla del guion = una pantalla del OVA)
- Portada → "cover": title, subtitle (curso y unidad) y summary; los resultados de aprendizaje de la presentación van a "outcomes". Menú, Cómo navegar y Contraportada no se producen: el OVA ya los genera.
- Cada Sección es una lección: la de «Inicio» (caso o presentación) es la primera; cada «Tema N · …» es una lección con el nombre del tema como "title" (sin «Tema N»); «Cierre» (síntesis y referencias) es la última.
- Cada pantalla empieza con un bloque "heading" (variant "h2") con su título exacto. Si tiene Instrucción, sigue un "paragraph" con ella. Luego su contenido, en este orden: el Texto en pantalla en "paragraph" (o "list" si son viñetas), el mecanismo en UN solo bloque y el Recuadro al final.
- Mecanismo → bloque:
  Expositiva → solo los párrafos · Comparación → "table" (encabezados en "text" separados por " | ", una fila por item: title = primera columna, description = el resto separado por " | ") · Pestañas → "tabs" · Acordeón → "accordion" · Tarjetas → "flashcards" (title = anverso, back = reverso) · Pasos → "process" · Infografía → "process" · Infografía con puntos → "tabs" (un item por punto) · Pregunta y Caso → "check" variant "choice" ("text" = enunciado; items = opciones con "correct" true en la clave y en "feedback" la retroalimentación de acierto en la clave y el descarte más la de error en las demás) · Relacionar → "check" variant "matching" (title = concepto, match = su pareja) · Actividad → "note" variant "example" con caption «Actividad» y la consigna completa en "text" · Video → "video" · Referencias → "list" variant "bulleted", una referencia por item.
- Elementos «Rótulo — contenido»: el rótulo va a "title" y el contenido a "description" (o "back" en tarjetas), completo.
- Recuadro → "note": «Escena del caso» y «Notas del caso» variant "example" con ese caption; «¿Sabías que…?» y «Dato interesante» variant "info"; «Ten en cuenta» variant "warning"; «Llévalo a tu aula» variant "success". El caption es el rótulo del recuadro.
- No produzcas los campos técnicos (Decisión pedagógica, Interacción y estados, Accesibilidad, Fuente, Imagen sugerida): son para el equipo, no para el estudiante.
- Conserva el texto del guion literal y completo; no resumas ni fusiones pantallas.`

const RISE_GUION_TO_BLOCKS = `CÓMO PASAR EL GUION AL OVA (guion vertical por lecciones: una lección del guion = una lección del OVA)
- «Lección 0 – Introducción» → "cover": title (el del recurso), subtitle (curso y unidad) y summary (la frase y el texto de portada); los objetivos van a "outcomes". Lo demás de la Lección 0 (qué encontrarás, propósito, ruta) es la primera lección del OVA.
- Cada «Lección N – Título» es una lección con ese título (sin «Lección N –») y un "kicker" de dos o tres palabras que la nombra («El punto de partida», «La decisión»). Cada <h3> es un bloque "heading" (variant "h2") con su texto exacto: abre un apartado numerado.
- La prosa va a "paragraph" (o "list" si son viñetas), literal y completa. La frase de impacto en negrita que abre la lección es su PRIMER bloque: "statement" (sube a la cabecera de la lección).
- Notas, con el variant que les da su banda: «Idea clave» → "note" variant "key" · «Importante» → "important" · «Pregunta orientadora» → "question" · «Para recordar» → "remember" · «Aplicación al caso» de un solo párrafo → "case". No repitas el rótulo en el caption: la banda ya lo pone. Las demás notas → "info", "warning", "success" o "example" con su rótulo en el caption.
- Interacciones, según su línea [Producción] (usa solo bloques de la lista de arriba; si falta uno, el más cercano): objetivos de la lección → "objectives" · proceso o pasos → "process" variant "cards" · línea de tiempo → "timeline" · acordeón → "accordion" · pestañas → "tabs" · tarjetas → "flashcards" (title = anverso, back = reverso) · carrusel o «Aplicación al caso» en varias láminas → "carousel" · imagen o documento con marcadores → "hotspots" · clasificación → "sorting" · relacionar columnas → "check" variant "matching" · tarjetas de completar o de respuesta → "reveal" (title con ___ en el hueco, back = respuesta) · escenario con decisiones → "scenario" · verdadero o falso → "truefalse" · comparación de dos o tres opciones → "compare" · cifras → "stats" · pódcast o audio → "audio" · enlaces de consulta → "links". Elementos «Rótulo — contenido»: rótulo a "title", contenido completo a "description".
- Imágenes: donde el guion pide una fotografía, ilustración, infografía o documento (en su línea [Producción] o en un comentario «PIEZA SUGERIDA») pon un bloque "image" sin "media" y con "brief": qué debe mostrar la imagen, en una o dos frases tomadas del guion (encuadre, personas, objeto, estilo). Variant "aside" si acompaña a un párrafo (ese párrafo va en su "text" y no se repite como "paragraph"); "wide" si va sola o es una infografía. El pie, si el guion lo da, en "caption". No inventes direcciones de imagen. Si la pieza es un documento o imagen con marcadores → "hotspots" con su "brief".
- Tablas → "table" (encabezados en "text" separados por " | ", una fila por item).
- Comprobación → "check": las opciones con « ✔» llevan "correct" true; cada línea «Si elegiste…» es el "feedback" de su opción. El ✔ y los rótulos «Si elegiste…» no se muestran.
- Referencias → última lección, "list" variant "bulleted", una referencia por item.
- Las líneas «[Producción]» y los «Comentario al margen» dicen qué bloque de Rise corresponde: úsalos para elegir el bloque, pero no los muestres. Los Anexos tampoco se producen: son para el equipo.
- Conserva el texto del guion literal y completo; no resumas ni fusiones lecciones.`

/**
 * Lo que propuso la IA, saneado con el motor de su formato, con el audio, el
 * video y las imágenes que ya existían, y revisado; null si no sirve.
 */
function finishContent(kind: string, data: any, directives: LbDirectives, previous: LbResourceContent) {
  const proposed = keepMedia(kind, previous, sanitizeResourceContent(kind, data, directives))
  const proposal = familyOf(kind) === 'video' ? withBumpers(proposed as LbVideoContent) : proposed
  if (!hasSubstance(kind, proposal)) return null
  return { content: proposal, issues: validateResourceContent(kind, proposal, directives) }
}

/** En un video, la IA propone imágenes, rótulos y ritmo; lo que se dice es lo aprobado, palabra por palabra. */
async function withApprovedScript(resource: any, workspace: any, data: any, directives: LbDirectives) {
  if (familyOf(resource.kind) !== 'video' || !Array.isArray(data?.shots)) return data
  const script = await approvedScript(resource.id, workspace).catch(() => null)
  return hasScript(script) ? applyScript(sanitizeResourceContent(resource.kind, data, directives) as LbVideoContent, script) : data
}

/** Un retoque que la IA propone sobre la pieza producida. */
type PieceChange =
  | { op: 'text'; at: number; value: string }
  | { op: 'remove'; at: number }
  | { op: 'insert'; at: number; where: 'before' | 'after'; block: LbBlock }

const natural = (value: unknown): number | null => {
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 && n < 100_000 ? n : null
}

/** Lo que propuso la IA para la pieza, saneado; null si no dijo nada que sirva. */
function finishPiece(data: any, allowed: LbBlockType[]): { changes: PieceChange[]; summary: string } | null {
  const rows: any[] = Array.isArray(data?.changes) ? data.changes.slice(0, 80) : []
  const changes: PieceChange[] = []
  for (const row of rows) {
    const op = String(row?.op || '')
    if (op === 'text') {
      const at = natural(row.t)
      const value = typeof row.value === 'string' ? row.value.replace(/<[^>]+>/g, '').slice(0, 6000) : ''
      if (at !== null && value.trim()) changes.push({ op, at, value })
    } else if (op === 'remove') {
      const at = natural(row.b)
      if (at !== null) changes.push({ op, at })
    } else if (op === 'insert') {
      const at = natural(row.b)
      const block = sanitizeBlock(row.block, allowed)
      if (at !== null && block) changes.push({ op, at, where: row.where === 'before' ? 'before' : 'after', block })
    }
  }
  const summary = text(data?.summary, 700)
  return changes.length || summary ? { changes, summary } : null
}

const NO_PART = 'La IA no devolvió una propuesta utilizable. Reintenta o di el cambio de otra forma.'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const op = String(body.op || 'draft')
  const resourceId = text(body.resourceId, 40)
  if (!resourceId) return res.status(400).json({ ok: false, error: 'Falta el recurso' })

  try {
    const gate = await requireModule(req)
    if (!gate.ok) return denied(res, gate)

    const loaded = await loadResource(resourceId)
    if (!loaded) return res.status(404).json({ ok: false, error: 'Recurso no encontrado' })
    const { resource, workspace, directives, content } = loaded

    const check = await guard(req, resource.workspaceId, 'ai.use', gate.session)
    if (!check.ok) return denied(res, check)
    // El asistente escribe el recurso producido: es de quien edita esa etapa.
    if (!canEditStage(check.role, 'producido')) {
      return res.status(403).json({ ok: false, error: 'El recurso producido lo editan el gestor y el diseñador gráfico' })
    }

    // Lo que la Mac ya terminó: se procesa igual que una respuesta directa.
    if (op === 'job') {
      const job = await readAiJob(text(body.jobId, 40))
      if (!job || job.resourceId !== resourceId) return res.status(404).json({ ok: false, error: 'Ese trabajo no existe' })
      if (job.status === 'ERROR') return res.status(200).json({ ok: true, status: 'ERROR', error: job.error })
      if (job.status !== 'DONE') return res.status(200).json({ ok: true, status: job.status })
      if (job.options?.context?.part) {
        const part = finishPart(job.result?.data)
        return res.status(200).json(part ? { ok: true, status: 'DONE', providerUsed: 'claude-mac', ...part } : { ok: true, status: 'ERROR', error: NO_PART })
      }
      if (job.options?.context?.piece) {
        const piece = finishPiece(job.result?.data, directives.instructional.blocks.filter((type) => type !== 'continue'))
        if (!piece) return res.status(200).json({ ok: true, status: 'ERROR', error: 'La IA no devolvió retoques utilizables. Reintenta o di el cambio de otra forma.' })
        return res.status(200).json({ ok: true, status: 'DONE', providerUsed: 'claude-mac', ...piece })
      }
      const finished = finishContent(resource.kind, await withApprovedScript(resource, workspace, job.result?.data, directives), directives, content)
      if (!finished) return res.status(200).json({ ok: true, status: 'ERROR', error: 'La IA no devolvió un recurso utilizable. Reintenta o ajusta la indicación.' })
      return res.status(200).json({ ok: true, status: 'DONE', providerUsed: 'claude-mac', ...finished })
    }

    // Un ajuste sobre la pieza producida. La página la manda el editor ya
    // numerada —es el navegador quien cuenta textos y bloques—, así que lo que
    // vuelve apunta a los mismos números que un retoque hecho a mano.
    if (op === 'piece') {
      const instruction = text(body.instruction, 2000)
      if (!instruction) return res.status(400).json({ ok: false, error: 'Dime qué quieres cambiar' })
      const rows: any[] = Array.isArray(body.rows) ? body.rows.slice(0, 4000) : []
      let budget = 70_000
      const lines: string[] = []
      for (const row of rows) {
        const n = natural(row?.n)
        if (n === null) continue
        const line = row.k === 'b'
          ? `B${n} <${text(row.tag, 12).toLowerCase().replace(/[^a-z0-9]/g, '') || 'div'}>`
          : row.k === 't' && typeof row.text === 'string' && row.text.trim()
          ? `  T${n}: ${JSON.stringify(row.text.slice(0, 3000))}`
          : ''
        if (!line) continue
        budget -= line.length
        if (budget < 0) { lines.push('… (la página sigue; lo de más abajo no se puede retocar en esta petición)'); break }
        lines.push(line)
      }
      if (!lines.some((line) => line.startsWith('  T'))) {
        return res.status(400).json({ ok: false, error: 'Esta página no tiene textos que el asistente pueda retocar' })
      }
      const allowed = directives.instructional.blocks.filter((type) => type !== 'continue')
      const style = directives.instructional.ai
      const prompt = `Eres editor de recursos educativos digitales de ${workspace.name}. Ajustas una pieza YA PRODUCIDA («${resource.title}», ${kindSpec(resource.kind).label}) sin reescribirla: propones retoques puntuales sobre la página que está abierta, y nada más.

ESTILO DEL WORKSPACE:
Tono: ${style.tone}
Nivel de lectura: ${style.readingLevel}
${style.instructions ? `Manual de estilo del cliente:\n${style.instructions}` : ''}

LA PÁGINA TAL COMO ESTÁ. Cada bloque lleva su número (B) y su etiqueta; debajo van sus tramos de texto, cada uno con su número (T):
${lines.join('\n')}

PETICIÓN:
${instruction}

Devuelve SOLO este JSON, sin Markdown alrededor:
{ "summary": "qué cambiaste y dónde, en una o dos frases",
  "changes": [
    { "op": "text", "t": 40, "value": "el texto nuevo, completo, de ese tramo T" },
    { "op": "remove", "b": 12 },
    { "op": "insert", "b": 12, "where": "after", "block": { "type": "", "variant": "", "text": "", "caption": "", "items": [ { "title": "", "description": "" } ] } }
  ] }

REGLAS
- Toca solo lo que la petición pide. Lo demás no aparece en "changes".
- "value" es texto plano: sin HTML ni Markdown. Un párrafo puede tener varios T (por una negrita o un enlace): cambia solo los que haga falta y conserva los espacios que los separan.
- Para quitar un párrafo, un título o una lista enteros usa "remove" con su B; no lo dejes vacío con "text".
- Para añadir contenido usa "insert" junto a un B ("where": "before" o "after") con uno de estos bloques, y ningún otro "type". En sus textos puedes usar **negrita** y *cursiva*:
${blockGuide(allowed)}
- No inventes cifras, fuentes ni citas que no estén en la página.
- Si la petición no se puede cumplir con estos retoques, devuelve "changes": [] y di por qué en "summary".`

      const route = await aiRoute(workspace)
      if (route.via === 'claude') {
        const jobId = await enqueueAiJob({
          kind: 'resource.revise',
          workspaceId: resource.workspaceId,
          resourceId,
          requestedById: check.session.userId,
          prompt,
          options: { json: true, context: { piece: true } },
        })
        return res.status(200).json({ ok: true, queued: true, jobId })
      }
      const answer = await ownJson(route.key, prompt, 12_000)
      const piece = finishPiece(answer.data, allowed)
      if (!piece) return res.status(502).json({ ok: false, error: 'La IA no devolvió retoques utilizables. Reintenta o di el cambio de otra forma.' })
      return res.status(200).json({ ok: true, providerUsed: answer.providerUsed, ...piece })
    }

    // Un ajuste sobre una sola parte del recurso. Los textos los manda el editor,
    // numerados, porque pueden llevar cambios que todavía no se han guardado.
    if (op === 'part') {
      const instruction = text(body.instruction, 2000)
      if (!instruction) return res.status(400).json({ ok: false, error: 'Dime qué quieres cambiar' })
      const rows = (Array.isArray(body.rows) ? body.rows.slice(0, 120) : []).flatMap((row: any) => {
        const n = natural(row?.n)
        return n !== null && typeof row.text === 'string' && row.text.trim() ? [{ n, label: text(row.label, 40), text: row.text.slice(0, 6000) }] : []
      })
      if (!rows.length) return res.status(400).json({ ok: false, error: 'Esta parte no tiene textos que ajustar' })
      if (rows.reduce((sum: number, row: { text: string }) => sum + row.text.length, 0) > 40_000) return res.status(400).json({ ok: false, error: 'Esta parte es demasiado larga para ajustarla de una vez' })
      const prompt = partPrompt({ workspace: workspace.name, title: resource.title, kind: kindSpec(resource.kind).label, course: resource.course || '', directives, rows, around: text(body.around, 4000), instruction })

      const route = await aiRoute(workspace)
      if (route.via === 'claude') {
        const jobId = await enqueueAiJob({
          kind: 'resource.revise', workspaceId: resource.workspaceId, resourceId, requestedById: check.session.userId,
          prompt, options: { json: true, context: { part: true } },
        })
        return res.status(200).json({ ok: true, queued: true, jobId })
      }
      const answer = await ownJson(route.key, prompt, 12_000)
      const part = finishPart(answer.data)
      if (!part) return res.status(502).json({ ok: false, error: NO_PART })
      return res.status(200).json({ ok: true, providerUsed: answer.providerUsed, ...part })
    }

    // Las fuentes de datos abiertas del workspace se le nombran a la IA para
    // que sepa de dónde puede tomar cifras y cómo citarlas.
    const dataSources = await lbDataSources().findMany({
      where: { workspaceId: resource.workspaceId, active: true },
      select: { name: true, provider: true, notes: true },
    })
    const dataGuide = dataSources.length
      ? `\n\nFUENTES DE DATOS AUTORIZADAS EN ESTE WORKSPACE (cítalas por su nombre; no inventes cifras que no estén en los insumos):\n${dataSources
          .map((source: any) => `- ${source.name} (${source.provider})${source.notes ? `: ${source.notes}` : ''}`)
          .join('\n')}`
      : ''
    // La planeación del curso y del programa donde vive el recurso, si existe.
    const planningGuide = planningPrompt(await planningContextFor(resource.workspaceId, resource.folderId).catch(() => []))

    // Una pieza importada se corrige sobre el original, no se reescribe.
    if (familyOf(resource.kind) === 'mirror') {
      return res.status(400).json({ ok: false, error: 'Una pieza importada se edita sobre el original; el asistente no la reescribe.' })
    }
    const spec = kindSpec(resource.kind)
    const shape = produceShape(resource.kind)
    const ai = directives.instructional.ai
    const header = shape
      ? `Eres productor de recursos educativos digitales de ${workspace.name}. Produces un recurso de tipo «${spec.label}» para el curso «${resource.course || '—'}», unidad «${resource.unit || '—'}», titulado «${resource.title}».

ESTILO DEL WORKSPACE:
Tono: ${ai.tone}
Nivel de lectura: ${ai.readingLevel}
Norma de citación: ${ai.citationStyle}
${ai.instructions ? `Manual de estilo del cliente:\n${ai.instructions}` : ''}${dataGuide}${planningGuide}

FORMA DEL RECURSO (devuelve SOLO este JSON, sin Markdown alrededor ni campos fuera de los descritos):
${shape}
Conserva el "id" de cada pieza que ya exista; usa ids nuevos y cortos para las nuevas. En el texto puedes usar **negrita** y *cursiva*; nada de HTML. No inventes cifras, fuentes ni citas.`
      : `Eres diseñador instruccional de ${workspace.name}. Construyes un objeto virtual de aprendizaje (${spec.label}) para el curso «${resource.course || '—'}», unidad «${resource.unit || '—'}», titulado «${resource.title}».

BLOQUES DISPONIBLES (no uses ningún otro "type"):
${blockGuide(directives.instructional.blocks)}

DIRECTIVAS INSTRUCCIONALES DE ESTE WORKSPACE:
${rulesGuide(directives)}${dataGuide}${planningGuide}

${SHAPE}`

    let prompt = ''

    if (op === 'draft') {
      const ids: string[] = Array.isArray(body.sourceIds) ? body.sourceIds.slice(0, 8).map((id: unknown) => String(id)) : []
      const sources = await lbSources().findMany({
        where: ids.length ? { resourceId, id: { in: ids } } : { resourceId },
        orderBy: { createdAt: 'asc' },
        take: 8,
      })
      // Lo que se aprobó para producir es el Guion; si no hay, la Escritura.
      // El guion por pantallas trae, además del texto, sus campos de producción: cabe más.
      const guion = await stageDocText(resourceId, workspace, 'GUION', 110_000).catch(() => '')
      const escritura = guion ? '' : await stageDocText(resourceId, workspace, 'TEXTO').catch(() => '')
      if (!sources.length && !guion && !escritura) {
        return res.status(400).json({ ok: false, error: 'Para producir hace falta el Guion, la Escritura o al menos un insumo' })
      }
      const perSource = sources.length ? Math.max(4000, Math.floor(SOURCE_BUDGET / sources.length)) : 0
      const corpus = sources
        .map((source: any) => `### INSUMO: ${source.name}\n${String(source.text).slice(0, perSource)}`)
        .join('\n\n')

      prompt = `${header}

${guion ? `GUION APROBADO (fuente principal: produce lo que dice, en su orden y con su texto; adáptalo a la forma del recurso sin cambiar su contenido):\n${guion}\n` : ''}
${guion && !shape ? `${/\bP0?1\s*·/.test(guion) ? GUION_TO_BLOCKS : RISE_GUION_TO_BLOCKS}\n` : ''}
${escritura ? `ESCRITURA DEL RECURSO (fuente principal de contenido):\n${escritura}\n` : ''}
${corpus ? `INSUMOS DEL EXPERTO DISCIPLINAR${guion || escritura ? ' (para completar y verificar)' : ' (única fuente de contenido)'}:\n${corpus}\n` : ''}
${text(body.instruction, 2000) ? `INDICACIÓN ADICIONAL:\n${text(body.instruction, 2000)}\n` : ''}
Produce el recurso completo. Prefiere prosa completa antes que listas de frases sueltas.`
    } else if (op === 'revise') {
      // Corregir los hallazgos de las directivas manda la lista entera.
      const instruction = text(body.instruction, 8000)
      if (!instruction) return res.status(400).json({ ok: false, error: 'Dime qué quieres cambiar' })
      prompt = `${header}

CONTENIDO ACTUAL:
${JSON.stringify(content).slice(0, 90_000)}

PETICIÓN:
${instruction}

Devuelve el contenido completo ya modificado, conservando intacto (con sus ids) todo lo que la petición no toca.`
    } else {
      return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })
    }

    // Sin clave propia lo atiende Claude desde su cola; con ella, se responde aquí.
    const route = await aiRoute(workspace)
    if (route.via === 'claude') {
      const jobId = await enqueueAiJob({
        kind: op === 'draft' ? 'resource.draft' : 'resource.revise',
        workspaceId: resource.workspaceId,
        resourceId,
        requestedById: check.session.userId,
        prompt,
        options: { json: true },
      })
      return res.status(200).json({ ok: true, queued: true, jobId })
    }

    const { providerUsed, data } = await ownJson(route.key, prompt, 16_000, 0.4)
    const finished = finishContent(resource.kind, await withApprovedScript(resource, workspace, data, directives), directives, content)
    if (!finished) {
      return res.status(502).json({ ok: false, error: 'La IA no devolvió un recurso utilizable. Reintenta o ajusta la indicación.' })
    }
    return res.status(200).json({ ok: true, providerUsed, ...finished })
  } catch (error: any) {
    if (error instanceof AiOfflineError) return res.status(error.status).json({ ok: false, error: error.message })
    console.error('api/learning/ai error', error)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
