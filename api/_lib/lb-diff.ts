/**
 * Learning Builder · qué cambió entre dos versiones de un documento.
 *
 * Quien revisó la V1 de un guion y recibe la V2 no debería releerlo entero
 * para encontrar lo que se tocó. Aquí se comparan las dos lecturas —el HTML en
 * que se convirtió cada versión— y se devuelve el documento nuevo con lo
 * añadido, lo quitado y lo modificado señalados.
 *
 * Se compara el texto, párrafo a párrafo, y no el formato: que una celda
 * cambie de color no es un cambio que alguien tenga que revisar, y comparar
 * etiquetas llenaría el resultado de ruido. Un párrafo «modificado» es uno
 * quitado y otro añadido en el mismo sitio que se parecen lo bastante; dentro
 * de él se marcan las palabras que cambiaron.
 */

export type DiffLine =
  | { op: 'same'; text: string; heading: boolean }
  | { op: 'add'; text: string; heading: boolean }
  | { op: 'del'; text: string; heading: boolean }
  | { op: 'change'; before: string; after: string; heading: boolean }

export type DocDiff = { lines: DiffLine[]; added: number; removed: number; changed: number }

const HEADING = '\u0001'

function decode(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

/** El texto de una lectura, un párrafo por renglón; los títulos van marcados. */
export function linesOf(html: string): string[] {
  const text = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<h[1-6]\b[^>]*>/gi, `\n${HEADING}`)
    .replace(/<\/(p|h[1-6]|li|tr|section|div|table|ul|ol|blockquote)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' · ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
  return decode(text)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').replace(/(?: ·)+ ?$/, '').trim())
    .filter((line) => line && line !== HEADING)
}

/** Subsecuencia común más larga, como pares de índices. Con tope: dos documentos enormes no agotan la función. */
function lcs<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): Array<[number, number]> {
  const n = a.length
  const m = b.length
  if (!n || !m) return []
  if (n * m > 9_000_000) return []
  const width = m + 1
  const table = new Uint16Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] = same(a[i], b[j])
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }
  const pairs: Array<[number, number]> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (same(a[i], b[j])) { pairs.push([i, j]); i += 1; j += 1 }
    else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i += 1
    else j += 1
  }
  return pairs
}

const words = (value: string) => value.split(/(\s+)/).filter(Boolean)

/** Cuánto se parecen dos párrafos, de 0 a 1, por las palabras que comparten en orden. */
function similarity(a: string, b: string): number {
  const x = words(a).filter((word) => word.trim())
  const y = words(b).filter((word) => word.trim())
  if (!x.length || !y.length) return 0
  if (x.length * y.length > 250_000) return 0
  return (2 * lcs(x, y, (p, q) => p === q).length) / (x.length + y.length)
}

export function diffDocs(beforeHtml: string, afterHtml: string): DocDiff {
  const a = linesOf(beforeHtml)
  const b = linesOf(afterHtml)
  const clean = (line: string) => (line.startsWith(HEADING) ? line.slice(1) : line)
  const isHeading = (line: string) => line.startsWith(HEADING)

  // Lo común al principio y al final no hace falta compararlo.
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1
  const midA = a.slice(head, a.length - tail)
  const midB = b.slice(head, b.length - tail)
  const pairs = lcs(midA, midB, (x, y) => x === y)

  const lines: DiffLine[] = []
  const same = (line: string) => lines.push({ op: 'same', text: clean(line), heading: isHeading(line) })
  for (let k = 0; k < head; k += 1) same(a[k])

  /** Un tramo sin coincidencias: lo quitado y lo añadido se emparejan si se parecen. */
  const gap = (removed: string[], added: string[]) => {
    let r = 0
    let d = 0
    while (r < removed.length || d < added.length) {
      const before = removed[r]
      const after = added[d]
      if (before !== undefined && after !== undefined && similarity(clean(before), clean(after)) >= 0.4) {
        lines.push({ op: 'change', before: clean(before), after: clean(after), heading: isHeading(after) })
        r += 1; d += 1
      } else if (before !== undefined && (after === undefined || removed.length - r >= added.length - d)) {
        lines.push({ op: 'del', text: clean(before), heading: isHeading(before) }); r += 1
      } else {
        lines.push({ op: 'add', text: clean(after), heading: isHeading(after) }); d += 1
      }
    }
  }

  let i = 0
  let j = 0
  for (const [pi, pj] of pairs) {
    gap(midA.slice(i, pi), midB.slice(j, pj))
    same(midA[pi])
    i = pi + 1
    j = pj + 1
  }
  gap(midA.slice(i), midB.slice(j))
  for (let k = a.length - tail; k < a.length; k += 1) same(a[k])

  return {
    lines,
    added: lines.filter((line) => line.op === 'add').length,
    removed: lines.filter((line) => line.op === 'del').length,
    changed: lines.filter((line) => line.op === 'change').length,
  }
}

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Un párrafo modificado, con las palabras quitadas y añadidas marcadas dentro. */
function inlineChange(before: string, after: string): string {
  const x = words(before)
  const y = words(after)
  if (x.length * y.length > 400_000) return `<del>${esc(before)}</del> <ins>${esc(after)}</ins>`
  const pairs = lcs(x, y, (p, q) => p === q)
  let out = ''
  let i = 0
  let j = 0
  const flush = (pi: number, pj: number) => {
    const gone = x.slice(i, pi).join('')
    const came = y.slice(j, pj).join('')
    if (gone.trim()) out += `<del>${esc(gone)}</del>`
    if (came.trim()) out += `<ins>${esc(came)}</ins>`
    else if (!gone.trim()) out += esc(came)
  }
  for (const [pi, pj] of pairs) {
    flush(pi, pj)
    out += esc(x[pi])
    i = pi + 1
    j = pj + 1
  }
  flush(x.length, y.length)
  return out
}

/** La página de cambios: el documento nuevo, con lo que cambió señalado. */
export function diffPage(options: {
  diff: DocDiff
  title: string
  stageLabel: string
  fromVersion: number
  toVersion: number
  notes?: string | null
  /** Se añade al final: la capa de la revisión, cuando se mira desde el enlace externo. */
  extra?: string
}): string {
  const { diff, fromVersion, toVersion } = options
  const total = diff.added + diff.removed + diff.changed
  const tag = (heading: boolean) => (heading ? 'h3' : 'p')
  let body = ''
  let n = 0
  for (const line of diff.lines) {
    if (line.op === 'same') { body += `<${tag(line.heading)} class="s">${esc(line.text)}</${tag(line.heading)}>`; continue }
    n += 1
    if (line.op === 'add') body += `<${tag(line.heading)} class="c a" id="cambio-${n}"><ins>${esc(line.text)}</ins></${tag(line.heading)}>`
    else if (line.op === 'del') body += `<${tag(line.heading)} class="c d" id="cambio-${n}"><del>${esc(line.text)}</del></${tag(line.heading)}>`
    else body += `<${tag(line.heading)} class="c m" id="cambio-${n}">${inlineChange(line.before, line.after)}</${tag(line.heading)}>`
  }
  const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(`Cambios V${fromVersion} → V${toVersion} · ${options.title}`)}</title>
<style>
html{scroll-behavior:smooth}
body{margin:0;padding:0 16px 96px;background:#f1f5f9;color:#0f172a;font:15px/1.6 system-ui,-apple-system,'Segoe UI',sans-serif}
.barra{position:sticky;top:0;z-index:5;margin:0 -16px 18px;padding:10px 16px;background:#fff;border-bottom:1px solid #e2e8f0;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;font-size:13px}
.barra b{font-weight:800}
.chip{padding:2px 9px;border-radius:99px;font-weight:700;font-size:12px}
.chip.a{background:#dcfce7;color:#166534}.chip.d{background:#fee2e2;color:#991b1b}.chip.m{background:#fef3c7;color:#92400e}
.barra button{margin-left:auto;border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:5px 11px;font:600 12.5px system-ui,sans-serif;color:#334155;cursor:pointer}
.barra button:hover{background:#f1f5f9}
.nota{max-width:860px;margin:0 auto 14px;padding:10px 14px;border-radius:10px;background:#eef2ff;color:#312e81;font-size:13.5px}
main{max-width:860px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:36px 44px}
main p,main h3{margin:0 0 .6em;overflow-wrap:anywhere}
main h3{font-size:17px;line-height:1.3;margin-top:1.1em}
.s{color:#64748b}
.c{border-left:3px solid;padding:4px 10px;border-radius:0 6px 6px 0;scroll-margin-top:70px}
.c.a{border-color:#16a34a;background:#f0fdf4}.c.d{border-color:#dc2626;background:#fef2f2}.c.m{border-color:#d97706;background:#fffbeb}
ins{background:#bbf7d0;text-decoration:none;border-radius:2px}
del{background:#fecaca;color:#7f1d1d;border-radius:2px}
.c.a ins,.c.d del{background:transparent}
body.solo .s{display:none}
.vacio{max-width:860px;margin:40px auto;text-align:center;color:#64748b}
@media (max-width:720px){main{padding:22px 18px}}
</style></head>
<body>
<div class="barra">
  <b>${esc(options.stageLabel)} · cambios de la V${fromVersion} a la V${toVersion}</b>
  ${total ? `<span class="chip a">${count(diff.added, 'añadido', 'añadidos')}</span><span class="chip m">${count(diff.changed, 'modificado', 'modificados')}</span><span class="chip d">${count(diff.removed, 'quitado', 'quitados')}</span>
  <button type="button" onclick="document.body.classList.toggle('solo');this.textContent=document.body.classList.contains('solo')?'Ver el documento completo':'Ver solo los cambios'">Ver solo los cambios</button>` : ''}
</div>
${options.notes ? `<div class="nota"><b>Novedades de la V${toVersion}:</b> ${esc(options.notes)}</div>` : ''}
${total ? `<main>${body}</main>` : `<p class="vacio">El texto de la V${toVersion} es igual al de la V${fromVersion}. Si algo cambió, fue el formato o las imágenes.</p>`}
${options.extra || ''}
</body></html>`
}
