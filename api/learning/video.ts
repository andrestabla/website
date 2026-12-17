/**
 * Learning Builder · producir el video de un recurso desde el builder.
 *
 *   op=status  → en qué van las producciones de este recurso, qué voces ya
 *                están grabadas y si la Mac está en línea
 *   op=script  → la locución del guion aprobado, ya separada por escenas
 *   op=produce → encola una producción con los planos tal como están ahora; la
 *                definitiva exige que digan lo que dice el guion aprobado
 *   op=cancel  → detiene la que esté en curso
 *   op=file    → junta una subida por trozos (begin y part de import.ts) en un
 *                archivo del recurso: un video propio, una pista de música o
 *                unos subtítulos
 *
 * El montaje lo hace la Mac (scripts/lb-video-produce.ts): una función no
 * tiene ni el tiempo ni las herramientas. El video terminado queda en el
 * trabajo; ponerlo en el recurso y publicarlo lo decide quien edita.
 */
import { denied, guard, requireModule } from '../_lib/lb-auth.js'
import { can, canEditStage } from '../../src/learning/lib/roles.js'
import { sanitizeVideo, voiceCredits, MUSIC_CREDITS } from '../../src/learning/lib/video.js'
import { scriptBlock } from '../../src/learning/lib/video-script.js'
import { familyOf } from '../../src/learning/lib/content.js'
import { AiOfflineError } from '../_lib/lb-ai-route.js'
import { cancelVideoJobs, countRecentJobs, enqueueAiJob, localWorkerOnline, videoBeds, videoJobs } from '../_lib/lb-ai-queue.js'
import { approvedScript } from '../_lib/lb-stages.js'
import { loadResource } from '../_lib/lb-store.js'
import { resourceFolder, uploadPartKey, workspaceBucket } from '../_lib/lb-storage.js'

type VercelRequest = any
type VercelResponse = any

/** Producciones en 24 horas entre todos los workspaces: cada una gasta créditos y unos minutos de la Mac. */
const VIDEO_DAILY = Math.max(1, Number(process.env.LB_VIDEO_DAILY || 20))
const MAX_PARTS = 40

/** Qué es el archivo, por cómo empieza y no por cómo se llama. */
function sniff(data: Buffer): { ext: string; type: string } | null {
  const head = data.subarray(0, 16).toString('latin1')
  if (head.slice(4, 8) === 'ftyp') return /^(M4A|M4B)/.test(head.slice(8)) ? { ext: 'm4a', type: 'audio/mp4' } : { ext: 'mp4', type: 'video/mp4' }
  if (data.readUInt32BE(0) === 0x1a45dfa3) return { ext: 'webm', type: 'video/webm' }
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE') return { ext: 'wav', type: 'audio/wav' }
  if (head.startsWith('ID3') || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)) return { ext: 'mp3', type: 'audio/mpeg' }
  if (/^﻿?WEBVTT/.test(data.subarray(0, 16).toString('utf8'))) return { ext: 'vtt', type: 'text/vtt; charset=utf-8' }
  return null
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const op = String(body.op || '')
  const resourceId = String(body.resourceId || '')

  try {
    const gate = await requireModule(req)
    if (!gate.ok) return denied(res, gate)
    if (!resourceId) return res.status(400).json({ ok: false, error: 'Falta el recurso' })
    const loaded = await loadResource(resourceId)
    if (!loaded) return res.status(404).json({ ok: false, error: 'Recurso no encontrado' })
    const { resource, workspace } = loaded
    const check = await guard(req, resource.workspaceId, 'resource.edit', gate.session)
    if (!check.ok) return denied(res, check)
    if (!canEditStage(check.role, 'producido')) {
      return res.status(403).json({ ok: false, error: 'La pieza producida la cambian el gestor y el diseñador gráfico' })
    }
    if (familyOf(resource.kind) !== 'video') return res.status(400).json({ ok: false, error: 'Este recurso no es un video' })

    if (op === 'status') {
      const [jobs, online, beds] = await Promise.all([videoJobs(resourceId), localWorkerOnline(), videoBeds(resource.workspaceId)])
      const voiced = [...new Set(jobs.flatMap((job) => (job.result?.voices || []).map((row: any) => `${row.voice}|${row.text}`)))]
      return res.status(200).json({
        ok: true, online, beds, voiced,
        jobs: jobs.map(({ result, ...job }) => ({ ...job, progress: result?.progress ?? null, result: job.status === 'DONE' ? { ...result, voices: undefined } : null })),
      })
    }

    if (op === 'script') return res.status(200).json({ ok: true, script: await approvedScript(resourceId, workspace) })

    if (op === 'cancel') {
      return res.status(200).json({ ok: true, stopped: await cancelVideoJobs(resourceId) })
    }

    if (op === 'produce') {
      if (!can(check.role, 'ai.use')) return res.status(403).json({ ok: false, error: 'Tu rol no usa el asistente' })
      const content = sanitizeVideo(body.content)
      if (!content.shots.length) return res.status(400).json({ ok: false, error: 'El guion no tiene planos.' })
      // La prueba de ritmo es libre; lo que se va a publicar dice el guion aprobado.
      if (content.production?.voice !== 'prueba') {
        const block = scriptBlock(content, await approvedScript(resourceId, workspace))
        if (block) return res.status(409).json({ ok: false, error: block })
      }
      if (!(await localWorkerOnline())) throw new AiOfflineError()
      const jobs = await videoJobs(resourceId, 3)
      if (jobs.some((job) => job.status === 'QUEUED' || job.status === 'RUNNING')) {
        return res.status(409).json({ ok: false, error: 'Este video ya se está produciendo.' })
      }
      if ((await countRecentJobs('video.produce')) >= VIDEO_DAILY) {
        return res.status(429).json({ ok: false, error: 'Se alcanzó el tope diario de producciones de video. Mañana se renueva.' })
      }
      // El video montado no viaja: se produce desde el guion.
      const { film: _film, ...script } = content
      const jobId = await enqueueAiJob({
        kind: 'video.produce', workspaceId: resource.workspaceId, resourceId, requestedById: gate.session.userId,
        prompt: '', options: { context: { content: script } },
      })
      const spoken = script.production?.voice === 'prueba' ? 0 : script.shots.reduce((sum, shot) => sum + (shot.clip?.sound ? 0 : voiceCredits(shot.narration || '')), 0)
      console.info(`[lb] ${resource.code}: producción de video ${jobId}, hasta ${spoken + MUSIC_CREDITS} créditos`)
      return res.status(200).json({ ok: true, jobId })
    }

    if (op === 'file') {
      const uploadId = String(body.uploadId || '').replace(/[^a-f0-9-]/gi, '')
      const parts = Number(body.parts || 0)
      if (!uploadId || !Number.isInteger(parts) || parts < 1 || parts > MAX_PARTS) {
        return res.status(400).json({ ok: false, error: 'La subida no está completa' })
      }
      const bucket = await workspaceBucket(workspace)
      const folder = resourceFolder(workspace.code, resource.code)
      const keys = Array.from({ length: parts }, (_, i) => uploadPartKey(folder, uploadId, i))
      const data = Buffer.concat(await Promise.all(keys.map((key) => bucket.get(key))))
      void bucket.remove(keys).catch(() => undefined)
      const kind = data.length > 16 ? sniff(data) : null
      if (!kind) return res.status(400).json({ ok: false, error: 'Ese archivo no se puede usar: sube un video MP4 o WebM, un audio MP3, M4A o WAV, o subtítulos VTT.' })
      const stored = await bucket.put(`${folder}/media/${uploadId.slice(0, 12)}.${kind.ext}`, data, kind.type, 80 * 1024 * 1024)
      return res.status(200).json({
        ok: true, url: stored.url, bytes: stored.bytes, kind: kind.type.split('/')[0],
        ...(kind.ext === 'vtt' ? { captions: data.toString('utf8') } : {}),
      })
    }

    return res.status(400).json({ ok: false, error: `Operación desconocida: ${op}` })
  } catch (error: any) {
    if (error instanceof AiOfflineError) return res.status(error.status).json({ ok: false, error: error.message })
    console.error('api/learning/video error', error)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
