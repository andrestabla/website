/**
 * Learning Builder · el documento en línea de la Escritura y el Guion.
 *
 * Se edita con TipTap y se guarda como su JSON (el árbol de ProseMirror). El
 * HTML que se publica no viene del navegador: lo escribe renderDocHtml desde
 * ese JSON, nodo por nodo, con una lista cerrada de lo que admite y todo el
 * texto escapado. Así lo que escribe una persona o propone la IA nunca llega
 * como HTML crudo al enlace de revisión.
 *
 * Lo importa la UI y también el API, así que no puede depender de React.
 */

import { LB_NOTE_SPECS, noteTone } from './doc-notes.js'

export type LbDocMark = { type: string; attrs?: Record<string, unknown> }
export type LbDocNode = {
  type: string
  attrs?: Record<string, unknown>
  content?: LbDocNode[]
  marks?: LbDocMark[]
  text?: string
}

/** Un documento vacío, listo para TipTap. */
export function emptyDoc(): LbDocNode {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

export function isDoc(value: unknown): value is LbDocNode {
  return !!value && typeof value === 'object' && (value as LbDocNode).type === 'doc' && Array.isArray((value as LbDocNode).content)
}

/** Cuánto puede pesar un documento, en caracteres de su JSON. */
export const LB_DOC_MAX_CHARS = 2_000_000

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Solo enlaces e imágenes por http(s) o correo: nada de javascript: ni data:. */
function safeUrl(value: unknown, allowMail = false): string | null {
  if (typeof value !== 'string') return null
  const url = value.trim()
  if (/^https?:\/\//i.test(url)) return url
  if (allowMail && /^mailto:/i.test(url)) return url
  return null
}

function renderMarks(text: string, marks: LbDocMark[] = []): string {
  let out = escapeHtml(text)
  for (const mark of marks) {
    switch (mark.type) {
      case 'bold': out = `<strong>${out}</strong>`; break
      case 'italic': out = `<em>${out}</em>`; break
      case 'underline': out = `<u>${out}</u>`; break
      case 'strike': out = `<s>${out}</s>`; break
      case 'code': out = `<code>${out}</code>`; break
      case 'highlight': out = `<mark>${out}</mark>`; break
      case 'superscript': out = `<sup>${out}</sup>`; break
      case 'subscript': out = `<sub>${out}</sub>`; break
      case 'link': {
        const href = safeUrl(mark.attrs?.href, true)
        if (href) out = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${out}</a>`
        break
      }
      default: break
    }
  }
  return out
}

const ALIGN = new Set(['left', 'center', 'right', 'justify'])

function alignAttr(node: LbDocNode): string {
  const align = node.attrs?.textAlign
  return typeof align === 'string' && ALIGN.has(align) && align !== 'left' ? ` style="text-align:${align}"` : ''
}

function renderChildren(node: LbDocNode, depth: number): string {
  return (node.content || []).map((child) => renderNode(child, depth + 1)).join('')
}

function renderNode(node: LbDocNode, depth = 0): string {
  if (!node || typeof node !== 'object' || depth > 60) return ''
  const inner = () => renderChildren(node, depth)
  switch (node.type) {
    case 'doc': return inner()
    case 'text': return renderMarks(String(node.text ?? ''), node.marks)
    case 'paragraph': return `<p${alignAttr(node)}>${inner() || '<br>'}</p>`
    case 'heading': {
      const level = Math.min(4, Math.max(1, Number(node.attrs?.level) || 2))
      return `<h${level}${alignAttr(node)}>${inner()}</h${level}>`
    }
    case 'bulletList': return `<ul>${inner()}</ul>`
    case 'orderedList': {
      const start = Number(node.attrs?.start)
      return `<ol${Number.isInteger(start) && start > 1 ? ` start="${start}"` : ''}>${inner()}</ol>`
    }
    case 'listItem': return `<li>${inner()}</li>`
    case 'taskList': return `<ul class="lb-tareas">${inner()}</ul>`
    case 'taskItem': return `<li>${node.attrs?.checked ? '☑' : '☐'} ${inner()}</li>`
    case 'blockquote': return `<blockquote>${inner()}</blockquote>`
    case 'nota': return `<aside data-nota="${noteTone(node.attrs?.tono)}">${inner()}</aside>`
    case 'codeBlock': return `<pre><code>${(node.content || []).map((child) => escapeHtml(String(child.text ?? ''))).join('')}</code></pre>`
    case 'horizontalRule': return '<hr>'
    case 'hardBreak': return '<br>'
    case 'image': {
      const src = safeUrl(node.attrs?.src)
      if (!src) return ''
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : ''
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy">`
    }
    case 'table': return `<table class="lb-tabla"><tbody>${inner()}</tbody></table>`
    case 'tableRow': return `<tr>${inner()}</tr>`
    case 'tableHeader':
    case 'tableCell': {
      const tag = node.type === 'tableHeader' ? 'th' : 'td'
      const colspan = Number(node.attrs?.colspan)
      const rowspan = Number(node.attrs?.rowspan)
      const span = `${colspan > 1 ? ` colspan="${Math.min(colspan, 20)}"` : ''}${rowspan > 1 ? ` rowspan="${Math.min(rowspan, 50)}"` : ''}`
      return `<${tag}${span}>${inner()}</${tag}>`
    }
    default:
      // Un nodo que no está en la lista no se pinta, pero su texto no se pierde.
      return inner()
  }
}

/** El fragmento HTML que se publica, con las mismas clases que un Word subido. */
export function renderDocHtml(doc: LbDocNode): string {
  return `<div class="lb-doc lb-docx lb-online">${renderNode(doc)}</div>`
}

/**
 * El documento con su forma —recuadros, tablas, enlaces, imágenes—, para que
 * el asistente lo devuelva entero al revisarlo. Con docText esa forma se pierde.
 */
export function docMarkup(doc: LbDocNode): string {
  return renderNode(doc).replace(/ target="_blank" rel="noopener noreferrer"| loading="lazy"| class="lb-[a-z]+"/g, '')
}

/** Los apartados del documento: sus títulos de nivel 1 y 2. */
export function docUnits(doc: LbDocNode): number {
  let count = 0
  const walk = (node: LbDocNode) => {
    if (node.type === 'heading' && Number(node.attrs?.level) <= 2) count += 1
    for (const child of node.content || []) walk(child)
  }
  walk(doc)
  return count
}

/** El documento como texto, para dárselo a la IA (con títulos marcados). */
export function docText(doc: LbDocNode, max = 120_000): string {
  const lines: string[] = []
  const inline = (node: LbDocNode): string =>
    node.type === 'text' ? String(node.text ?? '') : node.type === 'hardBreak' ? '\n' : (node.content || []).map(inline).join('')
  // Una celda con varios párrafos o una lista conserva sus partes: en el guion
  // por pantallas cada elemento de una lista es un elemento del interactivo.
  const cellText = (node: LbDocNode): string =>
    (node.content || [])
      .map((child) => {
        if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'taskList') {
          return (child.content || []).map((item, i) => `\n  ${child.type === 'orderedList' ? `${i + 1}.` : '•'} ${cellText(item)}`).join('')
        }
        return inline(child).trim()
      })
      .filter(Boolean)
      .join(' / ')
      .trim()
  const walk =(node: LbDocNode, prefix = '') => {
    switch (node.type) {
      case 'heading': lines.push(`${'#'.repeat(Math.min(4, Number(node.attrs?.level) || 2))} ${inline(node)}`); return
      case 'paragraph': { const text = inline(node).trim(); if (text) lines.push(prefix + text); return }
      case 'listItem': (node.content || []).forEach((child) => walk(child, '- ')); return
      // Una nota del guion se lee con su rótulo delante: «[Producción] …».
      case 'nota': {
        const tag = `[${LB_NOTE_SPECS[noteTone(node.attrs?.tono)].label}]`
        for (const child of node.content || []) {
          if (child.type === 'paragraph') walk(child, `${tag} `)
          else { lines.push(tag); walk(child) }
        }
        return
      }
      case 'tableRow': lines.push(`| ${(node.content || []).map((cell) => cellText(cell)).join(' | ')} |`); return
      default: (node.content || []).forEach((child) => walk(child, prefix))
    }
  }
  walk(doc)
  return lines.join('\n').slice(0, max)
}

/** ¿Tiene algo escrito? */
export function docIsEmpty(doc: LbDocNode | null | undefined): boolean {
  return !doc || !docText(doc, 200).trim()
}
