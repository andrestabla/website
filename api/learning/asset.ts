/**
 * Learning Builder · los archivos de un paquete, servidos desde el sitio.
 *
 *   /ova/:publicId/a/<ruta dentro del paquete>
 *
 * Podrían servirse directamente desde el almacenamiento, que es público y
 * está en un CDN, y de hecho así se hacía. No funciona: las **tipografías
 * web** las pide el navegador con CORS, y un bucket sin cabecera
 * `Access-Control-Allow-Origin` las bloquea. La pieza entonces se pinta con
 * la letra de repuesto — se parece, pero no es igual, que es justo lo que
 * aquí no vale.
 *
 * Sirviéndolos desde el mismo origen que la página, el problema desaparece de
 * raíz: no hay petición cruzada que autorizar. Los archivos grandes —el video
 * incrustado de un Rise, por ejemplo— no se copian a través de la función:
 * para esos se redirige al almacenamiento, porque un <video> no pide CORS.
 *
 * Quién puede pedirlos es exactamente quien puede ver el recurso: si está
 * publicado y compartido, cualquiera; si no, hace falta sesión y pertenecer
 * al workspace. Un archivo suelto no puede ser una rendija para leer lo que
 * la página de al lado protege.
 */
import { packageGate } from '../_lib/lb-package-gate.js'
import { pdfSources, storedPdfs } from '../_lib/lb-piece-pdf-store.js'
import { injectEditsOnly } from '../_lib/lb-mirror-html.js'
import { RISE_DATA_PATH, encodeRise, parseRise, riseWithEdits } from '../_lib/lb-rise.js'
import { lbFiles } from '../_lib/lb-store.js'
import { readStored, resourceFolder, workspaceBucket } from '../_lib/lb-storage.js'
import { replacedAssetUrl } from '../_lib/lb-rise-native.js'
import { splitVersionPath } from '../_lib/lb-delivery.js'
import { safePath } from '../../src/learning/lib/final.js'

type VercelRequest = any
type VercelResponse = any

/**
 * Por encima de esto se redirige en vez de copiar: mantiene la memoria y el
 * tiempo de la función lejos de sus límites. Las tipografías, las hojas de
 * estilo y los scripts —lo único que necesita el mismo origen— pesan mucho
 * menos que esto.
 */
const PROXY_LIMIT_BYTES = 4 * 1024 * 1024

/**
 * Cuánto vive un archivo abierto en la caché del borde.
 *
 * Cachearlo importa: cada petición que llega a la función despierta su
 * conexión a la base, y se han medido arranques en frío de veintiséis
 * segundos con veinte archivos por página. Con caché, una página entera
 * cuesta un arranque en vez de veinte.
 *
 * Pero la caché es compartida y no se puede purgar al vuelo, así que mide lo
 * que se tarda en revocar: quien cierre el enlace de un recurso seguirá
 * sirviéndose desde el borde durante este rato. Cinco minutos cubre de sobra
 * la ráfaga de una visita y deja la revocación en algo defendible; un día,
 * que es lo que el CDN aplica por su cuenta, no lo era.
 */
const EDGE_SECONDS = 300

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }

  try {
    const publicId = String(req.query?.id || '')
    // Vercel entrega el comodín como arreglo o como cadena, según la ruta.
    const raw = req.query?.path
    // «~v/N/…» pide un archivo de una versión entregada anterior.
    const split = splitVersionPath(safePath(Array.isArray(raw) ? raw.join('/') : String(raw || '')))
    const wanted = safePath(split.path)
    if (!publicId || !wanted) return res.status(400).send('Petición incompleta')

    const gate = await packageGate(req, publicId, split.version)
    if (!gate.ok) return res.status(gate.status).send(gate.error)
    const { resource, pkg, open, version } = gate

    const file = await lbFiles().findUnique({
      where: { resourceId_version_path: { resourceId: resource.id, version, path: wanted } },
    })
    if (!file?.url) {
      // Una imagen cambiada en un Rise nativo no es un archivo del paquete: su
      // nombre dice de dónde sale. Solo se sigue si sale del almacenamiento de
      // este workspace, para que el nombre no sirva de puente a cualquier parte.
      const replaced = replacedAssetUrl(wanted)
      if (replaced) {
        const bucket = await workspaceBucket(gate.workspace).catch(() => null)
        if (bucket?.keyFor(replaced)) {
          res.setHeader('Cache-Control', open ? `public, max-age=60, s-maxage=${EDGE_SECONDS}` : 'private, no-store')
          return res.redirect(302, replaced)
        }
      }
      return res.status(404).send('Ese archivo no está en el paquete')
    }

    // El PDF de una página retocada se entrega con sus retoques. Componerlo es
    // cosa de pdf.ts, que tiene con qué; aquí solo se sirve el que ya está.
    if (/\.pdf$/i.test(wanted) && Object.keys(pkg.patches).length) {
      const files = await lbFiles().findMany({ where: { resourceId: resource.id, version }, select: { path: true } })
      if (pdfSources(pkg, files).some((row) => row.path === wanted)) {
        const bucket = await workspaceBucket(gate.workspace)
        const { pdfs, jobs } = await storedPdfs({ pkg, files, bucket, folder: resourceFolder(gate.workspace.code, resource.code), version, only: wanted })
        res.setHeader('Cache-Control', 'private, no-store')
        if (jobs.length && req.method === 'GET' && !req.query?.original) {
          return res.redirect(302, `/api/learning/pdf?piece=${encodeURIComponent(publicId)}&path=${encodeURIComponent(`~v/${version}/${wanted}`)}`)
        }
        const done = pdfs[0]
        if (done?.state === 'updated') {
          if (done.data.length > PROXY_LIMIT_BYTES) return res.redirect(302, done.url)
          res.setHeader('Content-Type', 'application/pdf')
          res.setHeader('Content-Length', String(done.data.length))
          return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(done.data)
        }
      }
    }

    // Los pesados no pasan por aquí: el navegador los pide al almacenamiento.
    // Los datos de un Rise son la excepción: por grandes que sean, hay que
    // leerlos para meterles las correcciones antes de servirlos.
    if (file.bytes > PROXY_LIMIT_BYTES && wanted !== RISE_DATA_PATH) {
      res.setHeader('Cache-Control', open ? `public, max-age=60, s-maxage=${EDGE_SECONDS}` : 'private, no-store')
      return res.redirect(302, file.url)
    }

    const upstream = await readStored(gate.workspace, file.url)
    if (!upstream.ok) {
      // Ni el borde ni el navegador deben guardar el error: el archivo existe y
      // la siguiente petición puede traerlo.
      res.setHeader('Cache-Control', 'no-store')
      if (upstream.status === 429) res.setHeader('Retry-After', '2')
      return res.status(upstream.status === 429 ? 503 : 502).send(`El almacenamiento respondió ${upstream.status}`)
    }
    let body = Buffer.from(await upstream.arrayBuffer())

    // El contenido de un Rise no está en sus archivos HTML sino aquí, así que
    // aquí es donde tienen que entrar las correcciones. Sin esto, editar una
    // lección se vería en el editor y no en lo publicado, que es peor que no
    // poder editar.
    if (wanted === RISE_DATA_PATH) {
      const data = parseRise(body.toString('utf8'))
      if (data && Object.keys(pkg.patches).length) {
        body = Buffer.from(encodeRise(riseWithEdits(data, pkg.patches, injectEditsOnly)), 'utf8')
      }
    }

    res.setHeader('Content-Type', file.contentType || 'application/octet-stream')
    res.setHeader('Content-Length', String(body.length))
    // Las rutas incluyen el recurso y su paquete no cambia sin reimportarse. Los
    // datos de un Rise sí: llevan los retoques, y al confirmarlos se espera
    // verlos publicados en el momento, no cuando caduque la caché.
    const [near, edge] = wanted === RISE_DATA_PATH ? [0, 10] : [60, EDGE_SECONDS]
    res.setHeader('Cache-Control', open ? `public, max-age=${near}, s-maxage=${edge}` : 'private, no-store')
    if (req.method === 'HEAD') return res.status(200).end()
    return res.status(200).send(body)
  } catch (error: any) {
    console.error('api/learning/asset error', error)
    return res.status(500).send('Error interno')
  }
}
