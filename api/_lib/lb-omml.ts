/**
 * Learning Builder · las fórmulas de Word (OMML) como MathML.
 *
 * Antes se guardaba solo su texto: «x²» quedaba en «x2» y una fracción perdía
 * la raya, que en un guion de matemáticas es decir otra cosa. Los navegadores
 * dibujan MathML sin ninguna librería, así que la lectura sigue siendo HTML y
 * nada más.
 *
 * Una pieza que no se reconozca no se pierde: se recorre por dentro y sale lo
 * que contenga.
 */
type El = any

function kids(node: El, name?: string): El[] {
  const out: El[] = []
  for (let i = 0; i < (node?.childNodes?.length || 0); i += 1) {
    const child = node.childNodes[i]
    if (child.nodeType === 1 && (!name || child.localName === name)) out.push(child)
  }
  return out
}
const kid = (node: El, name: string): El | null => kids(node, name)[0] || null

function val(el: El | null): string | null {
  for (let i = 0; i < (el?.attributes?.length || 0); i += 1) {
    const attribute = el.attributes[i]
    if ((attribute.localName || attribute.name) === 'val') return attribute.value
  }
  return null
}
/** Un interruptor de Word: está si existe, salvo que diga lo contrario. */
const on = (el: El | null): boolean => !!el && !/^(0|off|false)$/i.test(val(el) ?? '1')

const esc = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const row = (inner: string): string => `<mrow>${inner}</mrow>`
const mo = (char: string, extra = ''): string => `<mo${extra}>${esc(char)}</mo>`
const FUNCTIONS = /^(sen|sin|cos|tan|cot|sec|csc|log|ln|lim|max|min|det|exp|mcd|mcm)$/i
const TOKEN = /(\d+(?:[.,]\d+)*)|(\p{L}[\p{L}\p{M}]*)|(\s+)|([\s\S])/gu

function tokens(text: string, upright: boolean, literal: boolean): string {
  if (literal) return text ? `<mtext>${esc(text.replace(/ /g, ' '))}</mtext>` : ''
  let out = ''
  for (const [, number, word, space, sign] of text.matchAll(TOKEN)) {
    if (number) out += `<mn>${number}</mn>`
    else if (space) out += `<mtext>${' '.repeat(space.length)}</mtext>`
    else if (word) {
      const letters = [...word]
      if (letters.length === 1) out += upright ? `<mi mathvariant="normal">${esc(word)}</mi>` : `<mi>${esc(word)}</mi>`
      // Como operador, deja su aire detrás también con subíndice: log₃ 7.
      else if (FUNCTIONS.test(word)) out += mo(word, ' lspace="0" rspace=".17em"')
      // Varias letras seguidas son un producto de variables, salvo que sean una palabra.
      else if (upright || letters.length > 3) out += `<mtext>${esc(word)}</mtext>`
      else out += letters.map((letter) => `<mi>${esc(letter)}</mi>`).join('')
    } else if (sign) {
      // Un paréntesis escrito a mano no crece: el que crece es el de la pieza «d».
      out += /[()[\]{}|]/.test(sign) ? mo(sign, ' stretchy="false"') : mo(sign === '-' ? '−' : sign)
    }
  }
  return out
}

function run(r: El): string {
  const props = kid(r, 'rPr')
  const literal = kids(r, 'rPr').some((pr) => on(kid(pr, 'nor')))
  const upright = val(kid(props, 'sty')) === 'p'
  let out = ''
  for (const child of kids(r)) {
    if (child.localName === 't') out += tokens((child.textContent || '').replace(/\u0131\u0301/g, 'í').normalize('NFC'), upright, literal)
    else if (child.localName === 'tab') out += '<mspace width="2em"></mspace>'
  }
  return out
}

const arg = (node: El, name: string): string => row(children(kid(node, name)))

/** Un sistema de ecuaciones: cada «&» marca dónde se alinean los renglones. */
function equations(node: El): string {
  const rows = kids(node, 'e').map((e) => {
    const cells = children(e).split(/<mo>&amp;<\/mo>/)
    return `<mtr>${cells.map((cell, index) =>
      `<mtd style="text-align:${cells.length > 1 && index % 2 === 0 ? 'right' : 'left'};padding:.15em 0">${row(cell)}</mtd>`).join('')}</mtr>`
  })
  return `<mtable displaystyle="true">${rows.join('')}</mtable>`
}

function piece(node: El): string {
  const pr = kid(node, `${node.localName}Pr`)
  switch (node.localName) {
    case 'r': return run(node)
    case 'f': {
      const type = val(kid(pr, 'type'))
      if (type === 'lin' || type === 'skw') return row(`${arg(node, 'num')}${mo('/')}${arg(node, 'den')}`)
      return `<mfrac${type === 'noBar' ? ' linethickness="0"' : ''}>${arg(node, 'num')}${arg(node, 'den')}</mfrac>`
    }
    case 'sSup': return `<msup>${arg(node, 'e')}${arg(node, 'sup')}</msup>`
    case 'sSub': return `<msub>${arg(node, 'e')}${arg(node, 'sub')}</msub>`
    case 'sSubSup': return `<msubsup>${arg(node, 'e')}${arg(node, 'sub')}${arg(node, 'sup')}</msubsup>`
    case 'sPre': return `<mmultiscripts>${arg(node, 'e')}<mprescripts></mprescripts>${arg(node, 'sub')}${arg(node, 'sup')}</mmultiscripts>`
    case 'rad': {
      const degree = on(kid(pr, 'degHide')) ? '' : children(kid(node, 'deg'))
      return degree ? `<mroot>${arg(node, 'e')}${row(degree)}</mroot>` : `<msqrt>${arg(node, 'e')}</msqrt>`
    }
    case 'd': {
      const begin = val(kid(pr, 'begChr')) ?? '('
      const end = val(kid(pr, 'endChr')) ?? ')'
      const between = val(kid(pr, 'sepChr')) ?? '|'
      const fence = (char: string, form: string) => (char ? mo(char, ` fence="true" stretchy="true" form="${form}"`) : '')
      return row(`${fence(begin, 'prefix')}${kids(node, 'e').map((e) => row(children(e))).join(between ? mo(between) : '')}${fence(end, 'postfix')}`)
    }
    case 'm': {
      // Cada grupo de columnas trae su alineación: así se alinea un desarrollo por el «=».
      const align = kids(kid(pr, 'mcs'), 'mc').flatMap((mc) => {
        const props = kid(mc, 'mcPr')
        const times = Math.min(Math.max(Number(val(kid(props, 'count'))) || 1, 1), 60)
        return Array(times).fill(val(kid(props, 'mcJc')) || 'center') as string[]
      })
      const cell = (e: El, index: number) => {
        const side = /^(left|right)$/.test(align[index] || '') ? ` style="text-align:${align[index]}"` : ''
        return `<mtd${side}>${row(children(e))}</mtd>`
      }
      return `<mtable displaystyle="true">${kids(node, 'mr').map((mr) => `<mtr>${kids(mr, 'e').map(cell).join('')}</mtr>`).join('')}</mtable>`
    }
    case 'eqArr': return equations(node)
    case 'func': return row(`${arg(node, 'fName')}${arg(node, 'e')}`)
    case 'nary': {
      const sign = mo(val(kid(pr, 'chr')) ?? '∫')
      const sub = on(kid(pr, 'subHide')) ? '' : children(kid(node, 'sub'))
      const sup = on(kid(pr, 'supHide')) ? '' : children(kid(node, 'sup'))
      const [both, under, over] = val(kid(pr, 'limLoc')) === 'undOvr' ? ['munderover', 'munder', 'mover'] : ['msubsup', 'msub', 'msup']
      const head = sub && sup ? `<${both}>${sign}${row(sub)}${row(sup)}</${both}>`
        : sub ? `<${under}>${sign}${row(sub)}</${under}>`
        : sup ? `<${over}>${sign}${row(sup)}</${over}>` : sign
      return row(`${head}${arg(node, 'e')}`)
    }
    case 'limLow': return `<munder>${arg(node, 'e')}${arg(node, 'lim')}</munder>`
    case 'limUpp': return `<mover>${arg(node, 'e')}${arg(node, 'lim')}</mover>`
    case 'acc': return `<mover accent="true">${arg(node, 'e')}${mo(val(kid(pr, 'chr')) ?? '̂')}</mover>`
    case 'bar': {
      const top = val(kid(pr, 'pos')) === 'top'
      return `<${top ? 'mover' : 'munder'}>${arg(node, 'e')}${mo('¯', ' stretchy="true"')}</${top ? 'mover' : 'munder'}>`
    }
    case 'groupChr': {
      const top = val(kid(pr, 'pos')) === 'top'
      return `<${top ? 'mover' : 'munder'}>${arg(node, 'e')}${mo(val(kid(pr, 'chr')) ?? '⏟', ' stretchy="true"')}</${top ? 'mover' : 'munder'}>`
    }
    case 'borderBox': return `<mrow style="border:1px solid;padding:.15em .3em">${children(kid(node, 'e'))}</mrow>`
    default: return /Pr$/.test(node.localName) ? '' : children(node)
  }
}

function children(node: El | null): string {
  return node ? kids(node).map(piece).join('') : ''
}

/** Una fórmula (`m:oMath`) como MathML; cadena vacía si no tiene nada dentro. */
export function ommlToMathml(math: El, block = false): string {
  const inner = children(math)
  return inner ? `<math xmlns="http://www.w3.org/1998/Math/MathML"${block ? ' display="block"' : ''}>${row(inner)}</math>` : ''
}
