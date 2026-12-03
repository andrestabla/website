/**
 * Learning Builder · comentarios de revisión.
 *
 * El auditor recorre el recurso —publicado o en borrador— y comenta sobre la
 * pieza concreta que revisa: una lección, un bloque, un texto, una imagen, un
 * interactivo. No puede editar nada; ninguna operación de este endpoint toca
 * el contenido.
 *
 * Quien edita lee los hilos, responde y los da por atendidos. Cada quien puede
 * borrar lo suyo; borrar lo ajeno es cosa del gestor.
 */
import { denied, guard, requireModule } from '../_lib/lb-auth.js'
import { lbComments, loadResource, usersByIds } from '../_lib/lb-store.js'
import { parseAnchor } from '../../src/learning/lib/comments.js'
import { anchorTargetsFor, servesOriginal } from '../../src/learning/lib/content.js'
import { liveVersion } from '../_lib/lb-delivery.js'
import { can } from '../../src/learning/lib/roles.js'
import { LB_DOC_STAGE_LABEL, stageOfAnchor } from '../../src/learning/lib/stages.js'
import { stageDocAt } from '../_lib/lb-stages.js'
import { commentMeta, sanitizeTarget } from '../../src/learning/lib/review.js'
import { notifyAssigned, notifyComment, notifyMentions, originOf } from '../_lib/lb-notify.js'
import { lbMembers } from '../_lib/lb-store.js'

type VercelRequest = any
type VercelResponse = any

const MAX_BODY = 4000

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const op = String(body.op || '')
  const resourceId = text(body.resourceId, 40)
  if (!resourceId) return res.status(400).json({ ok: false, error: 'Falta el recurso' })

  try {
    const gate = await requireModule(req)
    if (!gate.ok) return denied(res, gate)

    const loaded = await loadResource(resourceId)
    if (!loaded) return res.status(404).json({ ok: false, error: 'Recurso no encontrado' })
    const { resource, directives, content } = loaded

    const check = await guard(req, resource.workspaceId, 'comment.view', gate.session)
    if (!check.ok) return denied(res, check)
    const role = check.role
    const me = check.session.userId

    if (op === 'list') {
      const rows = await lbComments().findMany({
        where: { resourceId },
        orderBy: { createdAt: 'asc' },
      })
      const authors = await usersByIds([
        ...rows.map((row: any) => row.authorId),
        ...rows.map((row: any) => row.resolvedById).filter(Boolean),
        ...rows.map((row: any) => commentMeta(row.target).assignee).filter(Boolean),
      ])
      const named = (id: string | null) => (id ? authors.get(id)?.displayName || '(usuario eliminado)' : null)

      return res.status(200).json({
        ok: true,
        role,
        me,
        comments: rows.map((row: any) => ({
          id: row.id,
          anchor: row.anchor,
          /** TEXTO | GUION si el hilo es del documento de una etapa; null si es del recurso. */
          stage: stageOfAnchor(row.anchor),
          anchorLabel: row.anchorLabel,
          parentId: row.parentId,
          authorId: row.authorId,
          authorName: row.authorId ? named(row.authorId) : row.guestName || 'Revisor externo',
          /** Quien comentó desde el enlace de revisión, sin cuenta en el Ecosistema. */
          guest: row.authorId ? null : { name: row.guestName || '', email: row.guestEmail || '', org: row.guestOrg || '' },
          // Solo lo señalado: la llave de autoría del revisor externo no sale del servidor.
          target: sanitizeTarget(row.target),
          /** Cierre de una revisión externa: con qué veredicto terminó quien revisaba. */
          verdict: commentMeta(row.target).verdict,
          /** A quién está asignado el hilo, si a alguien. */
          assignee: commentMeta(row.target).assignee
            ? { id: commentMeta(row.target).assignee, name: named(commentMeta(row.target).assignee) }
            : null,
          /** Versión entregada sobre la que se comentó (V1, V2…). */
          version: row.version ?? null,
          body: row.body,
          status: row.status,
          resolvedAt: row.resolvedAt,
          resolvedByName: named(row.resolvedById),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          /** Lo que este usuario puede hacer con este comentario concreto. */
          canDelete: row.authorId === me || can(role, 'comment.moderate'),
          canEdit: row.authorId === me,
        })),
      })
    }

    if (op === 'create') {
      if (!can(role, 'comment.create')) {
        return res.status(403).json({ ok: false, error: 'Tu rol en este workspace no permite comentar' })
      }
      const content_ = text(body.body, MAX_BODY)
      if (!content_) return res.status(400).json({ ok: false, error: 'El comentario está vacío' })

      const parentId = text(body.parentId, 40)
      // El documento de una etapa es una pieza comentable más, con su propia ancla.
      const stage = stageOfAnchor(body.anchor)
      let anchor = stage ? String(body.anchor) : parseAnchor(body.anchor).key

      if (parentId) {
        // Una respuesta hereda el ancla del hilo: no se comenta en dos sitios.
        const parent = await lbComments().findUnique({ where: { id: parentId } })
        if (!parent || parent.resourceId !== resourceId) {
          return res.status(404).json({ ok: false, error: 'El hilo ya no existe' })
        }
        if (parent.parentId) {
          return res.status(400).json({ ok: false, error: 'Responde al comentario que abre el hilo' })
        }
        anchor = parent.anchor
      }

      // Un comentario dice sobre qué versión del paquete se hizo; una respuesta, la de su hilo.
      const parentRow = parentId ? await lbComments().findUnique({ where: { id: parentId }, select: { version: true } }) : null
      const stageDoc = stage && !parentId ? await stageDocAt(resourceId, stage) : null
      if (stage && !parentId && !stageDoc) {
        return res.status(400).json({ ok: false, error: `Este recurso todavía no tiene ${LB_DOC_STAGE_LABEL[stage].toLowerCase()}` })
      }
      const version = parentId
        ? parentRow?.version ?? null
        : stageDoc ? stageDoc.version
        : servesOriginal(resource.kind, content, loaded.final) ? liveVersion(resource) : null
      const stageOfThread = stageOfAnchor(anchor)
      const created = await lbComments().create({
        data: {
          resourceId,
          version,
          anchor,
          anchorLabel: stageOfThread
            ? LB_DOC_STAGE_LABEL[stageOfThread]
            : anchorTargetsFor(resource.kind, content, directives.instructional.lessonLabel)
                .find((target) => target.anchor === anchor)?.label || 'Pieza eliminada',
          parentId: parentId || null,
          authorId: me,
          body: content_,
        },
      })
      const actor = { userId: me, name: check.session.displayName || check.session.username }
      await notifyComment({ origin: originOf(req), resource, workspace: loaded.workspace, comment: created, actor })
      // Mencionar a alguien («@Nombre») le avisa aunque no escriba esa etapa.
      await notifyMentions({ origin: originOf(req), resource, workspace: loaded.workspace, body: content_, actor })
      return res.status(200).json({ ok: true, comment: created })
    }

    const commentId = text(body.commentId, 40)
    if (!commentId) return res.status(400).json({ ok: false, error: 'Falta el comentario' })
    const comment = await lbComments().findUnique({ where: { id: commentId } })
    if (!comment || comment.resourceId !== resourceId) {
      return res.status(404).json({ ok: false, error: 'Comentario no encontrado' })
    }

    if (op === 'edit') {
      if (comment.authorId !== me) {
        return res.status(403).json({ ok: false, error: 'Solo se puede editar el comentario propio' })
      }
      const next = text(body.body, MAX_BODY)
      if (!next) return res.status(400).json({ ok: false, error: 'El comentario está vacío' })
      const updated = await lbComments().update({ where: { id: commentId }, data: { body: next } })
      return res.status(200).json({ ok: true, comment: updated })
    }

    // Asignar un hilo: queda a nombre de alguien del equipo hasta que se atienda.
    if (op === 'assign') {
      if (!can(role, 'comment.resolve')) {
        return res.status(403).json({ ok: false, error: 'Tu rol no asigna comentarios' })
      }
      if (comment.parentId) return res.status(400).json({ ok: false, error: 'Se asigna el comentario que abre el hilo' })
      const assigneeId = text(body.assigneeId, 60)
      if (assigneeId) {
        const member = await lbMembers().findFirst({ where: { workspaceId: resource.workspaceId, userId: assigneeId } })
        if (!member) return res.status(400).json({ ok: false, error: 'Esa persona no es del equipo de este workspace' })
      }
      // Lo demás que viaja con el objetivo —lo señalado, la llave del revisor— se conserva.
      const previous = comment.target && typeof comment.target === 'object' ? { ...(comment.target as Record<string, unknown>) } : {}
      if (assigneeId) previous.assignee = assigneeId
      else delete previous.assignee
      const updated = await lbComments().update({
        where: { id: commentId },
        // Vacío y no nulo: un objeto sin nada se lee igual que «sin objetivo».
        data: { target: previous as any },
      })
      if (assigneeId) {
        await notifyAssigned({
          origin: originOf(req), resource, workspace: loaded.workspace, assigneeId, body: comment.body,
          actor: { userId: me, name: check.session.displayName || check.session.username },
        })
      }
      return res.status(200).json({ ok: true, comment: updated })
    }

    if (op === 'resolve') {
      // Cierra quien puede atender hilos, y también quien lo abrió.
      if (!can(role, 'comment.resolve') && comment.authorId !== me) {
        return res.status(403).json({ ok: false, error: 'Solo quien abrió el hilo o quien edita puede cerrarlo' })
      }
      if (comment.parentId) {
        return res.status(400).json({ ok: false, error: 'El estado se cambia en el comentario que abre el hilo' })
      }
      const resolved = body.resolved !== false
      const updated = await lbComments().update({
        where: { id: commentId },
        data: {
          status: resolved ? 'RESOLVED' : 'OPEN',
          resolvedAt: resolved ? new Date() : null,
          resolvedById: resolved ? me : null,
        },
      })
      return res.status(200).json({ ok: true, comment: updated })
    }

    if (op === 'delete') {
      if (comment.authorId !== me && !can(role, 'comment.moderate')) {
        return res.status(403).json({ ok: false, error: 'Solo su autor o un gestor pueden borrarlo' })
      }
      // Las respuestas caen con el hilo por la relación en cascada.
      await lbComments().delete({ where: { id: commentId } })
      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })
  } catch (error: any) {
    console.error('api/learning/comments error', error)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
