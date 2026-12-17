/**
 * Learning Builder · los PDF al día que ya se compusieron.
 *
 * Aparte de quien los compone (lb-piece-pdf.ts) para que servir un archivo del
 * paquete no cargue con el navegador que los imprime.
 */
import { createHash } from 'node:crypto'
import { isHtmlPath } from './lb-mirror-html.js'
import { pkgPrefix } from './lb-delivery.js'
import type { LbBucket } from './lb-storage.js'
import type { LbPackage, LbPatch } from '../../src/learning/lib/final.js'

/** Al cambiar la forma de componerlos, los guardados dejan de valer. */
const ENGINE = '3'

export const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '')
const isPdf = (path: string) => /\.pdf$/i.test(path)

/** Qué PDF del paquete pueden ser la impresión de una página retocada. */
export function pdfSources(pkg: LbPackage, files: Array<{ path: string }>): Array<{ path: string; page: string }> {
  const edited = files.map((file) => file.path).filter((path) => isHtmlPath(path) && pkg.patches[path]?.length)
  if (!edited.length) return []
  return files.filter((file) => isPdf(file.path)).flatMap(({ path }) => {
    const page = edited.find((row) => folderOf(row) === folderOf(path))
    return page ? [{ path, page }] : []
  })
}

export type Job = { key: string; mark: string; page: string; path: string; html: string; pdf: Buffer; patches: LbPatch[] }
/** `updated` trae el PDF al día; `original`, que trae otro contenido que la página y va como llegó. */
export type PiecePdf = { path: string } & ({ state: 'updated'; data: Buffer; url: string; repaged: boolean } | { state: 'original' })

/** Dónde se guarda el PDF recompuesto y, al lado, su ficha: de qué salió y cómo quedó. */
export const storedKeys = (prefix: string, path: string) => {
  const key = `${prefix.replace(/pkg$/, 'pdf')}/${path}`
  return { key, note: `${key}.json` }
}
const sumOf = (data: Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 32)

/** Guarda lo compuesto; sin `done`, deja dicho que ese PDF trae otro contenido que su página. `why` son las medidas de las que salió la decisión. */
export async function storePdf(bucket: LbBucket, job: Job, done: { data: Buffer; repaged: boolean } | null, why: Record<string, unknown>): Promise<string> {
  // La dirección lleva la marca para que nadie reciba de su caché el anterior.
  const url = done ? `${(await bucket.put(job.key, done.data, 'application/pdf')).url}?m=${job.mark}` : ''
  const note = { mark: job.mark, sum: done ? sumOf(done.data) : '', repaged: !!done?.repaged, url, why }
  await bucket.put(`${job.key}.json`, Buffer.from(JSON.stringify(note)), 'application/json')
  return url
}

export type PieceAt = { pkg: LbPackage; files: Array<{ path: string }>; bucket: LbBucket; folder: string; version: number; only?: string }

/**
 * Los PDF de una versión que sus retoques dejan atrás: los ya compuestos y los
 * que faltan por componer. Sin retoques confirmados responde vacío.
 */
export async function storedPdfs(at: PieceAt): Promise<{ pdfs: PiecePdf[]; jobs: Job[]; load: (path: string) => Promise<Buffer | null> }> {
  const prefix = pkgPrefix(at.folder, at.version)
  const known = new Set(at.files.map((file) => file.path))
  const loaded = new Map<string, Promise<Buffer>>()
  const load = async (path: string) => {
    if (!known.has(path)) return null
    if (!loaded.has(path)) loaded.set(path, at.bucket.get(`${prefix}/${path}`))
    return loaded.get(path)!
  }
  const pdfs: PiecePdf[] = [], jobs: Job[] = []
  for (const { path, page } of pdfSources(at.pkg, at.files)) {
    if (at.only && path !== at.only) continue
    const [pdf, html] = await Promise.all([load(path), load(page)])
    if (!pdf || !html) continue
    const patches = at.pkg.patches[page]
    const mark = createHash('sha256').update(ENGINE).update(html).update(pdf).update(JSON.stringify(patches)).digest('hex').slice(0, 32)
    const { key, note: noteKey } = storedKeys(prefix, path)
    const note = await at.bucket.read(noteKey).then((response) => (response.ok ? response.json() : null)).catch(() => null) as { mark?: string; sum?: string; repaged?: boolean; url?: string } | null
    const fresh = note?.mark === mark
    if (fresh && !note?.url) { pdfs.push({ path, state: 'original' }); continue }
    const data = fresh ? await at.bucket.get(key).catch(() => null) : null
    // La suma descarta el caso de dos composiciones a la vez que se pisan el archivo.
    if (note?.url && data && sumOf(data) === note.sum) pdfs.push({ path, state: 'updated', data, url: note.url, repaged: !!note.repaged })
    else jobs.push({ key, mark, page, path, html: html.toString('utf8'), pdf, patches })
  }
  return { pdfs, jobs, load }
}
