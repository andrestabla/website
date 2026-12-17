/**
 * Learning Builder · los guiones de fin de línea al imprimir.
 *
 * Una pieza con `hyphens: auto` deja al navegador partir las palabras, y cada
 * equipo lo hace con el diccionario que tenga. El Chromium del servidor no trae
 * ninguno: sin guiones los párrafos crecen y la misma lectura sale con otra
 * paginación. Aquí se marcan los cortes del español con guiones opcionales, que
 * cualquier navegador respeta, y se apaga la separación automática para que el
 * resultado sea el mismo en todas partes.
 */

/** Dónde se puede partir una palabra en español: nunca entre vocales ni dejando una sola letra. */
function cuts(word: string): number[] {
  const low = word.toLowerCase()
  const vowel = (i: number) => /[aeiouáéíóúü]/.test(low[i] || '') || (low[i] === 'y' && !/[aeiouáéíóú]/.test(low[i + 1] || ''))
  const joined = (i: number) => /^(?:[bcfgpt][lr]|dr|ch|ll|rr)$/.test(low.slice(i, i + 2))
  const found: number[] = []
  let i = 0
  while (i < low.length && !vowel(i)) i += 1
  while (i < low.length) {
    while (i < low.length && vowel(i)) i += 1
    const from = i
    while (i < low.length && !vowel(i)) i += 1
    if (i >= low.length) break
    const size = i - from
    const at = size === 1 ? from : joined(i - 2) ? i - 2 : i - 1
    if (at >= 2 && low.length - at >= 2) found.push(at)
  }
  return found
}

/** Programa para la página ya cargada, con sus retoques puestos. */
export function hyphenProgram(): string {
  // Algunos compiladores envuelven las funciones con `__name`, que en la página no existe.
  return `(function(){
    var __name = function(f){ return f; };
    var cuts = ${cuts.toString()};
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), nodes = [], node;
    while ((node = walker.nextNode())) {
      var el = node.parentElement;
      if (!el || /^(SCRIPT|STYLE|TEXTAREA|TITLE)$/i.test(el.tagName) || !/[a-záéíóúüñ]{5}/i.test(node.nodeValue)) continue;
      var lang = el.closest('[lang]');
      if (getComputedStyle(el).hyphens === 'auto' && lang && /^es/i.test(lang.getAttribute('lang'))) nodes.push(node);
    }
    // Las direcciones y las siglas no se parten.
    nodes.forEach(function(n){
      n.nodeValue = n.nodeValue.replace(/[^\\s\\u00ad]+/g, function(piece){
        if (/[@\\/\\d_]|\\.[a-z]/i.test(piece)) return piece;
        return piece.replace(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{5,}/g, function(word){
          if (word === word.toUpperCase()) return word;
          var at = cuts(word);
          return word.split('').map(function(letter, k){ return (at.indexOf(k) >= 0 ? '\\u00ad' : '') + letter; }).join('');
        });
      });
    });
    var style = document.createElement('style');
    style.textContent = '*{hyphens:manual!important;-webkit-hyphens:manual!important}';
    document.head.appendChild(style);
    return nodes.length;
  })()`
}

/** Las letras que rodean un corte: bastan para reconocerlo sin saber en qué renglón cayó. */
const BEFORE = 14, AFTER = 2

/** Los cortes que se usaron en una impresión, según su texto corrido. */
export function hyphenBreaks(flow: string): string[] {
  const found = new Set<string>()
  let seen = ''
  for (const part of flow.normalize('NFC').toLowerCase().split(/([-\u2010\u00ad]\s*\n)/)) {
    if (/^[-\u2010\u00ad]\s*\n$/.test(part)) { found.add(`${seen.slice(-BEFORE)}|`); continue }
    const letters = part.replace(/[^\p{L}]/gu, '')
    for (const key of [...found]) if (key.endsWith('|')) { found.delete(key); found.add(`${key}${letters.slice(0, AFTER)}`) }
    seen = (seen + letters).slice(-BEFORE)
  }
  return [...found]
}

/** Quita de la página los cortes que no se usaron. */
export function trimProgram(breaks: string[]): string {
  return `(function(){
    var used = new Set(${JSON.stringify(breaks).replace(/</g, '\\u003c')}), letter = /\\p{L}/u;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), nodes = [], node, all = '';
    while ((node = walker.nextNode())) {
      if (node.parentElement && /^(SCRIPT|STYLE|TEXTAREA|TITLE)$/i.test(node.parentElement.tagName)) continue;
      nodes.push([node, all.length]);
      all += Array.from(node.nodeValue.normalize('NFC').toLowerCase()).filter(function(c){ return letter.test(c); }).join('');
    }
    nodes.forEach(function(pair){
      var text = pair[0].nodeValue, at = pair[1], out = '';
      if (text.indexOf('\\u00ad') < 0) return;
      text = text.normalize('NFC');
      for (var i = 0; i < text.length; i++) {
        if (text[i] !== '\\u00ad') { out += text[i]; if (letter.test(text[i])) at += 1; continue; }
        if (used.has(all.slice(Math.max(0, at - ${BEFORE}), at) + '|' + all.slice(at, at + ${AFTER}))) out += text[i];
      }
      pair[0].nodeValue = out;
    });
  })()`
}
