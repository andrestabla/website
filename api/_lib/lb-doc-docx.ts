/**
 * Learning Builder · el documento en línea como Word.
 *
 * Una versión escrita en el navegador se descarga en .docx, como las que se
 * suben: títulos, párrafos con negrita, cursiva y subrayado, listas, citas,
 * enlaces y tablas. Lo que Word no tiene igual (resaltado, código) se escribe
 * con su equivalente más cercano.
 */
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx'
import type { LbDocNode } from '../../src/learning/lib/doc.js'
import { LB_NOTE_SPECS, noteTone } from '../../src/learning/lib/doc-notes.js'

type Inline = TextRun | ExternalHyperlink

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4]
const ALIGN: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED,
}

function inlines(node: LbDocNode): Inline[] {
  const out: Inline[] = []
  for (const child of node.content || []) {
    if (child.type === 'hardBreak') { out.push(new TextRun({ text: '', break: 1 })); continue }
    if (child.type !== 'text') { out.push(...inlines(child)); continue }
    const marks = new Set((child.marks || []).map((mark) => mark.type))
    const run = new TextRun({
      text: String(child.text ?? ''),
      bold: marks.has('bold'),
      italics: marks.has('italic'),
      underline: marks.has('underline') ? {} : undefined,
      strike: marks.has('strike'),
      highlight: marks.has('highlight') ? 'yellow' : undefined,
      font: marks.has('code') ? 'Consolas' : undefined,
      style: marks.has('link') ? 'Hyperlink' : undefined,
    })
    const href = child.marks?.find((mark) => mark.type === 'link')?.attrs?.href
    out.push(typeof href === 'string' && /^https?:\/\//i.test(href) ? new ExternalHyperlink({ link: href, children: [run] }) : run)
  }
  return out
}

function blocks(node: LbDocNode, list?: { ordered: boolean; level: number }): Array<Paragraph | Table> {
  const out: Array<Paragraph | Table> = []
  for (const child of node.content || []) {
    const align = ALIGN[String(child.attrs?.textAlign || '')]
    switch (child.type) {
      case 'heading':
        out.push(new Paragraph({ heading: HEADINGS[Math.min(4, Math.max(1, Number(child.attrs?.level) || 2)) - 1], alignment: align, children: inlines(child) }))
        break
      case 'paragraph':
        out.push(new Paragraph({
          alignment: align,
          children: inlines(child),
          ...(list ? (list.ordered ? { numbering: { reference: 'lb-numeros', level: list.level } } : { bullet: { level: list.level } }) : {}),
        }))
        break
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        for (const item of child.content || []) {
          out.push(...blocks(item, { ordered: child.type === 'orderedList', level: Math.min(5, (list?.level ?? -1) + 1) }))
        }
        break
      case 'blockquote':
        for (const inner of blocks(child)) out.push(inner instanceof Paragraph ? inner : inner)
        break
      case 'nota': {
        // Un recuadro de color: una celda sombreada con su filete y su rótulo.
        const spec = LB_NOTE_SPECS[noteTone(child.attrs?.tono)]
        const color = spec.color.slice(1).toUpperCase()
        const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
        const inner = blocks(child)
        out.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [new TableRow({
            children: [new TableCell({
              shading: { fill: spec.bg.slice(1).toUpperCase() },
              margins: { top: 100, bottom: 100, left: 180, right: 160 },
              borders: { top: none, bottom: none, right: none, left: { style: BorderStyle.SINGLE, size: 24, color } },
              children: [
                new Paragraph({ children: [new TextRun({ text: spec.label.toUpperCase(), bold: true, color, size: 16 })] }),
                ...(inner.length ? inner : [new Paragraph('')]),
              ],
            })],
          })],
        }))
        out.push(new Paragraph(''))
        break
      }
      case 'codeBlock':
        out.push(new Paragraph({ children: [new TextRun({ text: (child.content || []).map((row) => row.text ?? '').join(''), font: 'Consolas' })] }))
        break
      case 'horizontalRule':
        out.push(new Paragraph({ border: { bottom: { style: 'single', size: 6, color: 'CBD5E1', space: 4 } }, children: [] }))
        break
      case 'table': {
        const rows = (child.content || []).map((row) => new TableRow({
          children: (row.content || []).map((cell) => new TableCell({
            columnSpan: Number(cell.attrs?.colspan) > 1 ? Number(cell.attrs?.colspan) : undefined,
            shading: cell.type === 'tableHeader' ? { fill: 'F1F5F9' } : undefined,
            children: (() => {
              const inner = blocks(cell)
              return inner.length ? inner : [new Paragraph('')]
            })(),
          })),
        }))
        if (rows.length) out.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }))
        break
      }
      default:
        out.push(...blocks(child, list))
    }
  }
  return out
}

export async function docToDocx(doc: LbDocNode, title: string): Promise<Buffer> {
  const document = new Document({
    title,
    creator: 'Learning Builder · Algoritmo T',
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    numbering: {
      config: [{
        reference: 'lb-numeros',
        levels: [0, 1, 2, 3, 4, 5].map((level) => ({ level, format: 'decimal' as const, text: `%${level + 1}.`, alignment: AlignmentType.START })),
      }],
    },
    sections: [{ children: blocks(doc) }],
  })
  return Packer.toBuffer(document)
}
