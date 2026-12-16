/**
 * Learning Builder · subir una imagen a la pieza.
 *
 *   op=image    → guarda la imagen en el almacenamiento del workspace y
 *                 devuelve su URL, lista para colgarla de un retoque.
 *   op=generate → crea la imagen que pide la indicación de un hueco («Falta
 *                 poner la imagen: …») con la paleta del workspace, y la
 *                 guarda igual que una subida. Sin clave propia la dibuja
 *                 Claude en SVG desde su cola (op=job la recoge); con clave
 *                 propia, el modelo de imágenes de esa cuenta.
 *
 * Va al bucket del cliente cuando el workspace tiene el suyo, igual que todo
 * lo demás: una imagen que el editor sube pasa a formar parte del material
 * del cliente y no tiene por qué acabar en la cuenta de la plataforma.
 *
 * No se reutiliza el subidor de imágenes del panel: aquel escribe siempre en
 * el R2 de la plataforma y con una ruta suya. Aquí la ruta cuelga del recurso
 * para que borrarlo se lleve también sus imágenes.
 */
import crypto from 'node:crypto'
import { denied, guard, requireModule } from '../_lib/lb-auth.js'
import { can, canEditStage } from '../../src/learning/lib/roles.js'
import { sanitizeDirectives } from '../../src/learning/lib/directives.js'
import { AiOfflineError, aiRoute } from '../_lib/lb-ai-route.js'
import { enqueueAiJob, readAiJob } from '../_lib/lb-ai-queue.js'
import { cleanSvg, figurePrompt } from '../_lib/lb-figure.js'
import { contentTypeFor } from '../_lib/lb-mirror-html.js'
import { loadResource } from '../_lib/lb-store.js'
import { resourceFolder, workspaceBucket } from '../_lib/lb-storage.js'

type VercelRequest = any
type VercelResponse = any

/** Lo que un editor sube de una vez; por encima, que la optimice antes. */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif'])

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const resourceId = String(body.resourceId || '')

  try {
    const gate = await requireModule(req)
    if (!gate.ok) return denied(res, gate)
    const op = String(body.op || '')
    if (op !== 'image' && op !== 'generate' && op !== 'job') {
      return res.status(400).json({ ok: false, error: `Operación desconocida: ${body.op}` })
    }
    if (!resourceId) return res.status(400).json({ ok: false, error: 'Falta el recurso' })

    const loaded = await loadResource(resourceId)
    if (!loaded) return res.status(404).json({ ok: false, error: 'Recurso no encontrado' })
    const { resource, workspace } = loaded

    // La imagen es de la etapa en la que se pone: la sube quien escribe esa
    // etapa. La de un documento o un guion, el autor o el diseñador
    // instruccional; la de la pieza producida, quien la produce.
    const stage = body.stage === 'texto' || body.stage === 'guion' ? body.stage : 'producido'
    const check = await guard(req, resource.workspaceId, 'resource.view', gate.session)
    if (!check.ok) return denied(res, check)
    if (!canEditStage(check.role, stage)) {
      return res.status(403).json({
        ok: false,
        error: stage === 'producido' ? 'La pieza producida la cambian el gestor y el diseñador gráfico' : 'Tu rol no escribe esta etapa',
      })
    }

    // La figura que Claude ya dibujó: se limpia y se guarda como cualquier imagen.
    if (op === 'job') {
      if (!can(check.role, 'ai.use')) return res.status(403).json({ ok: false, error: 'Tu rol no usa el asistente' })
      const job = await readAiJob(String(body.jobId || '').slice(0, 40))
      if (!job || job.resourceId !== resourceId || !job.options?.context?.image) return res.status(404).json({ ok: false, error: 'Ese trabajo no existe' })
      if (job.status === 'ERROR') return res.status(200).json({ ok: true, status: 'ERROR', error: job.error })
      if (job.status !== 'DONE') return res.status(200).json({ ok: true, status: job.status })
      const svg = cleanSvg(job.result?.text)
      if (!svg) return res.status(200).json({ ok: true, status: 'ERROR', error: 'Claude no devolvió un dibujo utilizable. Vuelve a intentarlo o detalla más la indicación.' })
      // El nombre sale del trabajo: consultarlo dos veces no deja dos copias.
      const key = `${resourceFolder(workspace.code, resource.code)}/media/figura-${job.id.slice(-12)}.svg`
      const stored = await (await workspaceBucket(workspace)).put(key, Buffer.from(svg, 'utf8'), 'image/svg+xml', MAX_IMAGE_BYTES)
      return res.status(200).json({ ok: true, status: 'DONE', url: stored.url, bytes: stored.bytes })
    }

    if (op === 'generate') {
      if (!can(check.role, 'ai.use')) return res.status(403).json({ ok: false, error: 'Tu rol no usa el asistente' })
      // El texto alternativo es para el lector de pantalla: si se queda en la
      // indicación, el modelo lo dibuja como pie dentro de la figura.
      const brief = String(body.brief || '').replace(/Texto alternativo:\s*«[^»]*»\.?/gi, '').replace(/\s+/g, ' ').trim().slice(0, 1400)
      if (brief.length < 8) return res.status(400).json({ ok: false, error: 'Describe primero qué debe mostrar la imagen' })
      const brand = sanitizeDirectives(workspace.directives).graphic
      const route = await aiRoute(workspace)
      if (route.via === 'claude') {
        // Claude no pinta: dibuja la figura en SVG, desde su cola.
        const jobId = await enqueueAiJob({
          kind: 'resource.image', workspaceId: resource.workspaceId, resourceId, requestedById: gate.session.userId,
          prompt: figurePrompt(brief, brand), options: { context: { image: true } },
        })
        return res.status(200).json({ ok: true, queued: true, jobId })
      }
      const credential = route.key
      const prompt = `${brief}

Es una figura para un recurso educativo universitario en español. Estilo: ilustración vectorial plana y limpia, de línea clara, con mucho aire y fondo blanco; sin marcas de agua, sin logotipos, sin marcos ni sombras pesadas. Paleta: color principal ${brand.accent}, oscuro ${brand.accentDark}, acento ${brand.highlight || '#f5b301'}, y grises neutros. Si la descripción pide rótulos o textos, escríbelos en español, pocos, grandes y legibles, exactamente con las palabras que da la descripción y con su ortografía; no añadas ningún otro texto. Formato horizontal.`
      const answer = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${credential.apiKey}`,
          'Content-Type': 'application/json',
          ...(credential.orgId ? { 'OpenAI-Organization': credential.orgId } : {}),
        },
        body: JSON.stringify({ model: process.env.LB_IMAGE_MODEL || 'gpt-image-2', prompt, size: '1536x1024', quality: 'medium', n: 1 }),
        signal: AbortSignal.timeout(110_000),
      })
      const json: any = await answer.json().catch(() => null)
      if (!answer.ok) return res.status(502).json({ ok: false, error: json?.error?.message || `El modelo de imágenes respondió ${answer.status}` })
      const b64 = String(json?.data?.[0]?.b64_json || '')
      if (!b64) return res.status(502).json({ ok: false, error: 'El modelo de imágenes no devolvió la imagen' })
      const key = `${resourceFolder(workspace.code, resource.code)}/media/figura-${crypto.randomUUID().slice(0, 8)}.png`
      const bucket = await workspaceBucket(workspace)
      const stored = await bucket.put(key, Buffer.from(b64, 'base64'), 'image/png', MAX_IMAGE_BYTES)
      return res.status(200).json({ ok: true, url: stored.url, bytes: stored.bytes, storage: bucket.source })
    }

    // Llega como data URL desde el selector de archivos del navegador.
    const dataUrl = String(body.dataUrl || '')
    const match = /^data:([^;,]+);base64,(.+)$/s.exec(dataUrl)
    if (!match) return res.status(400).json({ ok: false, error: 'La imagen no llegó en el formato esperado' })

    const contentType = match[1].toLowerCase()
    if (!ALLOWED.has(contentType)) {
      return res.status(400).json({ ok: false, error: `Tipo de imagen no admitido: ${contentType}` })
    }
    const bytes = Buffer.from(match[2], 'base64')
    if (!bytes.length) return res.status(400).json({ ok: false, error: 'La imagen está vacía' })
    if (bytes.length > MAX_IMAGE_BYTES) {
      return res.status(400).json({
        ok: false,
        error: `La imagen pesa ${(bytes.length / 1024 / 1024).toFixed(1)} MB; el máximo es ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
      })
    }

    const name = String(body.fileName || 'imagen')
      .replace(/\.[a-zA-Z0-9]+$/, '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'imagen'
    const ext = contentType === 'image/svg+xml' ? 'svg' : contentType.split('/')[1]
    // El azar del nombre evita que la caché del navegador devuelva la anterior.
    const key = `${resourceFolder(workspace.code, resource.code)}/media/${stage === 'producido' ? '' : `${stage}/`}${name}-${crypto.randomUUID().slice(0, 8)}.${ext}`

    const bucket = await workspaceBucket(workspace)
    const stored = await bucket.put(key, bytes, contentTypeFor(key) || contentType, MAX_IMAGE_BYTES)

    return res.status(200).json({ ok: true, url: stored.url, bytes: stored.bytes, storage: bucket.source })
  } catch (error: any) {
    if (error instanceof AiOfflineError) return res.status(error.status).json({ ok: false, error: error.message })
    console.error('api/learning/media error', error)
    return res.status(500).json({ ok: false, error: error?.message || 'Error interno' })
  }
}
