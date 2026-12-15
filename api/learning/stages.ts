/**
 * Learning Builder · las etapas 1 y 2 de un recurso: texto plano y guion.
 *
 *   POST {op: 'list'}      las dos etapas con sus versiones y sus hilos
 *   POST {op: 'ingest'}    recompone el archivo subido por trozos, lo convierte
 *                          y abre una versión nueva (V1, V2…)
 *   POST {op: 'publish'}   abre o cierra el enlace de la etapa; con rotate,
 *                          lo cambia por otro
 *   POST {op: 'delete'}    borra una versión y sus comentarios
 *   GET  ?preview=<id>&stage=GUION[&v=N]            la lectura, dentro del builder
 *   GET  ?download=<id>&stage=GUION[&v=N]           el archivo original
 *
 * Los trozos suben por /api/learning/import (op=begin, op=part), que ya existe
 * para los paquetes: un .pptx de guion pesa lo mismo que un SCORM pequeño y el
 * cuerpo de una función no llega a cinco megas.
 *
 * Lo que aquí se publica es el documento de la etapa, por su propio enlace
 * (/revision/:token). El enlace público del recurso y su revisión externa no
 * pasan por aquí: llevan siempre a la pieza final.
 */
import { denied, guard, requireModule, lbSessionState } from '../_lib/lb-auth.js'
import { shell } from '../_lib/lb-serve-package.js'
import { lbComments, loadResource, newReviewToken } from '../_lib/lb-store.js'
import { resourceFolder, uploadPartKey, workspaceBucket } from '../_lib/lb-storage.js'
import {
  LbStageError, ensureStage, ingestStageDoc, lbStageDocs, lbStages, removeStageFiles, saveOnlineVersion, stageCommentTally,
  stageDocAt, stageDocText, stageDiffPage, stagePage, stageStates, versionForEditing,
} from '../_lib/lb-stages.js'
import { LB_DOC_MAX_CHARS, docIsEmpty, docMarkup, docText, isDoc } from '../../src/learning/lib/doc.js'
import { finishWriting, writingPrompt } from '../_lib/lb-writing.js'
import { planningContextFor } from '../_lib/lb-planning.js'
import { enqueueAiJob, localWorkerOnline, readAiJob } from '../_lib/lb-ai-queue.js'
import { generateJsonWithAI, researchWithAI } from '../_lib/ai.js'
import { lbSources } from '../_lib/lb-store.js'
import { can, canApproveStage, canEditStage } from '../../src/learning/lib/roles.js'
import { notifyReviewRequested, originOf } from '../_lib/lb-notify.js'
import { lbStages as stageRows } from '../_lib/lb-stages.js'
import { usersByIds } from '../_lib/lb-store.js'
import {
  LB_DOC_STAGE_LABEL, LB_STAGE_KEYS, LB_STAGE_ROW, LB_STAGE_SPECS, LB_STAGE_STATUS_LABEL, isDocStage, isStageStatus, stageAnchor, stageKeyOfRow,
  type LbStageKey,
} from '../../src/learning/lib/stages.js'

type VercelRequest = any
type VercelResponse = any

const MAX_PARTS = 40

/**
 * El diseño del OVA con el que se escribe o se guarda el guion: el que acaba
 * de elegir quien escribe (aún puede no haberse guardado) o el del recurso.
 */
function layoutOf(body: any, content: any): 'rise' | 'slides' {
  if (body?.layout === 'slides' || body?.layout === 'rise') return body.layout
  return content?.layout === 'slides' ? 'slides' : 'rise'
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') return await read(req, res)
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      return res.status(405).json({ ok: false, error: 'Method not allowed' })
    }
    return await api(req, res)
  } catch (error: any) {
    console.error('api/learning/stages error', error)
    if (req.method === 'GET') return shell('Error', 'No se pudo abrir el documento.', 500, res)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}

/** La lectura o el original, para quien tiene sesión y pertenece al workspace. */
async function read(req: VercelRequest, res: VercelResponse) {
  const download = String(req.query?.download || '')
  const resourceId = String(req.query?.preview || download)
  const stage = String(req.query?.stage || '').toUpperCase()
  if (!resourceId || !isDocStage(stage)) return shell('Enlace incompleto', 'Falta el recurso o la etapa.', 400, res)

  const { session, allowed } = await lbSessionState(req)
  if (!session || !allowed) {
    return shell('Acceso restringido', 'Inicia sesión en el Ecosistema con acceso a Learning Builder.', 403, res)
  }
  const loaded = await loadResource(resourceId)
  if (!loaded) return shell('No encontrado', 'Este recurso ya no existe.', 404, res)
  const check = await guard(req, loaded.resource.workspaceId, 'resource.view', session)
  if (!check.ok) return shell('Acceso restringido', check.error, check.status, res)

  // El invitado solo ve el documento de una etapa que se haya publicado.
  if (check.role === 'GUEST') {
    const row = await lbStages().findUnique({ where: { resourceId_stage: { resourceId, stage } } })
    if (!row?.published || loaded.resource.status !== 'PUBLISHED') {
      return shell('Todavía en construcción', 'Este documento aún no está publicado.', 403, res)
    }
    // El invitado consulta; no se lleva los archivos de trabajo.
    if (download) return shell('Descarga no disponible', 'Tu rol consulta el documento en línea.', 403, res)
  }

  const asked = Number(req.query?.v) || null
  const doc = await stageDocAt(resourceId, stage, asked)
  if (!doc) return shell('Sin documento', `Este recurso todavía no tiene ${LB_DOC_STAGE_LABEL[stage].toLowerCase()}.`, 404, res)

  if (download) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Location', doc.fileUrl)
    return res.status(302).end()
  }

  const live = await stageDocAt(resourceId, stage)
  // ?diff=1 enseña qué cambió en esta versión respecto a la anterior.
  const html = req.query?.diff
    ? await stageDiffPage({ workspace: loaded.workspace, resourceId, stage, doc, title: loaded.resource.title })
    : await stagePage({
        workspace: loaded.workspace,
        doc,
        stage,
        title: loaded.resource.title,
        live: live?.version === doc.version,
      })
  if (html === null) return shell('Documento incompleto', 'La lectura de este documento ya no está en el almacenamiento.', 404, res)
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  return res.status(200).send(html)
}

async function api(req: VercelRequest, res: VercelResponse) {
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const op = String(body.op || '')
  const resourceId = String(body.resourceId || '')
  if (!resourceId) return res.status(400).json({ ok: false, error: 'Falta el recurso' })

  const gate = await requireModule(req)
  if (!gate.ok) return denied(res, gate)
  const loaded = await loadResource(resourceId)
  if (!loaded) return res.status(404).json({ ok: false, error: 'Recurso no encontrado' })
  const { resource, workspace } = loaded

  // Leer es de todos; escribir en una etapa es de quien la tiene en la matriz
  // de roles (src/learning/lib/roles.ts), y se mira más abajo, por etapa.
  const check = await guard(req, resource.workspaceId, 'resource.view', gate.session)
  if (!check.ok) return denied(res, check)

  /** El estado de las cuatro etapas, con quién lo puso. */
  const progress = async () => {
    const rows = await stageRows().findMany({ where: { resourceId }, select: { stage: true, status: true, statusAt: true, statusById: true } })
    const names = await usersByIds(rows.map((row: any) => row.statusById).filter(Boolean))
    const out: Record<string, { status: string; statusAt: string | null; statusByName: string | null }> = {}
    for (const key of LB_STAGE_KEYS) {
      const row = rows.find((candidate: any) => stageKeyOfRow(candidate.stage) === key)
      out[key] = {
        status: isStageStatus(row?.status) ? row.status : 'EN_CURSO',
        statusAt: row?.statusAt ?? null,
        statusByName: row?.statusById ? names.get(row.statusById)?.displayName ?? null : null,
      }
    }
    return out
  }

  const respond = async () => {
    // El enlace de revisión de la Escritura y el Guion lo comparte quien escribe en ellas.
    const states = await stageStates(resourceId, { withToken: can(check.role, 'resource.share') || canEditStage(check.role, 'texto') || can(check.role, 'comment.create') })
    const tally = await stageCommentTally(resourceId)
    return res.status(200).json({
      ok: true,
      // El invitado no ve lo que aún no se publicó: ni el documento ni que existe.
      stages: states.map((state) => (check.role === 'GUEST' && !state.published ? { ...state, docs: [] } : state)),
      comments: tally,
      progress: await progress(),
    })
  }

  if (op === 'list') return respond()

  // ── El estado de una etapa: en curso, en revisión, aprobada ──
  if (op === 'status') {
    const key = String(body.stage || '').toLowerCase() as LbStageKey
    if (!LB_STAGE_KEYS.includes(key)) return res.status(400).json({ ok: false, error: 'Etapa desconocida' })
    if (!isStageStatus(body.status)) return res.status(400).json({ ok: false, error: 'Estado desconocido' })
    const current = (await progress())[key].status
    // Aprobar, o retirar una aprobación, es del gestor; moverla entre «en curso»
    // y «en revisión», de quien escribe en ella.
    const touchesApproval = body.status === 'APROBADA' || current === 'APROBADA'
    if (touchesApproval ? !canApproveStage(check.role) : !canEditStage(check.role, key)) {
      return res.status(403).json({
        ok: false,
        error: touchesApproval
          ? 'Aprobar una etapa es del gestor del workspace'
          : `Tu rol no escribe en la etapa «${LB_STAGE_SPECS[key].label}»`,
      })
    }
    const row = await ensureStage(resourceId, LB_STAGE_ROW[key] as any)
    await stageRows().update({
      where: { id: row.id },
      data: { status: body.status, statusAt: new Date(), statusById: check.session.userId },
    })
    console.info(`[lb] ${resource.code}: ${LB_STAGE_SPECS[key].label} → ${LB_STAGE_STATUS_LABEL[body.status]}`)
    // Pedir revisión avisa a quien aprueba y a quien audita; volver a pedirla sin haber salido de ese estado, no.
    if (body.status === 'EN_REVISION' && current === 'EN_CURSO') {
      await notifyReviewRequested({
        origin: originOf(req),
        resource,
        workspace,
        stage: key,
        actor: { userId: check.session.userId, name: check.session.displayName || check.session.username },
      })
    }
    return respond()
  }

  const stage = String(body.stage || '').toUpperCase()
  if (!isDocStage(stage)) return res.status(400).json({ ok: false, error: 'Etapa desconocida' })
  const stageKey = stageKeyOfRow(stage) as LbStageKey
  if (!canEditStage(check.role, stageKey)) {
    return res.status(403).json({ ok: false, error: `Tu rol no escribe en la etapa «${LB_DOC_STAGE_LABEL[stage]}»` })
  }

  // ── Escribir en línea ──
  const stageRow = () => lbStages().findUnique({ where: { resourceId_stage: { resourceId, stage } } })
  const validDoc = (value: unknown) => isDoc(value) && JSON.stringify(value).length <= LB_DOC_MAX_CHARS

  if (op === 'draft-get') {
    const row = await stageRow()
    if (row?.draft && isDoc(row.draft)) {
      const names = row.draftById ? await usersByIds([row.draftById]) : new Map()
      return res.status(200).json({ ok: true, doc: row.draft, draftAt: row.draftAt, draftByName: row.draftById ? names.get(row.draftById)?.displayName ?? null : null, from: 'draft' })
    }
    // Sin borrador, se edita desde la versión vigente: su JSON o su lectura.
    const live = await stageDocAt(resourceId, stage)
    if (live) {
      const loadedDoc = await versionForEditing(workspace, live)
      if (loadedDoc) return res.status(200).json({ ok: true, ...loadedDoc, from: `V${live.version}` })
    }
    return res.status(200).json({ ok: true, doc: null, from: 'empty' })
  }

  if (op === 'draft-save') {
    if (!validDoc(body.doc)) return res.status(400).json({ ok: false, error: 'El documento no es válido o es demasiado grande' })
    const row = await ensureStage(resourceId, stage)
    // Si otra persona guardó este borrador después de que quien escribe lo
    // abriera, no se pisa: se le avisa con su nombre.
    const base = typeof body.baseDraftAt === 'string' && body.baseDraftAt ? new Date(body.baseDraftAt).getTime() : 0
    if (row.draft && row.draftAt && row.draftById && row.draftById !== check.session.userId && new Date(row.draftAt).getTime() > base + 1000) {
      const other = (await usersByIds([row.draftById])).get(row.draftById)?.displayName || 'Otra persona'
      return res.status(409).json({
        ok: false,
        conflict: true,
        error: `${other} guardó cambios en este documento mientras escribías. Copia lo que no quieras perder y recarga para ver su versión.`,
      })
    }
    const saved = await lbStages().update({
      where: { id: row.id },
      data: { draft: body.doc, draftAt: new Date(), draftById: check.session.userId },
      select: { draftAt: true },
    })
    return res.status(200).json({ ok: true, draftAt: saved.draftAt })
  }

  if (op === 'save-version') {
    if (resource.status === 'ARCHIVED') return res.status(400).json({ ok: false, error: 'Un recurso archivado no recibe versiones' })
    if (!validDoc(body.doc) || docIsEmpty(body.doc)) return res.status(400).json({ ok: false, error: 'No hay nada escrito que guardar' })
    const bucket = await workspaceBucket(workspace)
    await saveOnlineVersion({
      resource,
      workspace,
      bucket,
      stage,
      doc: body.doc,
      userId: check.session.userId,
      notes: typeof body.notes === 'string' ? body.notes : undefined,
      directives: loaded.directives,
      layout: layoutOf(body, loaded.content),
    })
    // Lo guardado es también el punto de partida de lo que sigue.
    const row = await ensureStage(resourceId, stage)
    await lbStages().update({ where: { id: row.id }, data: { draft: body.doc, draftAt: new Date(), draftById: check.session.userId } })
    return respond()
  }

  // ── El agente de escritura ──
  if (op === 'write' || op === 'write-job') {
    if (!can(check.role, 'ai.use')) return res.status(403).json({ ok: false, error: 'Tu rol no usa el asistente' })
    if (op === 'write-job') {
      const job = await readAiJob(String(body.jobId || '').slice(0, 40))
      if (!job || job.resourceId !== resourceId) return res.status(404).json({ ok: false, error: 'Ese trabajo no existe' })
      if (job.status === 'ERROR') return res.status(200).json({ ok: true, status: 'ERROR', error: job.error })
      if (job.status !== 'DONE') return res.status(200).json({ ok: true, status: job.status })
      return res.status(200).json({ ok: true, status: 'DONE', providerUsed: 'claude-mac', web: !!job.options.web, ...finishWriting(job.result?.data) })
    }

    const mode = body.mode === 'revise' ? 'revise' : 'draft'
    const web = body.web === true
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim().slice(0, 16_000) : ''
    if (mode === 'revise' && !instruction) return res.status(400).json({ ok: false, error: 'Dime qué quieres cambiar' })

    const [planning, sources] = await Promise.all([
      planningContextFor(resource.workspaceId, resource.folderId).catch(() => []),
      lbSources().findMany({ where: { resourceId }, orderBy: { createdAt: 'asc' }, take: 8, select: { name: true, text: true } }),
    ])
    // Al revisar se devuelve el documento entero: va con su forma y sin recortar,
    // o los recuadros, las imágenes y el final se perderían en el camino.
    const current = !isDoc(body.doc) ? '' : mode === 'revise' ? docMarkup(body.doc) : docText(body.doc, 80_000)
    if (mode === 'revise' && current.length > 250_000) {
      return res.status(400).json({ ok: false, error: 'El documento es demasiado largo para que el asistente lo revise entero. Divídelo o haz el cambio a mano.' })
    }
    // El guion parte de la Escritura: su borrador, o su última versión.
    const escritura = stage === 'GUION' ? await stageDocText(resourceId, workspace, 'TEXTO') : ''

    const prompt = writingPrompt({
      stage,
      mode,
      workspaceName: workspace.name,
      directives: loaded.directives,
      resource,
      layout: layoutOf(body, loaded.content),
      planning,
      sources: sources.map((row: any) => ({ name: row.name, text: String(row.text) })),
      current,
      escritura,
      instruction,
      web,
    })

    if (await localWorkerOnline()) {
      const jobId = await enqueueAiJob({
        kind: 'stage.write', workspaceId: resource.workspaceId, resourceId, requestedById: check.session.userId, prompt, options: { json: true, web },
      })
      return res.status(200).json({ ok: true, queued: true, jobId })
    }
    if (web) {
      try {
        const answer = await researchWithAI({ prompt, json: true })
        return res.status(200).json({ ok: true, providerUsed: 'anthropic', web: true, ...finishWriting(answer.data, answer.sources) })
      } catch {
        // Sin Claude configurado no hay búsqueda web: se escribe sin ella y se dice.
      }
    }
    const { providerUsed, data } = await generateJsonWithAI({ prompt, provider: 'claude-first', maxTokens: 16_000 })
    // Sin web, las fuentes tienen que venir de lo que se le dio.
    return res.status(200).json({ ok: true, providerUsed, web: false, ...finishWriting(data, [], prompt) })
  }

  if (op === 'publish') {
    if (resource.status === 'ARCHIVED') {
      return res.status(400).json({ ok: false, error: 'Un recurso archivado no se publica' })
    }
    const published = body.published === true
    if (published && !(await stageDocAt(resourceId, stage))) {
      return res.status(400).json({ ok: false, error: 'Sube el documento antes de publicarlo' })
    }
    const row = await ensureStage(resourceId, stage)
    await lbStages().update({
      where: { id: row.id },
      data: {
        published,
        publishedAt: published ? row.publishedAt || new Date() : row.publishedAt,
        // Rotar el enlace deja sin efecto el anterior y las identificaciones hechas con él.
        ...(body.rotate === true ? { reviewToken: newReviewToken() } : {}),
      },
    })
    return respond()
  }

  if (op === 'delete') {
    const version = Number(body.version)
    const doc = Number.isInteger(version) ? await stageDocAt(resourceId, stage, version) : null
    if (!doc) return res.status(404).json({ ok: false, error: 'Esa versión no existe' })
    // Borrar la versión se lleva sus comentarios. Los de otras personas —el
    // equipo, un revisor externo— no los borra quien escribe: los modera el gestor.
    if (!can(check.role, 'comment.moderate')) {
      const foreign = await lbComments().count({
        where: { resourceId, anchor: stageAnchor(stage), version, NOT: { authorId: check.session.userId } },
      })
      if (foreign > 0) {
        return res.status(400).json({ ok: false, error: `Esta versión tiene ${foreign} comentario(s) de otras personas: sube una versión nueva, o pide al gestor que la borre` })
      }
    }
    const bucket = await workspaceBucket(workspace)
    await removeStageFiles(bucket, [doc])
    await lbStageDocs().delete({ where: { id: doc.id } })
    // Sus comentarios hablaban de un documento que ya no está.
    await lbComments().deleteMany({ where: { resourceId, anchor: stageAnchor(stage), version } })
    // Sin documento no queda nada que publicar.
    if (!(await stageDocAt(resourceId, stage))) {
      await lbStages().updateMany({ where: { resourceId, stage }, data: { published: false } })
    }
    return respond()
  }

  if (op !== 'ingest') return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })

  const uploadId = String(body.uploadId || '').replace(/[^a-f0-9-]/gi, '')
  const parts = Number(body.parts || 0)
  const fileName = String(body.fileName || 'documento.docx').slice(0, 300)
  if (!uploadId || !Number.isInteger(parts) || parts < 1 || parts > MAX_PARTS) {
    return res.status(400).json({ ok: false, error: 'La subida no está completa' })
  }

  const bucket = await workspaceBucket(workspace)
  const folder = resourceFolder(workspace.code, resource.code)
  const chunks: Buffer[] = []
  for (let index = 0; index < parts; index += 1) chunks.push(await bucket.get(uploadPartKey(folder, uploadId, index)))
  void bucket.remove(Array.from({ length: parts }, (_, index) => uploadPartKey(folder, uploadId, index))).catch(() => undefined)

  try {
    await ingestStageDoc({
      resource,
      workspace,
      bucket,
      stage,
      data: Buffer.concat(chunks),
      fileName,
      userId: check.session.userId,
      notes: typeof body.notes === 'string' ? body.notes : undefined,
    })
  } catch (error) {
    if (error instanceof LbStageError) return res.status(400).json({ ok: false, error: error.message })
    throw error
  }
  return respond()
}
