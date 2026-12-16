/**
 * Learning Builder · planeación pedagógica de un programa o un curso.
 *
 *   POST /api/learning/planning {op, folderId, …}
 *     get            la planeación, sus archivos base y la de sus carpetas madre
 *     save           guarda los campos (los normaliza; nunca guarda a medias)
 *     upload         sube un archivo base: se convierte a texto para la IA
 *     remove-source  quita un archivo base
 *     propose        el asistente propone la planeación completa; no guarda
 *     suggest        el asistente propone qué recursos y actividades crear; no crea nada
 *
 * La leen todos los del workspace; la escriben quienes tienen
 * 'planning.manage' (gestor, autor, diseñador instruccional). La IA, como en el
 * resto del módulo, solo propone: quien edita decide qué campos aplica.
 */
import { denied, guard, requireModule } from '../_lib/lb-auth.js'
import { AiOfflineError, aiRoute, ownJson } from '../_lib/lb-ai-route.js'
import { enqueueAiJob, readAiJob } from '../_lib/lb-ai-queue.js'
import { lbFolders, lbPlannings, lbPlanningSources, lbWorkspaces, usersByIds } from '../_lib/lb-store.js'
import { ATTACHMENT_MAX_BYTES, extractMarkdown } from '../_lib/quote-attachments.js'
import { can } from '../../src/learning/lib/roles.js'
import { folderPath, folderSpec, type LbFolderNode } from '../../src/learning/lib/folders.js'
import { sanitizeDirectives } from '../../src/learning/lib/directives.js'
import { LB_RESOURCE_KINDS, kindSpec } from '../../src/learning/lib/resources.js'
import {
  LB_PLANNING_FIELDS, LB_PLANNING_FIELD_KEYS, LB_PLANNING_MAX_SOURCES, emptyPlanning, isPlanningEmpty, planningAsText, sameField,
  sanitizePlanning, type LbPlanning,
} from '../../src/learning/lib/planning.js'

type VercelRequest = any
type VercelResponse = any

/** Cuánto texto de los archivos base se le pasa al modelo, entre todos. */
const SOURCE_BUDGET = 50_000

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function decodeBase64(value: string): Buffer {
  const comma = value.indexOf(',')
  const payload = value.startsWith('data:') && comma > -1 ? value.slice(comma + 1) : value
  return Buffer.from(payload, 'base64')
}

const SOURCE_SELECT = { id: true, name: true, format: true, charCount: true, truncated: true, createdAt: true }

const sourceRow = (row: any) => ({
  id: row.id,
  name: row.name,
  format: row.format,
  chars: row.charCount,
  truncated: !!row.truncated,
  createdAt: row.createdAt,
})

/** Lo que propuso la IA, normalizado y comparado con lo que había. */
function finishProposal(data: any, current: LbPlanning) {
  const proposal = sanitizePlanning(data)
  const changed = LB_PLANNING_FIELD_KEYS.filter((key) => !sameField(proposal, current, key))
  return { proposal, changed, notes: text(data?.notes, 600) }
}

/** Las piezas que propuso la IA, saneadas y sin repetir lo que ya hay. */
function finishSuggestions(data: any, have: string[], kinds: readonly string[]) {
  const seen = new Set<string>(have.map((title) => String(title).toLowerCase()))
  return (Array.isArray(data?.suggestions) ? data.suggestions : [])
    .map((row: any) => ({ kind: String(row?.kind || '').toUpperCase(), title: text(row?.title, 110).replace(/\.$/, ''), why: text(row?.why, 260) }))
    .filter((row: any) => kinds.includes(row.kind) && row.title && !seen.has(row.title.toLowerCase()) && !!seen.add(row.title.toLowerCase()))
    .slice(0, 8)
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const op = String(body.op || 'get')
  const folderId = text(body.folderId, 40)
  if (!folderId) return res.status(400).json({ ok: false, error: 'Falta la carpeta' })

  try {
    const gate = await requireModule(req)
    if (!gate.ok) return denied(res, gate)

    const folder = await lbFolders().findUnique({ where: { id: folderId } })
    if (!folder) return res.status(404).json({ ok: false, error: 'Esa carpeta ya no existe' })
    const spec = folderSpec(folder.type)

    // Sugerir qué crear no toca la planeación: la pide quien puede crear recursos.
    const writes = op !== 'get' && op !== 'suggest' && op !== 'job'
    // La planeación es material de trabajo: la lee el equipo, no el invitado.
    const check = await guard(req, folder.workspaceId, writes ? 'planning.manage' : op === 'suggest' ? 'resource.create' : 'comment.view', gate.session)
    if (!check.ok) return denied(res, check)
    if (writes && !spec.planning) {
      return res.status(400).json({ ok: false, error: `Una carpeta de tipo «${spec.label}» no lleva planeación; márcala como programa o curso` })
    }

    const existing = await lbPlannings().findUnique({ where: { folderId } })

    /** La crea vacía la primera vez que se escribe algo. */
    const ensure = async () =>
      existing ?? lbPlannings().create({ data: { folderId, workspaceId: folder.workspaceId, data: emptyPlanning() as any, updatedById: check.session.userId } })

    /** El árbol del workspace, para saber de qué programa es un curso. */
    const ancestorsWithPlanning = async () => {
      const nodes: LbFolderNode[] = await lbFolders().findMany({
        where: { workspaceId: folder.workspaceId },
        select: { id: true, parentId: true, type: true, name: true },
      })
      const path = folderPath(new Map(nodes.map((node) => [node.id, node])), folderId)
      const above = path.slice(0, -1).filter((node) => folderSpec(node.type).planning)
      if (!above.length) return { path, inherited: [] as Array<{ folderId: string; name: string; type: string; data: LbPlanning }> }
      const rows = await lbPlannings().findMany({ where: { folderId: { in: above.map((node) => node.id) } } })
      const byFolder = new Map<string, any>(rows.map((row: any) => [row.folderId, row]))
      const inherited = above
        .filter((node) => byFolder.has(node.id))
        .map((node) => ({ folderId: node.id, name: String(node.name), type: String(node.type), data: sanitizePlanning(byFolder.get(node.id).data) }))
      return { path, inherited }
    }

    const respond = async (row: any) => {
      const sources = row
        ? await lbPlanningSources().findMany({ where: { planningId: row.id }, orderBy: { createdAt: 'asc' }, select: SOURCE_SELECT })
        : []
      const names = row?.updatedById ? await usersByIds([row.updatedById]) : new Map()
      const { inherited } = await ancestorsWithPlanning()
      return res.status(200).json({
        ok: true,
        planning: {
          folderId,
          data: row ? sanitizePlanning(row.data) : emptyPlanning(),
          sources: sources.map(sourceRow),
          updatedAt: row?.updatedAt ?? null,
          updatedByName: row?.updatedById ? names.get(row.updatedById)?.displayName ?? null : null,
        },
        inherited,
      })
    }

    if (op === 'get') return respond(existing)

    if (op === 'save') {
      const row = await ensure()
      const data = sanitizePlanning(body.data)
      const saved = await lbPlannings().update({
        where: { id: row.id },
        data: { data: data as any, updatedById: check.session.userId },
      })
      return respond(saved)
    }

    if (op === 'upload') {
      const fileName = text(body.fileName, 200) || 'archivo base'
      const raw = typeof body.fileBase64 === 'string' ? body.fileBase64 : ''
      if (!raw) return res.status(400).json({ ok: false, error: 'No llegó el archivo' })
      const buffer = decodeBase64(raw)
      if (!buffer.length) return res.status(400).json({ ok: false, error: 'El archivo está vacío' })
      if (buffer.length > ATTACHMENT_MAX_BYTES) return res.status(400).json({ ok: false, error: 'El archivo supera 3,5 MB' })

      const row = await ensure()
      const count = await lbPlanningSources().count({ where: { planningId: row.id } })
      if (count >= LB_PLANNING_MAX_SOURCES) {
        return res.status(400).json({ ok: false, error: `Caben hasta ${LB_PLANNING_MAX_SOURCES} archivos base; quita uno para subir otro` })
      }
      const extracted = await extractMarkdown(buffer, fileName, text(body.mimeType, 120), { uploadedBy: check.session.username })
      if (!extracted.markdown.trim()) return res.status(400).json({ ok: false, error: 'No se pudo extraer texto de este archivo' })
      await lbPlanningSources().create({
        data: {
          planningId: row.id,
          name: fileName.replace(/\.[^.]+$/, '').slice(0, 200),
          format: extracted.sourceFormat,
          text: extracted.markdown,
          charCount: extracted.markdown.length,
          truncated: !!extracted.truncated,
          createdById: check.session.userId,
        },
      })
      return respond(row)
    }

    if (op === 'remove-source') {
      if (!existing) return res.status(404).json({ ok: false, error: 'Esta carpeta todavía no tiene planeación' })
      const id = text(body.sourceId, 40)
      const source = await lbPlanningSources().findUnique({ where: { id } })
      if (!source || source.planningId !== existing.id) return res.status(404).json({ ok: false, error: 'Archivo no encontrado' })
      await lbPlanningSources().delete({ where: { id } })
      return respond(existing)
    }

    if (op === 'suggest') {
      const { path, inherited } = await ancestorsWithPlanning()
      const own = existing ? sanitizePlanning(existing.data) : emptyPlanning()
      const plans = [{ name: String(folder.name), type: String(folder.type), data: own }, ...inherited.slice().reverse()]
        .filter((row) => !isPlanningEmpty(row.data))
      if (!plans.length) return res.status(400).json({ ok: false, error: 'Todavía no hay planeación pedagógica de la que partir' })
      const have = (Array.isArray(body.have) ? body.have : []).map((item: unknown) => text(item, 200)).filter(Boolean).slice(0, 60)
      const where = path.map((node) => `${folderSpec(node.type).label} «${node.name}»`).join(' › ')
      const kinds = LB_RESOURCE_KINDS.filter((kind) => kind !== 'IMPORT' && kind !== 'ROUTE')
      const workspace = await lbWorkspaces().findUnique({ where: { id: folder.workspaceId } })

      const prompt = `Eres diseñador instruccional de ${workspace?.name || 'la institución'}. A partir de la planeación pedagógica, propones qué recursos educativos digitales y qué actividades conviene producir en ${where}.

PLANEACIÓN PEDAGÓGICA:
${plans.map((row) => `### ${folderSpec(row.type).label.toUpperCase()} «${row.name}»\n${planningAsText(row.data)}`).join('\n\n')}

TIPOS QUE SE PUEDEN CREAR (usa exactamente la clave):
${kinds.map((kind) => `- "${kind}": ${kindSpec(kind).label}. ${kindSpec(kind).hint}`).join('\n')}

YA EXISTEN O YA ESTÁN SUGERIDOS (no los repitas ni propongas equivalentes):
${have.length ? have.map((title: string) => `- ${title}`).join('\n') : '- (nada todavía)'}

REGLAS:
- Propón entre 4 y 8 piezas que falten para alcanzar los resultados de aprendizaje con la metodología descrita.
- Cada pieza sirve a un resultado de aprendizaje concreto: dilo en "why", en una frase, citando el resultado con pocas palabras.
- Elige el tipo por lo que la pieza tiene que lograr, no por variedad: un procedimiento se muestra en video, un concepto denso se lee, una comprobación es un cuestionario, un producto que se entrega es una tarea.
- El título es el que llevaría la pieza: concreto, de menos de 90 caracteres, sin la palabra del tipo delante y sin punto final.
- No inventes temas que la planeación no trate.
- Escribe en español de Colombia, formal y claro.

Devuelve SOLO un objeto JSON, sin Markdown alrededor, con esta forma exacta:
{ "suggestions": [ { "kind": "", "title": "", "why": "" } ] }`

      const route = await aiRoute(workspace)
      if (route.via === 'claude') {
        const jobId = await enqueueAiJob({
          kind: 'planning.suggest', workspaceId: folder.workspaceId, folderId, requestedById: check.session.userId, prompt,
          options: { json: true, context: { suggest: true, have, kinds: [...kinds] } },
        })
        return res.status(200).json({ ok: true, queued: true, jobId })
      }
      const { providerUsed, data } = await ownJson(route.key, prompt, 2500, 0.4)
      return res.status(200).json({ ok: true, providerUsed, suggestions: finishSuggestions(data, have, kinds) })
    }

    if (op === 'propose') {
      const current = sanitizePlanning(body.data ?? existing?.data)
      const instruction = text(body.instruction, 2000)
      const sources = existing
        ? await lbPlanningSources().findMany({ where: { planningId: existing.id }, orderBy: { createdAt: 'asc' } })
        : []
      if (!sources.length && !instruction && isPlanningEmpty(current)) {
        return res.status(400).json({ ok: false, error: 'Sube un archivo base o dile al asistente qué quieres para empezar' })
      }

      const workspace = await lbWorkspaces().findUnique({ where: { id: folder.workspaceId } })
      const directives = sanitizeDirectives(workspace?.directives)
      const { path, inherited } = await ancestorsWithPlanning()
      const where = path.map((node) => `${folderSpec(node.type).label} «${node.name}»`).join(' › ')

      const perSource = sources.length ? Math.max(5000, Math.floor(SOURCE_BUDGET / sources.length)) : 0
      const corpus = sources
        .map((source: any) => `### ARCHIVO BASE: ${source.name}\n${String(source.text).slice(0, perSource)}`)
        .join('\n\n')
      const parents = inherited
        .map((row) => `### PLANEACIÓN DEL ${folderSpec(row.type).label.toUpperCase()} «${row.name}»\n${planningAsText(row.data)}`)
        .join('\n\n')
      const fields = LB_PLANNING_FIELDS
        .map((field) => `- "${field.key}" (${field.label}${field.kind === 'list' ? ', lista de textos' : field.kind === 'number' ? ', número o null' : ', texto'}): ${field.hint}`)
        .join('\n')

      const prompt = `Eres asesor pedagógico y diseñador instruccional de ${workspace?.name || 'la institución'}. Escribes la planeación pedagógica del ${spec.label.toLowerCase()} «${folder.name}» (${where}).

CAMPOS DE LA PLANEACIÓN:
${fields}

PLANEACIÓN ACTUAL (respeta lo que ya está bien escrito; mejóralo solo si la indicación lo pide o si está incompleto):
${JSON.stringify(current)}

${parents ? `CONTEXTO DE LAS CARPETAS MADRE (la planeación de este ${spec.label.toLowerCase()} debe ser coherente con ella):\n${parents}\n` : ''}
${corpus ? `ARCHIVOS BASE SUBIDOS POR EL EQUIPO (fuente principal de contenido):\n${corpus}\n` : ''}
${instruction ? `INDICACIÓN DE QUIEN PLANEA:\n${instruction}\n` : 'INDICACIÓN: completa los campos vacíos a partir de los archivos base y del contexto.'}

ESTILO DEL WORKSPACE:
Tono: ${directives.instructional.ai.tone}
Nivel: ${directives.instructional.ai.readingLevel}
Norma de citación: ${directives.instructional.ai.citationStyle}
${directives.instructional.ai.instructions ? `Manual de estilo:\n${directives.instructional.ai.instructions}` : ''}

REGLAS:
- Los resultados de aprendizaje empiezan con un verbo observable en infinitivo o en tercera persona y dicen qué hará quien aprende.
- No inventes referencias bibliográficas, créditos ni duraciones: tómalos solo de los archivos base o de la planeación actual. Si no los hay, deja el campo como está.
- Escribe en español de Colombia, formal y claro.
- "notes" explica en una o dos frases qué hiciste y qué falta por decidir.

Devuelve SOLO un objeto JSON, sin Markdown alrededor, con esta forma exacta:
{ "outcomes": [""], "methodology": "", "duration": "", "credits": null, "area": "", "activities": [""], "tools": [""], "references": [""], "notes": "" }`

      // Sin clave propia lo atiende Claude desde su cola y la interfaz espera el
      // resultado; con ella, se responde aquí.
      const route = await aiRoute(workspace)
      if (route.via === 'claude') {
        const jobId = await enqueueAiJob({
          kind: 'planning.propose',
          workspaceId: folder.workspaceId,
          folderId,
          requestedById: check.session.userId,
          prompt,
          options: { json: true, context: { current } },
        })
        return res.status(200).json({ ok: true, queued: true, jobId })
      }
      const { providerUsed, data } = await ownJson(route.key, prompt, 8000)
      return res.status(200).json({ ok: true, providerUsed, ...finishProposal(data, current) })
    }

    if (op === 'job') {
      const job = await readAiJob(text(body.jobId, 40))
      if (!job || job.folderId !== folderId) return res.status(404).json({ ok: false, error: 'Ese trabajo no existe' })
      if (job.status === 'ERROR') return res.status(200).json({ ok: true, status: 'ERROR', error: job.error })
      if (job.status !== 'DONE') return res.status(200).json({ ok: true, status: job.status })
      const context = (job.options.context || {}) as any
      // Lo recoge quien pudo pedirlo: una sugerencia es de quien crea recursos; una propuesta, de quien planea.
      if (!can(check.role, context.suggest ? 'resource.create' : 'planning.manage')) {
        return res.status(403).json({ ok: false, error: 'Tu rol no puede usar esta propuesta' })
      }
      if (context.suggest) {
        return res.status(200).json({ ok: true, status: 'DONE', providerUsed: 'claude-mac', suggestions: finishSuggestions(job.result?.data, context.have || [], context.kinds || []) })
      }
      const current = sanitizePlanning(context.current)
      return res.status(200).json({ ok: true, status: 'DONE', providerUsed: 'claude-mac', ...finishProposal(job.result?.data, current) })
    }

    return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })
  } catch (error: any) {
    if (error instanceof AiOfflineError) return res.status(error.status).json({ ok: false, error: error.message })
    console.error('api/learning/planning error', error)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
