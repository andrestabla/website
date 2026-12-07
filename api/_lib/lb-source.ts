/**
 * Learning Builder · el código de una pieza, editable en línea.
 *
 * Retocar textos, imágenes, reglas y colores cubre casi todo lo que se le
 * cambia a una pieza ya producida. Lo que queda —una pantalla nueva, otra
 * lógica de calificación, un estilo que no es una variable— está en su código,
 * y la única forma honesta de decir «todo se puede editar» es dejar editar
 * ese código: el HTML, el CSS o el JavaScript de cualquier archivo de texto
 * del paquete vigente.
 *
 * Dos cuidados lo hacen llevadero:
 *
 *  · Las imágenes y tipografías incrustadas (`data:…;base64,…`) pesan cientos
 *    de kilobytes cada una y no se editan a mano. Al abrir el archivo se
 *    cambian por una marca corta (`data:lb-incrustado/3`) y al guardar se
 *    devuelven a su sitio; borrar la marca quita la imagen.
 *  · Cada guardado deja copia del archivo anterior, para deshacerlo.
 *
 * Los archivos del reproductor de Rise y sus datos no entran: son de
 * Articulate o están codificados, y aquí no se editan como texto.
 */
import crypto from 'node:crypto'
import { RISE_DATA_PATH } from './lb-rise.js'

const EDITABLE = /\.(x?html?|css|js|mjs|json|xml|svg|txt|vtt|md|csv)$/i

export function isEditableSource(path: string): boolean {
  return EDITABLE.test(path) && path !== RISE_DATA_PATH && !/^(scormdriver|scormcontent\/lib)\//.test(path)
}

/** Lo más que se guarda de una vez, ya con lo incrustado de vuelta. */
export const MAX_SOURCE_BYTES = 12 * 1024 * 1024

const INLINE = /data:[a-zA-Z0-9.+/-]+;base64,[A-Za-z0-9+/=]{2000,}/g
const MARK = /data:lb-incrustado\/(\d+)/g

/** El texto para editar: con lo incrustado fuera, y la lista de lo que se sacó. */
export function collapseInline(text: string): { text: string; inline: string[] } {
  const inline: string[] = []
  const out = text.replace(INLINE, (found) => {
    inline.push(found)
    return `data:lb-incrustado/${inline.length - 1}`
  })
  return { text: out, inline }
}

/** El texto editado con lo incrustado de vuelta; lanza si pide una marca que no existe. */
export function expandInline(text: string, inline: string[]): string {
  return text.replace(MARK, (_found, index) => {
    const value = inline[Number(index)]
    if (value === undefined) throw new Error(`El código nombra un incrustado que no existe (${index}).`)
    return value
  })
}

/** Huella del archivo guardado: detecta que cambió entre abrirlo y guardarlo. */
export function sourceHash(raw: Buffer | string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24)
}

export type SourceEdit = { path: string; key: string; at: string; by: string | null; bytes: number }

/** El historial de guardados que vive en `importMeta.sourceEdits`, del más antiguo al más reciente. */
export function sourceEditsOf(meta: unknown): SourceEdit[] {
  const list = (meta && typeof meta === 'object' ? (meta as Record<string, unknown>).sourceEdits : null) as unknown
  if (!Array.isArray(list)) return []
  return list.filter((row): row is SourceEdit => !!row && typeof row === 'object' && typeof (row as SourceEdit).path === 'string' && typeof (row as SourceEdit).key === 'string')
}
