/**
 * Learning Builder · volver a empaquetar una pieza importada.
 *
 * Lo que sale es el paquete que entró: los mismos archivos, con las mismas
 * rutas, byte a byte. La única diferencia es que cada página HTML lleva
 * añadida en su cabecera la capa que aplica las ediciones, con las ediciones
 * escritas dentro — así el ZIP funciona descomprimido en un disco, subido a un
 * campus o abierto sin conexión, sin depender de esta plataforma para nada.
 *
 * Si el original era un SCORM, su imsmanifest se respeta: reescribirlo sería
 * romper justo lo que el cliente quiere conservar. Solo se añade un manifiesto
 * cuando el paquete no traía ninguno.
 */
import { injectEditsOnly, injectMirrorLayer, isHtmlPath } from './lb-mirror-html.js'
import { inlineContentScripts, needsContentScripts } from './lb-inline-scripts.js'
import { RISE_DATA_PATH, encodeRise, isRiseLessonPath, parseRise, riseWithEdits } from './lb-rise.js'
import { nativeReplacedAssets } from './lb-rise-native.js'
import { createZip, type ZipEntry } from './lb-zip.js'
import { safeFileName, scormIdentifier } from './lb-scorm.js'
import { escapeHtml } from '../../src/learning/lib/render-ova.js'
import type { LbBucket } from './lb-storage.js'
import type { LbPackage } from '../../src/learning/lib/final.js'
import type { LbDirectives } from '../../src/learning/lib/directives.js'

/** Manifiesto mínimo para un paquete que no traía el suyo. */
function wrapperManifest(options: { identifier: string; title: string; entry: string; files: string[] }): string {
  const { identifier, title, entry, files } = options
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${escapeHtml(identifier)}" version="1.2"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd
                      http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>${escapeHtml(title)}</title>
      <item identifier="ITEM-1" identifierref="RES-1" isvisible="true"><title>${escapeHtml(title)}</title></item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES-1" type="webcontent" adlcp:scormtype="sco" href="${escapeHtml(entry)}">
${files.map((file) => `      <file href="${escapeHtml(file)}"/>`).join('\n')}
    </resource>
  </resources>
</manifest>`
}

export async function buildMirrorPackage(options: {
  pkg: LbPackage
  directives: LbDirectives
  bucket: LbBucket
  /** Prefijo de las claves del paquete en el almacenamiento. */
  folder: string
  /** Versión entregada que se exporta; por defecto la 1. */
  version?: number
  files: Array<{ path: string }>
  title: string
  publicId: string
  /** Los PDF recompuestos con los retoques, que ocupan el sitio del original. */
  pdfs?: Map<string, Buffer>
  /** scorm añade manifiesto si falta; html entrega el sitio tal cual. */
  format: 'scorm' | 'html'
}): Promise<{ buffer: Buffer; fileName: string }> {
  const { pkg, directives, bucket, folder, files, title, publicId, format } = options
  // Los archivos de la versión que se exporta: la V1 vive en «pkg», las demás en «vN/pkg».
  const prefix = options.version && options.version > 1 ? `${folder}/v${options.version}/pkg` : `${folder}/pkg`

  const entries: ZipEntry[] = []
  let hasManifest = false

  for (const file of files) {
    const bytes = options.pdfs?.get(file.path) ?? (await bucket.get(`${prefix}/${file.path}`))
    if (file.path.toLowerCase() === 'imsmanifest.xml') hasManifest = true

    // En un Rise el contenido vive en sus datos, no en sus HTML: es ahí donde
    // hay que meter las correcciones para que el paquete descargado las lleve.
    if (file.path === RISE_DATA_PATH) {
      const data = parseRise(bytes.toString('utf8'))
      entries.push({
        path: file.path,
        data: data ? Buffer.from(encodeRise(riseWithEdits(data, pkg.patches, injectEditsOnly)), 'utf8') : bytes,
      })
      continue
    }

    if (!isHtmlPath(file.path)) {
      entries.push({ path: file.path, data: bytes })
      continue
    }

    // Dentro del ZIP los archivos ya están unos junto a otros, así que el
    // <base> es la propia carpeta de la página: «./». Y no hay visor al que
    // desviar los enlaces, porque todas las páginas viajan dentro.
    const depth = file.path.split('/').length - 1
    // Si un retoque toca el contenido que la pieza guarda en un archivo aparte,
    // la página lo lleva dentro ya corregido, igual que se sirve en línea.
    let page = bytes.toString('utf8')
    if (needsContentScripts(pkg.patches[file.path] || [])) {
      const dir = file.path.includes('/') ? `${file.path.slice(0, file.path.lastIndexOf('/'))}/` : ''
      const known = new Set(files.map((row) => row.path))
      page = await inlineContentScripts(page, dir, async (path) => (known.has(path) ? (await bucket.get(`${prefix}/${path}`)).toString('utf8') : null))
    }
    entries.push({
      path: file.path,
      data: injectMirrorLayer(page, {
        baseHref: './',
        packageRoot: depth ? '../'.repeat(depth) : './',
        patches: pkg.patches[file.path] || [],
      }),
    })
  }

  // Las imágenes cambiadas en un Rise nativo no estaban en el paquete: sus
  // datos ya las nombran, así que tienen que viajar dentro con ese nombre.
  const present = new Set(entries.map((entry) => entry.path))
  for (const [page, patches] of Object.entries(pkg.patches)) {
    if (!isRiseLessonPath(page)) continue
    for (const asset of nativeReplacedAssets(patches)) {
      const key = bucket.keyFor(asset.url)
      if (!key || present.has(asset.path)) continue
      try {
        entries.push({ path: asset.path, data: await bucket.get(key) })
        present.add(asset.path)
      } catch { /* si la imagen ya no está, el paquete sale sin ella en vez de no salir */ }
    }
  }

  if (format === 'scorm' && !hasManifest) {
    entries.unshift({
      path: 'imsmanifest.xml',
      data: wrapperManifest({
        identifier: scormIdentifier(directives.exports.scormPrefix, title, publicId),
        title,
        entry: pkg.entry,
        files: files.map((file) => file.path),
      }),
    })
  }

  return {
    buffer: createZip(entries),
    fileName: `${safeFileName(title)}-${format === 'scorm' ? 'SCORM12' : 'HTML'}.zip`,
  }
}
