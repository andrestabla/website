/**
 * Learning Builder · las imágenes de un recurso por bloques, dentro de lo que se descarga.
 *
 * Las imágenes que se suben desde el editor viven en el bucket del workspace y
 * la pieza las pide por su dirección pública. En línea está bien; en un SCORM
 * montado en un campus, o en un «HTML autocontenido» abierto sin red, esa
 * dirección puede no responder y la pieza queda con huecos. Aquí se recogen
 * para meterlas en el paquete.
 *
 * Solo se toca lo que es de este bucket (`keyFor`): nunca se va a buscar una
 * dirección ajena que alguien haya pegado en un campo. Y hay un tope de peso:
 * lo que no cabe sigue pidiéndose en línea, que es mejor que no entregar.
 */
import type { LbBucket } from './lb-storage.js'

const IMAGE_URL = /https?:\/\/[^\s"'()<>\\]+?\.(?:png|jpe?g|webp|gif|svg)/gi
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' }
const MAX_FILES = 60

export type LbExportMedia = { url: string; path: string; mime: string; data: Buffer }

/** Las imágenes propias que cita el contenido, hasta `maxBytes` en total. */
export async function gatherMedia(content: unknown, bucket: LbBucket, maxBytes: number): Promise<LbExportMedia[]> {
  const urls = [...new Set(JSON.stringify(content ?? {}).match(IMAGE_URL) || [])].filter((url) => bucket.keyFor(url)).slice(0, MAX_FILES)
  const out: LbExportMedia[] = []
  let total = 0
  for (const [index, url] of urls.entries()) {
    try {
      const data = await bucket.get(bucket.keyFor(url) as string)
      if (total + data.length > maxBytes) continue
      total += data.length
      const name = decodeURIComponent(url.split('/').pop() || `imagen-${index + 1}`).replace(/[^\w.\-]+/g, '-')
      const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] || 'png').toLowerCase()
      out.push({ url, path: `media/${String(index + 1).padStart(2, '0')}-${name}`, mime: MIME[ext] || 'application/octet-stream', data })
    } catch (error) {
      console.error('gatherMedia: no se pudo leer', url.split('/').pop(), error)
    }
  }
  return out
}

/** Cambia cada dirección por lo que la reemplaza. En el HTML las direcciones no llevan caracteres que escapar. */
export function swapMedia(html: string, media: LbExportMedia[], to: (item: LbExportMedia) => string): string {
  let result = html
  for (const item of media) result = result.split(item.url).join(to(item))
  return result
}

export const asDataUri = (item: LbExportMedia) => `data:${item.mime};base64,${item.data.toString('base64')}`
