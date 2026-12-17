/**
 * Learning Builder — el editor en línea es el recurso ya producido.
 *
 * Lo que se ve aquí no es una lista de cajas ni un formulario: es la página
 * que recibe el estudiante, pintada por el mismo motor que la publica, con una
 * capa encima para trabajarla. Se escribe sobre los títulos y los párrafos, y
 * al tocar un componente aparece su barra: editar, subir, bajar, duplicar,
 * eliminar y añadir debajo.
 *
 * Cada cambio vuelve a pintar el recurso. Para que no parpadee hay dos marcos:
 * el nuevo se carga escondido, vuelve a la pantalla y a la altura en las que
 * se estaba, y solo entonces se cambia por el anterior. Mientras se escribe
 * dentro del recurso no se repinta: el texto ya está en pantalla.
 */
import { forwardRef, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { LbContent, LbIssue } from '../lib/blocks'
import type { LbDirectives } from '../lib/directives'
import { AssistContext } from './LiveAssist'
import type { ImageMessage } from './LiveImages'
import { renderLecturaHtml } from '../lib/render-lectura'
import { renderOvaHtml, type LbRenderMeta } from '../lib/render-ova'

export type LiveMessage =
  | { type: 'select'; anchor: string | null }
  | { type: 'edit'; anchor: string }
  | { type: 'move'; anchor: string; delta: number }
  | { type: 'duplicate'; anchor: string }
  | { type: 'remove'; anchor: string }
  | { type: 'add'; anchor: string; /** Añadir encima del componente, no debajo. */ before?: boolean }
  | { type: 'text'; anchor: string; field: string; value: string }
  /** Un texto marcado por su ruta dentro del contenido (los tipos que no son de bloques). */
  | { type: 'field'; path: string; value: string }
  /** Una parte que se llevó arrastrando junto a otra. */
  | { type: 'place'; anchor: string; target: string; before: boolean }
  | ImageMessage
  | { type: 'copy' | 'paste' | 'convert' | 'assist'; anchor: string }
  | { type: 'find' }
  /** Algo de dentro de una unidad (un punto activo, una actividad), por su ruta: se añade a su lista, se quita o se mueve. */
  | { type: 'item'; op: 'add' | 'remove' | 'move'; path: string; x?: number; y?: number; /** En un recurso de bloques: el componente al que pertenece, y el texto que se estaba escribiendo al pedirlo. */ anchor?: string; value?: string }

export type LiveHandle = { go: (anchor: string, afterChange?: boolean, item?: string) => void }

/** El hueco de una imagen que todavía no se ha puesto: en el recurso publicado no sale; aquí sí, para poder ponerla. */
function placeholder(brief: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="520" viewBox="0 0 1200 520"><rect width="1200" height="520" fill="#fff7ed"/><rect x="14" y="14" width="1172" height="492" rx="18" fill="none" stroke="#f59e0b" stroke-width="3" stroke-dasharray="14 12"/><g fill="none" stroke="#d97706" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" transform="translate(540 150)"><rect x="0" y="0" width="120" height="96" rx="12"/><circle cx="36" cy="34" r="10"/><path d="M8 84l34-34 22 22 18-18 30 30"/></g><text x="600" y="320" text-anchor="middle" font-family="system-ui,sans-serif" font-size="34" font-weight="700" fill="#b45309">Imagen por poner</text><text x="600" y="366" text-anchor="middle" font-family="system-ui,sans-serif" font-size="22" fill="#92400e">Tócala para subirla o describirla</text></svg>`
  void brief
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/**
 * Un texto opcional que está vacío no sale en el recurso publicado. En el
 * editor sí tiene que salir, para poder escribirlo: se pinta con este blanco
 * invisible, y la capa de edición lo cambia por una indicación en gris.
 */
export const BLANK = '\u200B'

/** El contenido tal como lo pinta el editor: con los huecos de imagen y los pies vacíos a la vista. */
function withPlaceholders(content: LbContent): LbContent {
  return {
    ...content,
    cover: { ...content.cover, closing: content.cover?.closing || BLANK },
    lessons: content.lessons.map((lesson) => ({
      ...lesson,
      blocks: lesson.blocks.map((block) =>
        (block.type === 'image' || block.type === 'hotspots') && !block.media?.url
          ? { ...block, media: { url: placeholder(block.brief || ''), alt: block.brief || 'Imagen por poner' }, caption: block.caption || (block.brief ? `Imagen por poner: ${block.brief}` : 'Imagen por poner') }
          : (block.type === 'image' || block.type === 'video' || block.type === 'quote') && !block.caption
            ? { ...block, caption: BLANK }
            : block
      ),
    })),
  }
}

const LIVE_CSS = String.raw`
html{scroll-behavior:auto !important}
[data-lb-anchor^="block:"]{position:relative}
[data-lb-unit]:hover{outline:2px dashed color-mix(in srgb,var(--lb-accent) 45%,transparent);outline-offset:4px}
[data-lb-anchor^="block:"]:hover{outline:2px dashed color-mix(in srgb,var(--lb-accent) 55%,transparent);outline-offset:4px;cursor:pointer}
.lbe-sel,.lbe-sel:hover{outline:2px solid var(--lb-accent) !important;outline-offset:4px}
[data-lbe-field]{cursor:text;border-radius:4px;transition:box-shadow .15s}
[data-lbe-field]:hover{box-shadow:0 0 0 2px color-mix(in srgb,var(--lb-accent) 30%,transparent)}
[data-lbe-ph]:empty::before{content:attr(data-lbe-ph);opacity:.45;font-style:italic;font-weight:400}
[data-lbe-ph]:empty{display:inline-block;min-width:8em}
div[data-lbe-ph]:empty,p[data-lbe-ph]:empty,figcaption[data-lbe-ph]:empty{display:block}
[data-lbe-field]:focus{outline:none;box-shadow:0 0 0 2px var(--lb-accent)}
.lbe-bad{outline:2px solid #e11d48 !important;outline-offset:4px}
.lbe-bad::before{content:attr(data-lbe-issue);position:absolute;z-index:3;left:8px;top:8px;max-width:calc(100% - 16px);background:#e11d48;color:#fff;font:700 12px/1.35 system-ui,sans-serif;padding:5px 9px;border-radius:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lbe-bar{position:fixed;z-index:2147483000;display:none;flex-wrap:wrap;max-width:calc(100vw - 16px);box-sizing:border-box;gap:2px;padding:4px;background:#0f172a;border-radius:10px;box-shadow:0 8px 24px -8px rgba(15,23,42,.5);font:600 12px/1 system-ui,sans-serif}
.lbe-bar.is-on{display:flex}
.lbe-bar button{border:0;background:none;color:#e2e8f0;padding:7px 9px;border-radius:7px;cursor:pointer;font:inherit;white-space:nowrap}
.lbe-bar button:hover{background:#334155;color:#fff}
.lbe-bar button.lbe-main{background:var(--lb-accent);color:#fff}
.lbe-bar button.lbe-del:hover{background:#be123c}
.lbe-bar i{width:1px;background:#334155;margin:4px 3px}
[data-lb-drag]{touch-action:none;cursor:grab}
.lbe-drag,.lbe-drag *{cursor:grabbing !important;animation:none !important;transition:none !important}
.lbe-item{outline:2px solid var(--lb-accent);outline-offset:3px}
tr.lbe-item{outline-offset:-2px}
.lbe-fmt{position:fixed;z-index:2147483001;display:none;gap:2px;padding:3px;background:#0f172a;border-radius:9px;box-shadow:0 8px 24px -8px rgba(15,23,42,.5)}
.lbe-fmt.is-on{display:flex}
.lbe-fmt button{border:0;background:none;color:#e2e8f0;width:30px;height:28px;border-radius:6px;cursor:pointer;font:700 14px/1 Georgia,'Times New Roman',serif}
.lbe-fmt button:hover{background:#334155;color:#fff}
.lbe-fmt button.is-on{background:var(--lb-accent);color:#fff}
.lbe-ins{position:fixed;z-index:2147482999;display:none;height:0;border-top:2px solid var(--lb-accent);pointer-events:none}
.lbe-ins.is-on{display:block}
.lbe-ins button{position:absolute;left:50%;top:-14px;transform:translateX(-50%);width:26px;height:26px;border-radius:999px;border:0;background:var(--lb-accent);color:#fff;font:700 18px/26px system-ui,sans-serif;padding:0;cursor:pointer;pointer-events:auto;box-shadow:0 4px 12px -4px rgba(15,23,42,.5)}
.lbe-ins button:hover{transform:translateX(-50%) scale(1.15)}
.lbe-drop{position:fixed;z-index:2147483002;display:none;pointer-events:none;box-sizing:border-box;border:3px solid var(--lb-accent);border-radius:12px;background:color-mix(in srgb,var(--lb-accent) 16%,transparent)}
.lbe-drop.is-on{display:block}
.lbe-drop.is-line{height:0;border-width:2px 0 2px;border-radius:2px;background:none}
.lbe-drop span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#0f172a;color:#fff;font:700 13px/1.2 system-ui,sans-serif;padding:8px 12px;border-radius:8px;white-space:nowrap}
.lbe-bar button.lbe-grip{cursor:grab;touch-action:none;font-size:15px;padding:7px 8px}
.lbe-carry,.lbe-carry *{cursor:grabbing !important;user-select:none !important}
.lbe-lift{opacity:.4}
.lbe-fmt input{width:230px;border:0;border-radius:6px;padding:0 9px;height:28px;font:500 13px/1 system-ui,sans-serif;color:#0f172a;background:#fff}
.lbe-fmt input.is-wrong{box-shadow:0 0 0 2px #fb7185}
.lbe-fmt button.lbe-wide{width:auto;padding:0 10px;font:700 12px/1 system-ui,sans-serif}
.lbe-add{padding:18px 0 6px;text-align:center}
.lbe-add button{border:2px dashed color-mix(in srgb,var(--lb-accent) 45%,#cbd5e1);background:#fff;color:var(--lb-accent-dark);border-radius:12px;padding:12px 22px;font:700 14px/1 system-ui,sans-serif;cursor:pointer;width:100%;max-width:820px}
.lbe-add button:hover{background:var(--lb-tint)}
`

/**
 * La capa de edición dentro del recurso. Habla con el builder por mensajes y
 * no guarda nada: lo que cambia se lo dice a quien tiene el contenido.
 */
const LIVE_BRIDGE = String.raw`
(function(){
  var S = window.__lbe || {};
  var SLIDES = !!document.querySelector('.sl-screen');
  // Los tipos que no son de bloques marcan sus unidades y sus textos de otro modo.
  var UNITS = !!document.querySelector('[data-lb-unit]');
  var MARK = UNITS ? 'data-lb-unit' : 'data-lb-anchor';
  var sel = null, selAnchor = '', selItem = '', selPart = '', restoring = false;
  // Los componentes hechos de elementos, y cómo se llama cada uno.
  var PARTS = { list: 'elemento', accordion: 'sección', process: 'paso', timeline: 'hito' };
  function partOf(target){
    var host = target.closest('li, details, .lb-process__panel');
    var fld = target.closest('[data-lb-f^="items/"]') || (host && host.querySelector('[data-lb-f^="items/"]'));
    return fld ? fld.getAttribute('data-lb-f').split('/')[1] : '';
  }
  function post(message){ message.lbe = 1; window.parent.postMessage(message, '*'); }
  function find(anchor){ return anchor ? document.querySelector('[' + MARK + '="' + anchor + '"]') : null; }
  function kindOf(anchor){ return UNITS ? 'unit' : anchor === 'cover' ? 'cover' : anchor.indexOf('lesson:') === 0 ? 'lesson' : 'block'; }

  // ── La barra del componente elegido ──
  var bar = document.createElement('div');
  bar.className = 'lbe-bar';
  document.body.appendChild(bar);
  function button(label, title, cls, run){
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.title = title; if (cls) b.className = cls;
    b.addEventListener('click', function(event){ event.stopPropagation(); run(); });
    bar.appendChild(b);
  }
  // Elegir una imagen del equipo, desde la barra.
  var chooser = document.createElement('input');
  chooser.type = 'file'; chooser.accept = 'image/*'; chooser.style.display = 'none';
  chooser.addEventListener('change', function(){
    if (chooser.files[0] && selAnchor) post({ type: 'image', op: 'upload', anchor: selAnchor, file: chooser.files[0], at: 'replace' });
  });
  document.body.appendChild(chooser);

  // ── Dónde cae lo que se arrastra: una parte, o un archivo del equipo ──
  var mark = document.createElement('div');
  mark.className = 'lbe-drop';
  mark.innerHTML = '<span></span>';
  document.body.appendChild(mark);
  function unmark(){ mark.className = 'lbe-drop'; }
  function parts(){
    var seen = {};
    return Array.prototype.filter.call(document.querySelectorAll(UNITS ? '[data-lb-unit]' : '[data-lb-anchor^="block:"]'), function(el){
      var a = el.getAttribute(MARK);
      if (a === 'cover' || seen[a] || !el.getBoundingClientRect().width) return false;
      seen[a] = 1; return true;
    });
  }
  /** La unión más cercana a la altura del cursor. */
  function seam(y){
    var found = null, best = Infinity;
    parts().forEach(function(el){
      var r = el.getBoundingClientRect(), a = el.getAttribute(MARK);
      [[r.top, true], [r.bottom, false]].forEach(function(row){
        var d = Math.abs(y - row[0]);
        if (d < best) { best = d; found = { anchor: a, before: row[1], y: row[0] + (row[1] ? -5 : 5), r: r }; }
      });
    });
    return found;
  }
  function line(at){
    mark.className = 'lbe-drop is-on is-line'; mark.firstChild.style.display = 'none';
    mark.style.left = at.r.left + 'px'; mark.style.width = at.r.width + 'px'; mark.style.top = (at.y - 2) + 'px'; mark.style.height = '';
  }
  // Cerca del borde, el recurso avanza solo: se puede llevar algo más allá de lo que se ve.
  var pull = 0, puller = 0;
  function edge(y){
    pull = y < 70 ? -14 : y > window.innerHeight - 70 ? 14 : 0;
    if (pull && !puller) puller = setInterval(function(){ if (pull) window.scrollBy(0, pull); }, 16);
    if (!pull) still();
  }
  function still(){ clearInterval(puller); puller = 0; pull = 0; }

  var carry = null;
  function grip(){
    // En una presentación por pantallas, o con una sola parte a la vista, no hay a dónde llevarla.
    if (SLIDES || parts().length < 2) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'lbe-grip'; b.textContent = '⠿'; b.title = 'Arrastra para llevarlo a otro lugar'; b.setAttribute('aria-label', b.title);
    b.addEventListener('pointerdown', function(event){
      if (event.button) return;
      event.preventDefault();
      carry = { anchor: selAnchor, el: sel, at: null, y: event.clientY, moved: false };
      b.setPointerCapture(event.pointerId);
    });
    b.addEventListener('pointermove', function(event){
      if (!carry) return;
      if (!carry.moved && Math.abs(event.clientY - carry.y) < 5) return;
      if (!carry.moved) { carry.moved = true; document.documentElement.classList.add('lbe-carry'); carry.el.classList.add('lbe-lift'); }
      edge(event.clientY);
      carry.at = seam(event.clientY);
      if (carry.at) line(carry.at);
    });
    b.addEventListener('pointerup', function(){ settle(true); });
    b.addEventListener('pointercancel', function(){ settle(false); });
    bar.appendChild(b);
  }
  function settle(ok){
    if (!carry) return;
    var was = carry; carry = null; still(); unmark();
    document.documentElement.classList.remove('lbe-carry'); was.el.classList.remove('lbe-lift');
    if (ok && was.moved && was.at && was.at.anchor !== was.anchor) post({ type: 'place', anchor: was.anchor, target: was.at.anchor, before: was.at.before });
  }
  document.addEventListener('keydown', function(event){ if (event.key === 'Escape' && carry) { event.stopImmediatePropagation(); settle(false); } }, true);

  // Un archivo soltado encima de una imagen la cambia; entre dos componentes, nace ahí.
  function carriesFile(event){ return event.dataTransfer && Array.prototype.indexOf.call(event.dataTransfer.types || [], 'Files') >= 0; }
  function landing(event){
    var el = event.target.closest && event.target.closest('[' + MARK + ']'), a = el ? el.getAttribute(MARK) : '';
    if (a && S.images && a in S.images) return { anchor: a, at: 'replace', r: el.getBoundingClientRect() };
    var near = S.insert && !SLIDES ? seam(event.clientY) : null;
    return near ? { anchor: near.anchor, at: near.before ? 'before' : 'after', r: near.r, y: near.y } : null;
  }
  document.addEventListener('dragover', function(event){
    if (!carriesFile(event)) return;
    event.preventDefault();
    var to = landing(event);
    event.dataTransfer.dropEffect = to ? 'copy' : 'none';
    edge(event.clientY);
    if (!to) { unmark(); return; }
    if (to.at !== 'replace') { line(to); return; }
    mark.className = 'lbe-drop is-on'; mark.firstChild.style.display = ''; mark.firstChild.textContent = S.images[to.anchor] ? 'Suelta para cambiar la imagen' : 'Suelta para poner la imagen';
    mark.style.left = to.r.left + 'px'; mark.style.top = to.r.top + 'px'; mark.style.width = to.r.width + 'px'; mark.style.height = to.r.height + 'px';
  });
  document.addEventListener('dragleave', function(event){ if (!event.relatedTarget) { still(); unmark(); } });
  document.addEventListener('drop', function(event){
    if (!carriesFile(event)) return;
    // Sin esto, el navegador abriría el archivo en lugar del recurso.
    event.preventDefault(); still(); unmark();
    var to = landing(event), file = event.dataTransfer.files[0];
    if (to && file) post({ type: 'image', op: 'upload', anchor: to.anchor, file: file, at: to.at });
  });
  document.addEventListener('paste', function(event){
    var data = event.clipboardData;
    // Word y Excel acompañan el texto con una foto de sí mismo: si hay texto, manda el texto.
    if (!data || data.getData('text/plain')) return;
    var file = Array.prototype.filter.call(data.files || [], function(f){ return f.type.indexOf('image/') === 0; })[0];
    if (!file) return;
    var host = event.target.closest && event.target.closest('[' + MARK + ']');
    var a = host ? host.getAttribute(MARK) : selAnchor;
    if (!a) return;
    var at = S.images && a in S.images ? 'replace' : S.insert && kindOf(a) === 'block' ? 'after' : '';
    if (!at) return;
    event.preventDefault();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    post({ type: 'image', op: 'upload', anchor: a, file: file, at: at });
  });

  // ── Copiar, cortar y pegar lo elegido; con un texto seleccionado, manda el texto ──
  // Con el cursor dentro de un texto y nada seleccionado, copiar y pegar también son del componente.
  function writing(){ var at = document.activeElement; return at && at.hasAttribute('data-lbe-field') ? at : null; }
  function busy(){
    var at = document.activeElement, s = window.getSelection();
    return !sel || !selAnchor || (at && at.tagName === 'INPUT') || (s && !s.isCollapsed);
  }
  function portable(){ var k = kindOf(selAnchor); return k === 'block' || (k === 'unit' && selAnchor !== 'cover'); }
  var taking = false;
  function take(){
    // Con el botón, el portapapeles lo llena el mismo camino que con el teclado.
    taking = true;
    try { document.execCommand('copy'); } catch (e) {}
    if (taking) { taking = false; post({ type: 'copy', anchor: selAnchor }); }
  }
  function onCopy(event){
    if (!taking && (busy() || (event.type === 'cut' && writing()))) return;
    if (!sel || !portable() || !event.clipboardData) return;
    taking = false;
    event.preventDefault();
    event.clipboardData.setData('text/plain', (sel.innerText || '').replace(/\n{3,}/g, '\n\n').trim());
    event.clipboardData.setData('text/x-lb', '1');
    post({ type: 'copy', anchor: selAnchor });
    if (event.type === 'cut') post({ type: 'remove', anchor: selAnchor });
  }
  document.addEventListener('copy', onCopy);
  document.addEventListener('cut', onCopy);
  document.addEventListener('paste', function(event){
    if (busy() || !event.clipboardData || event.clipboardData.getData('text/x-lb') !== '1') return;
    event.preventDefault(); event.stopPropagation();
    var anchor = selAnchor, field = writing();
    if (!field) { post({ type: 'paste', anchor: anchor }); return; }
    // Primero se guarda lo que se estaba escribiendo.
    field.blur();
    setTimeout(function(){ post({ type: 'paste', anchor: anchor }); }, 80);
  }, true);
  // La búsqueda es la del recurso entero, no la de la pantalla que se ve.
  document.addEventListener('keydown', function(event){
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || (event.key || '').toLowerCase() !== 'f') return;
    event.preventDefault(); event.stopPropagation();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    post({ type: 'find' });
  }, true);

  function rule(){ bar.appendChild(document.createElement('i')); }
  function paint(){
    bar.innerHTML = '';
    if (!sel) { bar.classList.remove('is-on'); return; }
    var anchor = selAnchor, kind = kindOf(anchor);
    button(kind === 'unit' ? 'Abrir sus opciones' : kind === 'cover' ? 'Editar la portada' : kind === 'lesson' ? 'Editar el encabezado' : 'Editar', 'Abrir sus opciones', 'lbe-main', function(){ post({ type: 'edit', anchor: anchor }); });
    if (S.assist) button('Mejorar con IA', 'Ajustar con IA solo los textos de esta parte', '', function(){ post({ type: 'assist', anchor: anchor }); });
    if (S.images && kind === 'cover') {
      button('Imagen del banco', 'Elegir la imagen de la portada en el banco de Magnific', '', function(){ post({ type: 'image', op: 'choose', anchor: anchor }); });
      button('Subir imagen', 'Elegir una imagen de tu equipo. También puedes soltarla encima o pegarla.', '', function(){ chooser.value = ''; chooser.click(); });
      if (S.images.cover) button('Formas de la marca', 'Cambiar la imagen por las formas con los colores de la marca', '', function(){ post({ type: 'image', op: 'shapes', anchor: anchor }); });
    } else if (S.images && anchor in S.images) {
      button(S.images[anchor] ? 'Cambiar imagen' : 'Subir imagen', 'Elegir una imagen de tu equipo. También puedes soltarla encima o pegarla.', '', function(){ chooser.value = ''; chooser.click(); });
      button('Dibujo o banco', 'Dibujarla o elegirla en el banco de Magnific', '', function(){ post({ type: 'image', op: 'choose', anchor: anchor }); });
    }
    if (kind === 'block') {
      rule();
      grip();
      button('↑', 'Subir (Alt+↑)', '', function(){ post({ type: 'move', anchor: anchor, delta: -1 }); });
      button('↓', 'Bajar (Alt+↓)', '', function(){ post({ type: 'move', anchor: anchor, delta: 1 }); });
      button('Duplicar', 'Duplicar este componente (Ctrl/Cmd+D)', '', function(){ post({ type: 'duplicate', anchor: anchor }); });
      button('Copiar', 'Copiar para pegarlo en otra parte, también en otro recurso (Ctrl/Cmd+C)', '', function(){ take(); });
      if ((S.converts || []).indexOf(anchor) >= 0) button('Convertir', 'Cambiarlo por otro tipo de componente sin volver a escribirlo', '', function(){ post({ type: 'convert', anchor: anchor }); });
      button('Eliminar', 'Eliminar este componente (Supr)', 'lbe-del', function(){ post({ type: 'remove', anchor: anchor }); });
      rule();
      button('+ Añadir debajo', 'Añadir un componente debajo de este', '', function(){ post({ type: 'add', anchor: anchor }); });
      // Listas, acordeones, pasos e hitos crecen y se recortan aquí mismo.
      var type = (sel.className.match(/lb-block--([a-z]+)/) || [])[1], part = PARTS[type];
      if (part && !SLIDES && sel.querySelector('[data-lb-f^="items/"]')) {
        var current = selPart;
        if (!current && type === 'process') { var shown = sel.querySelector('.lb-process__panel.is-active'); current = shown ? partOf(shown) : ''; }
        rule();
        button('+ ' + part.charAt(0).toUpperCase() + part.slice(1), 'Añadir: ' + part, '', function(){ post({ type: 'item', op: 'add', anchor: anchor, path: current ? 'items/' + current : 'items' }); });
        // El último no se quita: un componente vacío no se publica; para eso se elimina el componente.
        if (current && sel.querySelectorAll('[data-lb-f^="items/"][data-lb-f$="/title"]').length > 1) button('Eliminar ' + part, 'Eliminar: ' + part + ' (se puede deshacer)', 'lbe-del', function(){ post({ type: 'item', op: 'remove', anchor: anchor, path: 'items/' + current }); });
      }
    }
    if (kind === 'unit' && anchor !== 'cover') {
      // Cada tipo llama a sus partes por su nombre.
      var noun = { scene: 'escena', cue: 'intervención', shot: 'plano', module: 'módulo' }[anchor.split(':')[0]] || 'parte';
      rule();
      grip();
      button('↑', 'Subir (Alt+↑)', '', function(){ post({ type: 'move', anchor: anchor, delta: -1 }); });
      button('↓', 'Bajar (Alt+↓)', '', function(){ post({ type: 'move', anchor: anchor, delta: 1 }); });
      button('Duplicar', 'Duplicar: ' + noun + ' (Ctrl/Cmd+D)', '', function(){ post({ type: 'duplicate', anchor: anchor }); });
      button('Copiar', 'Copiar: ' + noun + '. Se puede pegar también en otro recurso (Ctrl/Cmd+C)', '', function(){ take(); });
      button('Eliminar', 'Eliminar: ' + noun + ' (Supr)', 'lbe-del', function(){ post({ type: 'remove', anchor: anchor }); });
      rule();
      button('+ Añadir ' + noun, 'Añadir debajo: ' + noun, '', function(){ post({ type: 'add', anchor: anchor }); });
    }
    // Lo que la unidad lleva dentro (puntos activos, actividades) se añade y se quita desde aquí.
    var list = kind === 'unit' ? sel.getAttribute('data-lb-items') : '';
    if (list) {
      var inner = sel.getAttribute('data-lb-noun') || 'elemento';
      rule();
      button('+ ' + inner.charAt(0).toUpperCase() + inner.slice(1), 'Añadir: ' + inner, '', function(){ post({ type: 'item', op: 'add', path: list }); });
      if (selItem.indexOf(list + '/') === 0) {
        var chosen = selItem;
        button('Eliminar ' + inner, 'Eliminar: ' + inner + ' (se puede deshacer)', 'lbe-del', function(){ post({ type: 'item', op: 'remove', path: chosen }); });
      }
    }
    bar.classList.add('is-on');
    place();
  }
  function place(){
    if (!sel) return;
    var rect = sel.getBoundingClientRect();
    if (!rect.width || rect.bottom < 0 || rect.top > window.innerHeight) { bar.style.visibility = 'hidden'; return; }
    bar.style.visibility = 'visible';
    var top = rect.top - bar.offsetHeight - 10;
    if (top < 8) top = Math.min(Math.max(8, rect.top + 8), window.innerHeight - bar.offsetHeight - 8);
    var left = Math.min(Math.max(8, rect.left), window.innerWidth - bar.offsetWidth - 8);
    bar.style.top = top + 'px'; bar.style.left = left + 'px';
  }
  function pick(path){
    Array.prototype.forEach.call(document.querySelectorAll('.lbe-item'), function(el){ el.classList.remove('lbe-item'); });
    selItem = path || '';
    if (selItem) Array.prototype.forEach.call(document.querySelectorAll('[data-lb-item="' + selItem + '"]'), function(el){ el.classList.add('lbe-item'); });
  }
  function choose(el, anchor, quiet){
    if (sel) sel.classList.remove('lbe-sel');
    sel = el || null; selAnchor = el ? anchor : '';
    if (sel) sel.classList.add('lbe-sel');
    paint();
    if (!quiet) post({ type: 'select', anchor: sel ? anchor : null });
  }

  document.addEventListener('click', function(event){
    var target = event.target;
    if (!target.closest) return;
    if (restoring || target.closest('.lbe-bar, .lbe-fmt, .lbe-ins')) return;
    // Soltar lo que se arrastraba no es tocarlo.
    if (dragged) { dragged = false; event.preventDefault(); event.stopPropagation(); return; }
    var inside = target.closest('[data-lb-item]');
    pick(inside ? inside.getAttribute('data-lb-item') : '');
    selPart = UNITS ? '' : partOf(target);
    // Cualquier toque puede haber cambiado de pantalla: se anota dónde se queda.
    setTimeout(report, 80);
    var plus = target.closest('.lbe-add button');
    if (plus) { post({ type: 'add', anchor: plus.getAttribute('data-anchor') }); return; }
    if (target.closest('a[href]')) event.preventDefault();
    var el = target.closest('[' + MARK + ']');
    if (!el) { choose(null); return; }
    var anchor = el.getAttribute(MARK);
    if (kindOf(anchor) === 'lesson' && !target.closest('h1,h2,.lb-lesson__hero,.lc-sec__head,.lc-sec__k')) { choose(null); return; }
    choose(el, anchor);
  }, true);
  document.addEventListener('dblclick', function(event){
    var el = event.target.closest && event.target.closest('[' + MARK + ']');
    if (el && !event.target.closest('[data-lbe-field]')) post({ type: 'edit', anchor: el.getAttribute(MARK) });
  });
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);

  // ── Mover arrastrando: un punto activo se lleva a su sitio sobre la escena ──
  var drag = null, dragged = false;
  document.addEventListener('pointerdown', function(event){
    var el = event.target.closest && event.target.closest('[data-lb-drag]');
    if (!el || event.button) return;
    drag = { el: el, box: el.parentElement.getBoundingClientRect(), x0: event.clientX, y0: event.clientY, left: parseFloat(el.style.left) || 0, top: parseFloat(el.style.top) || 0, moved: false, x: 0, y: 0 };
  });
  document.addEventListener('pointermove', function(event){
    if (!drag || !drag.box.width) return;
    var dx = event.clientX - drag.x0, dy = event.clientY - drag.y0;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    if (!drag.moved) { drag.moved = true; drag.el.classList.add('lbe-drag'); }
    event.preventDefault();
    drag.x = Math.round(Math.min(100, Math.max(0, drag.left + dx / drag.box.width * 100)) * 10) / 10;
    drag.y = Math.round(Math.min(100, Math.max(0, drag.top + dy / drag.box.height * 100)) * 10) / 10;
    drag.el.style.left = drag.x + '%'; drag.el.style.top = drag.y + '%';
  });
  function drop(){
    if (!drag) return;
    var was = drag; drag = null;
    if (!was.moved) return;
    was.el.classList.remove('lbe-drag');
    dragged = true; setTimeout(function(){ dragged = false; }, 60);
    report();
    post({ type: 'item', op: 'move', path: was.el.getAttribute('data-lb-item'), x: was.x, y: was.y });
  }
  document.addEventListener('pointerup', drop);
  document.addEventListener('pointercancel', drop);
  // ── El «+» entre componentes: al pasar por la unión de dos, se ofrece añadir justo ahí ──
  if (!SLIDES && !UNITS) {
    var ins = document.createElement('div');
    ins.className = 'lbe-ins';
    ins.innerHTML = '<button type="button" title="Añadir un componente aquí" aria-label="Añadir un componente aquí">+</button>';
    document.body.appendChild(ins);
    var insAt = null;
    ins.firstChild.addEventListener('click', function(event){
      event.stopPropagation();
      if (insAt) post({ type: 'add', anchor: insAt.anchor, before: insAt.before });
      ins.classList.remove('is-on');
    });
    document.addEventListener('mousemove', function(event){
      if (event.target.closest && event.target.closest('.lbe-ins, .lbe-bar, .lbe-fmt')) return;
      if (drag || carry || document.activeElement && document.activeElement.hasAttribute('data-lbe-field')) { ins.classList.remove('is-on'); return; }
      var section = event.target.closest && event.target.closest('.lb-lesson, .lc-sec');
      var found = null, best = 15;
      if (section) Array.prototype.forEach.call(section.querySelectorAll('[data-lb-anchor^="block:"]'), function(block){
        var r = block.getBoundingClientRect();
        if (!r.width || event.clientX < r.left || event.clientX > r.right) return;
        var top = Math.abs(event.clientY - r.top), bottom = Math.abs(event.clientY - r.bottom);
        if (top < best) { best = top; found = { anchor: block.getAttribute('data-lb-anchor'), before: true, y: r.top - 5, r: r }; }
        if (bottom < best) { best = bottom; found = { anchor: block.getAttribute('data-lb-anchor'), before: false, y: r.bottom + 5, r: r }; }
      });
      insAt = found;
      if (!found) { ins.classList.remove('is-on'); return; }
      ins.style.top = found.y + 'px'; ins.style.left = found.r.left + 'px'; ins.style.width = found.r.width + 'px';
      ins.classList.add('is-on');
    });
    document.addEventListener('mouseleave', function(){ ins.classList.remove('is-on'); });
    window.addEventListener('scroll', function(){ ins.classList.remove('is-on'); }, true);
  }

  // ── Atajos sobre lo elegido: Supr lo quita, Ctrl/Cmd+D lo duplica, Alt+flechas lo mueven, Esc lo suelta ──
  document.addEventListener('keydown', function(event){
    if (!sel || !selAnchor) return;
    var kind = kindOf(selAnchor), movable = kind === 'block' || (kind === 'unit' && selAnchor !== 'cover');
    if (event.key === 'Escape') { choose(null); return; }
    if (!movable) return;
    var mod = event.metaKey || event.ctrlKey;
    if ((event.key === 'Delete' || event.key === 'Backspace') && !mod && !event.altKey) { event.preventDefault(); post({ type: 'remove', anchor: selAnchor }); }
    else if (mod && (event.key || '').toLowerCase() === 'd') { event.preventDefault(); post({ type: 'duplicate', anchor: selAnchor }); }
    else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) { event.preventDefault(); post({ type: 'move', anchor: selAnchor, delta: event.key === 'ArrowUp' ? -1 : 1 }); }
  });

  // Deshacer y rehacer valen también con el foco dentro del recurso; en un texto que se escribe, el atajo es el suyo.
  document.addEventListener('keydown', function(event){
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    var key = (event.key || '').toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    post({ type: 'history', dir: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
  });

  // ── Escribir sobre el recurso ──
  // Los espacios seleccionados de más quedan fuera de la marca, que si no deja de leerse.
  function wrap(inner, mark){
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
    return m[2] ? m[1] + mark + m[2] + mark + m[3] : inner;
  }
  function md(node){
    var out = '';
    Array.prototype.forEach.call(node.childNodes, function(child){
      if (child.nodeType === 3) { out += child.nodeValue; return; }
      if (child.nodeType !== 1 || child.getAttribute('aria-hidden') === 'true') return;
      var tag = child.tagName, inner = md(child);
      if (tag === 'BR') out += '\n';
      else if (tag === 'STRONG' || tag === 'B') out += wrap(inner, '**');
      else if (tag === 'EM' || tag === 'I') out += wrap(inner, '*');
      else if (tag === 'A' && /^(https?:|mailto:)/i.test(child.getAttribute('href') || '') && inner.trim()) out += '[' + inner.replace(/[\[\]\n]/g, ' ').trim() + '](' + child.getAttribute('href').replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20').replace(/\*/g, '%2A') + ')';
      else if (tag === 'P' || tag === 'DIV') out += (out && !/\n\n$/.test(out) ? '\n\n' : '') + inner + '\n\n';
      else out += inner;
    });
    return out;
  }
  function editable(el, anchor, field, multi){
    if (!el || el.hasAttribute('data-lbe-field')) return;
    el.setAttribute('data-lbe-field', field);
    el.setAttribute('contenteditable', 'true');
    el.setAttribute('spellcheck', 'true');
    // Los párrafos y las frases admiten negrita y cursiva; los títulos no, porque también se leen en índices y rótulos.
    var rich = multi || !(/^(H[1-6]|B|STRONG)$/.test(el.tagName) || el.closest('h1,h2,h3,h4,h5,h6'));
    if (rich) el.setAttribute('data-lbe-rich', '1');
    // Los enlaces, donde se lee y no donde se locuta, ni dentro de algo que ya se pulsa.
    if (rich && !el.closest('summary, button, a') && (!UNITS || /\/(body|intro|description|summary|outcome)$/.test(field))) el.setAttribute('data-lbe-links', '1');
    // Vacío, enseña en gris qué va ahí; lo que no se escribe no se publica.
    var HINTS = { closing: 'Escribe aquí el cierre de la contraportada', subtitle: 'Subtítulo', summary: 'Presentación', intro: 'Texto de entrada de la escena', body: 'Qué se descubre en este punto', text: 'Escribe aquí', visual: 'Lo que se ve', narration: 'Lo que se dice', onScreen: 'Texto en pantalla', description: 'Descripción', evidence: 'Evidencia', outcome: 'Qué se logra al terminar', caption: 'Pie o autor', assessment: 'Cómo se evalúa el curso', date: 'Fecha', title: 'Título', label: 'Título' };
    el.setAttribute('data-lbe-ph', HINTS[field.split('/').pop()] || 'Escribe aquí');
    function blank(){ if (!el.textContent.replace(/[\u200B\s]/g, '') && !el.querySelector('img')) el.innerHTML = ''; }
    blank();
    function read(){
      var value = md(el).replace(/\u200B/g, '').replace(/\u00A0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      return multi ? value : value.replace(/\s*\n+\s*/g, ' ');
    }
    var timer = 0, handed = false, last = read();
    // En una lista, Intro sigue con el elemento siguiente y borrar uno vacío lo quita, como al escribir en cualquier editor.
    var listed = anchor && /^items\/[^/]+\/title$/.test(field) && el.closest('.lb-block--list') ? field.split('/')[1] : '';
    function send(){
      if (handed) return;
      // Entrar y salir de un texto sin tocarlo no es un cambio.
      var value = read();
      if (value === last) return;
      last = value;
      if (anchor) post({ type: 'text', anchor: anchor, field: field, value: value });
      else post({ type: 'field', path: field, value: value });
    }
    el.addEventListener('input', function(){ blank(); clearTimeout(timer); timer = setTimeout(send, 250); });
    el.addEventListener('focus', function(){ post({ type: 'typing', on: true }); });
    el.addEventListener('lbe-save', function(){ clearTimeout(timer); send(); });
    el.addEventListener('blur', function(){ if (linking) return; clearTimeout(timer); send(); post({ type: 'typing', on: false }); });
    el.addEventListener('keydown', function(event){
      event.stopPropagation();
      if (!rich && (event.metaKey || event.ctrlKey) && /^[biu]$/i.test(event.key || '')) { event.preventDefault(); return; }
      if ((event.metaKey || event.ctrlKey) && /^k$/i.test(event.key || '')) { event.preventDefault(); askLink(); return; }
      if (event.key === 'Escape') { el.blur(); return; }
      if (listed && event.key === 'Enter') {
        event.preventDefault(); clearTimeout(timer); handed = true;
        post({ type: 'item', op: 'add', anchor: anchor, path: 'items/' + listed, value: md(el).replace(/\s+/g, ' ').trim() });
        el.blur(); return;
      }
      if (listed && event.key === 'Backspace' && !el.textContent.trim() && el.closest('.lb-block--list').querySelectorAll('[data-lb-f$="/title"]').length > 1) {
        event.preventDefault(); clearTimeout(timer); handed = true;
        post({ type: 'item', op: 'remove', anchor: anchor, path: 'items/' + listed });
        el.blur(); return;
      }
      if (event.key === 'Enter' && !multi) { event.preventDefault(); el.blur(); }
    });
    // Dentro del título de un acordeón, el espacio escribe un espacio: no lo abre ni lo cierra.
    if (el.closest('summary')) el.addEventListener('keyup', function(event){ if (event.key === ' ') event.preventDefault(); });
    el.addEventListener('paste', function(event){
      event.preventDefault();
      var text = (event.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, multi ? text : text.replace(/\s*\n+\s*/g, ' '));
    });
  }
  // ── Negrita y cursiva: al seleccionar texto aparece su barra, como en un procesador de textos ──
  var fmt = document.createElement('div');
  fmt.className = 'lbe-fmt';
  document.body.appendChild(fmt);
  var FORMATS = [['bold', 'N', 'Negrita', ''], ['italic', 'K', 'Cursiva', 'font-style:italic']];
  FORMATS.forEach(function(row){
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = row[1]; b.title = row[2]; b.setAttribute('aria-label', row[2]); b.setAttribute('data-cmd', row[0]);
    if (row[3]) b.style.cssText = row[3];
    // Con mousedown y sin soltar el foco: la selección sigue donde estaba.
    b.addEventListener('mousedown', function(event){ event.preventDefault(); event.stopPropagation(); document.execCommand(row[0], false, null); format(); });
    fmt.appendChild(b);
  });
  // ── El enlace: se elige el texto, se pega la dirección y ya ──
  var linking = null;
  var linkBtn = document.createElement('button');
  linkBtn.type = 'button'; linkBtn.className = 'lbe-wide'; linkBtn.textContent = 'Enlace'; linkBtn.title = 'Enlazar (Ctrl/Cmd+K)';
  linkBtn.addEventListener('mousedown', function(event){ event.preventDefault(); event.stopPropagation(); askLink(); });
  fmt.appendChild(linkBtn);
  var linkBox = document.createElement('span');
  linkBox.style.cssText = 'display:none;gap:2px';
  linkBox.innerHTML = '<input type="text" inputmode="url" placeholder="Pega la dirección" aria-label="Dirección del enlace"><button type="button" class="lbe-wide">Poner</button><button type="button" class="lbe-wide">Quitar</button>';
  fmt.appendChild(linkBox);
  var linkInput = linkBox.children[0], linkOk = linkBox.children[1], linkOff = linkBox.children[2];
  function linkAt(node){ var el = node && (node.nodeType === 1 ? node : node.parentElement); return el && el.closest('[data-lbe-field] a[href]'); }
  function askLink(){
    var s = window.getSelection();
    if (!s || !s.rangeCount) return;
    var at = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement), field = at && at.closest('[data-lbe-links]');
    if (!field) return;
    var a = linkAt(s.anchorNode) || linkAt(s.focusNode), range = s.getRangeAt(0).cloneRange();
    if (a) range.selectNodeContents(a);
    if (range.collapsed) return;
    linking = { field: field, range: range, a: a };
    Array.prototype.forEach.call(fmt.children, function(el){ el.style.display = el === linkBox ? 'flex' : 'none'; });
    linkInput.value = a ? a.getAttribute('href') : ''; linkInput.className = '';
    linkOff.style.display = a ? '' : 'none';
    fmt.classList.add('is-on'); linkInput.focus(); linkInput.select();
  }
  function endLink(run){
    var was = linking; if (!was) return;
    was.field.focus();
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(was.range);
    if (run) run(was);
    linking = null;
    Array.prototype.forEach.call(fmt.children, function(el){ el.style.display = el === linkBox ? 'none' : ''; });
    if (run) { s.collapseToEnd(); was.field.dispatchEvent(new Event('lbe-save')); }
    format();
  }
  function putLink(){
    var url = linkInput.value.trim();
    if (/^[^\s@:\/]+@[^\s@\/]+\.[a-z]{2,}$/i.test(url)) url = 'mailto:' + url;
    else if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url) && /^[^\s\/]+\.[a-z]{2,}/i.test(url)) url = 'https://' + url;
    if (!/^(https?:\/\/[^\s\/]+\.[^\s]+|mailto:\S+@\S+)$/i.test(url)) { linkInput.className = 'is-wrong'; linkInput.focus(); return; }
    endLink(function(){ document.execCommand('createLink', false, url); });
  }
  linkInput.addEventListener('keydown', function(event){
    event.stopPropagation();
    if (event.key === 'Enter') { event.preventDefault(); putLink(); }
    if (event.key === 'Escape') { event.preventDefault(); endLink(); }
  });
  linkOk.addEventListener('mousedown', function(event){ event.preventDefault(); putLink(); });
  linkOff.addEventListener('mousedown', function(event){ event.preventDefault(); endLink(function(){ document.execCommand('unlink', false, null); }); });
  // Tocar fuera deja el texto como estaba.
  document.addEventListener('mousedown', function(event){
    if (!linking || fmt.contains(event.target)) return;
    var was = linking; endLink();
    if (!was.field.contains(event.target)) was.field.blur();
  }, true);
  function format(){
    if (linking) return;
    var s = window.getSelection();
    var node = s && s.rangeCount && !s.isCollapsed ? s.anchorNode : null;
    var at = node && (node.nodeType === 1 ? node : node.parentElement);
    var field = at && at.closest('[data-lbe-rich]');
    if (!field || !field.contains(s.focusNode)) { fmt.classList.remove('is-on'); return; }
    var rect = s.getRangeAt(0).getBoundingClientRect();
    if (!rect.width && !rect.height) { fmt.classList.remove('is-on'); return; }
    fmt.classList.add('is-on');
    Array.prototype.forEach.call(fmt.querySelectorAll('[data-cmd]'), function(b){ b.classList.toggle('is-on', document.queryCommandState(b.getAttribute('data-cmd'))); });
    linkBtn.style.display = field.hasAttribute('data-lbe-links') ? '' : 'none';
    linkBtn.classList.toggle('is-on', !!linkAt(s.anchorNode));
    var top = rect.top - fmt.offsetHeight - 8;
    if (top < 8) top = rect.bottom + 8;
    fmt.style.top = top + 'px';
    fmt.style.left = Math.min(Math.max(8, rect.left + rect.width / 2 - fmt.offsetWidth / 2), window.innerWidth - fmt.offsetWidth - 8) + 'px';
  }
  document.addEventListener('selectionchange', format);
  window.addEventListener('scroll', format, true);

  Array.prototype.forEach.call(document.querySelectorAll('[data-lb-edit]'), function(el){
    editable(el, '', el.getAttribute('data-lb-edit'), el.getAttribute('data-lb-multi') === '1');
  });
  function owner(el){ var at = el.closest('[data-lb-anchor]'); return at ? at.getAttribute('data-lb-anchor') : ''; }
  if (!SLIDES && !UNITS) {
    [
      ['.lb-cover h1, .lc-head h1', 'title', false],
      ['.lb-cover__sub, .lc-sub', 'subtitle', false],
      ['.lb-cover__kicker, .lc-kicker', 'kicker', false],
      ['.lb-cover__summary, .lc-summary', 'summary', true],
      ['.lc-back__text', 'closing', true],
      ['.lb-lesson__hero h1, .lc-sec__t', 'title', false],
      ['.lb-lesson__lead, .lc-lead', 'text', false]
    ].forEach(function(row){
      Array.prototype.forEach.call(document.querySelectorAll(row[0]), function(el){ var anchor = owner(el); if (anchor) editable(el, anchor, row[1], row[2]); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-lb-anchor^="block:"]'), function(block){
      var anchor = block.getAttribute('data-lb-anchor');
      if (block.classList.contains('lb-block--heading')) editable(block.querySelector('.lb-shead h2, .lb-h2, .lb-h3'), anchor, 'text', false);
      else if (block.classList.contains('lb-block--paragraph')) editable(block.querySelector('.lb-prose'), anchor, 'text', true);
      // Los textos del resto de componentes (recuadros, listas, acordeones, pasos, hitos) vienen marcados con su campo.
      Array.prototype.forEach.call(block.querySelectorAll('[data-lb-f]'), function(el){
        editable(el, anchor, el.getAttribute('data-lb-f'), el.getAttribute('data-lb-multi') === '1');
      });
    });
    // Un botón al final de cada sección, para seguir construyendo sin salir del recurso.
    Array.prototype.forEach.call(document.querySelectorAll('.lb-lesson, .lc-sec'), function(section){
      var holder = document.createElement('div');
      holder.className = 'lbe-add';
      holder.innerHTML = '<button type="button">+ Añadir componente</button>';
      holder.firstChild.setAttribute('data-anchor', section.getAttribute('data-lb-anchor'));
      var next = section.querySelector('.lb-next');
      if (next) { holder.style.maxWidth = '820px'; holder.style.margin = '0 auto'; holder.style.padding = '18px 40px 6px'; section.insertBefore(holder, next); }
      else section.appendChild(holder);
    });
  }

  // ── Lo que las directivas reclaman, señalado sobre el componente ──
  Object.keys(S.issues || {}).forEach(function(id){
    var el = find('block:' + id);
    if (el) { el.classList.add('lbe-bad'); el.setAttribute('data-lbe-issue', S.issues[id]); }
  });

  // ── Dónde se está, para volver ahí tras cada cambio ──
  var waiting = false;
  // Qué estaba desplegado: los acordeones abiertos y la pestaña o el paso a la vista de cada componente.
  function widgets(){
    var open = [], at = [];
    Array.prototype.forEach.call(document.querySelectorAll('details'), function(el, i){ if (el.open) open.push(i); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-lb="tabs"], [data-lb="process"]'), function(el, i){
      var on = el.querySelector('.lb-tabs__tab.is-active, .lb-process__dot.is-active');
      var n = on ? parseInt(on.getAttribute('data-index'), 10) || 0 : 0;
      if (n) at.push([i, n]);
    });
    return { open: open, at: at };
  }
  function report(){ waiting = false; post({ type: 'where', screen: window.__lbAt ? window.__lbAt() : 0, scroll: window.scrollY, ui: widgets() }); }
  window.addEventListener('scroll', function(){ if (!waiting) { waiting = true; setTimeout(report, 150); } }, { passive: true });

  function screenOf(el){
    var holder = el.closest('[data-screen]');
    if (holder) return parseInt(holder.getAttribute('data-screen'), 10) || 0;
    var scene = el.closest('.ip-scene');
    if (scene) return Array.prototype.indexOf.call(document.querySelectorAll('.ip-scene'), scene);
    var slide = el.closest('.sl-screen');
    return slide ? Array.prototype.indexOf.call(document.querySelectorAll('.sl-screen'), slide) : -1;
  }
  function go(anchor, inner){
    var el = find(anchor);
    if (!el) return;
    var rect = el.getBoundingClientRect();
    if (!rect.width && window.__lbShow) { var n = screenOf(el); if (n >= 0) window.__lbShow(n); }
    el.scrollIntoView({ block: kindOf(anchor) === 'block' ? 'center' : 'start' });
    choose(el, anchor, true);
    // Lo recién añadido dentro de la unidad se abre y queda elegido, listo para escribirlo.
    var it = inner ? document.querySelector('[data-lb-item="' + inner + '"]') : null;
    if (it) { it.click(); if (it.tagName === 'TR') it.scrollIntoView({ block: 'center' }); }
    // En un componente, el elemento recién añadido queda a la vista y con el texto elegido para escribir encima.
    var fld = inner && !it ? el.querySelector('[data-lb-f="' + inner + '"]') : null;
    if (fld) {
      var fold = fld.closest('details'); if (fold) fold.open = true;
      var panel = fld.closest('.lb-process__panel'), set = fld.closest('[data-lb="process"]');
      var dot = panel && set ? set.querySelector('.lb-process__dot[data-index="' + panel.getAttribute('data-index') + '"]') : null;
      if (dot) { restoring = true; dot.click(); restoring = false; }
      selPart = inner.split('/')[1] || ''; paint();
      setTimeout(function(){
        window.focus(); fld.focus();
        var range = document.createRange(); range.selectNodeContents(fld);
        var s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
        fld.scrollIntoView({ block: 'nearest' }); place();
      }, 140);
    }
    report();
  }
  window.addEventListener('message', function(event){
    var data = event.data;
    if (!data || !data.lbe) return;
    if (data.type === 'go') go(data.anchor, data.item);
  });

  function restore(){
    if (S.screen && window.__lbShow) {
      // Si la pantalla en la que se estaba ya no existe (se deshizo, se eliminó), se queda en la anterior.
      for (var n = S.screen; n > 0; n--) { window.__lbShow(n); if (!window.__lbAt || window.__lbAt() === n) break; }
    }
    // Lo que se estaba leyendo sigue desplegado: escribir en un acordeón o en un paso no lo cierra.
    var ui = S.ui || {};
    restoring = true;
    try {
      var all = document.querySelectorAll('details');
      (ui.open || []).forEach(function(i){ if (all[i]) all[i].open = true; });
      var sets = document.querySelectorAll('[data-lb="tabs"], [data-lb="process"]');
      (ui.at || []).forEach(function(row){
        var tab = sets[row[0]] && sets[row[0]].querySelector('.lb-tabs__tab[data-index="' + row[1] + '"], .lb-process__dot[data-index="' + row[1] + '"]');
        if (tab) tab.click();
      });
    } catch (e) {}
    restoring = false;
    window.scrollTo(0, S.scroll || 0);
    var el = find(S.sel);
    if (el && el.getBoundingClientRect().width) choose(el, S.sel, true);
  }
  restore();
  window.addEventListener('load', function(){ if (S.scroll) window.scrollTo(0, S.scroll); place(); });
  post({ type: 'ready' });
})();
`

const NO_ISSUES: LbIssue[] = []
const NO_IMAGES: Record<string, boolean> = {}

function renderLive(kind: string, meta: LbRenderMeta, content: LbContent, directives: LbDirectives): string {
  const options = { meta, content: withPlaceholders(content), directives, mode: 'preview' as const }
  return kind === 'LECTURA' ? renderLecturaHtml(options) : renderOvaHtml(options)
}

/** El editor sobre un recurso de bloques: lo pinta y lo entrega al marco. */
export const LiveEditor = forwardRef<LiveHandle, {
  kind: string
  meta: LbRenderMeta
  content: LbContent
  directives: LbDirectives
  issues: LbIssue[]
  images?: Record<string, boolean>
  insertImages?: boolean
  converts?: string[]
  onMessage: (message: LiveMessage) => void
}>(function LiveEditor({ kind, meta, content, directives, issues, images, insertImages, converts, onMessage }, handle) {
  const html = useMemo(() => {
    try { return renderLive(kind, meta, content, directives) } catch { return '' }
  }, [kind, meta, content, directives])
  return <LiveFrame ref={handle} html={html} issues={issues} images={images} insertImages={insertImages} converts={converts} onMessage={onMessage} />
})

/**
 * El marco: recibe la página del recurso ya pintada, le pone la capa de
 * edición y la cambia sin parpadeo. Sirve a cualquier tipo de recurso.
 */
export const LiveFrame = forwardRef<LiveHandle, {
  html: string
  issues?: LbIssue[]
  /** Las partes que llevan imagen y si ya la tienen: sobre ellas se suelta, se pega o se cambia. */
  images?: Record<string, boolean>
  /** Si una imagen puede nacer entre dos partes. */
  insertImages?: boolean
  /** Los componentes que se pueden convertir en otro tipo. */
  converts?: string[]
  onMessage: (message: LiveMessage) => void
}>(function LiveFrame({ html, issues = NO_ISSUES, images = NO_IMAGES, insertImages = false, converts, onMessage }, handle) {
  const assist = useContext(AssistContext)
  const frames = [useRef<HTMLIFrameElement>(null), useRef<HTMLIFrameElement>(null)]
  const [docs, setDocs] = useState<[string, string]>(['', ''])
  const [active, setActive] = useState(0)
  const [typing, setTyping] = useState(false)
  const activeRef = useRef(0)
  const pending = useRef<number | null>(null)
  const shown = useRef('')
  const where = useRef<{ screen: number; scroll: number; sel: string; ui?: unknown }>({ screen: 0, scroll: 0, sel: '' })
  const wanted = useRef({ anchor: '', item: '' })
  const send = useRef(onMessage)
  send.current = onMessage

  const issueMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const issue of issues) if (issue.level === 'error' && issue.blockId && !map[issue.blockId]) map[issue.blockId] = issue.message
    return map
  }, [issues])

  // Lo que identifica una pintura: el recurso y lo que se le señala encima.
  const extras = useMemo(() => JSON.stringify({ issues: issueMap, images, insert: insertImages, converts, assist }), [issueMap, images, insertImages, converts, assist])
  const signature = html + extras

  useEffect(() => {
    if (!html || typing || signature === shown.current) return
    const timer = window.setTimeout(() => {
      const state = JSON.stringify({ ...where.current, ...JSON.parse(extras) }).replace(/</g, '\\u003c')
      const layer = `<style>${LIVE_CSS}</style><script>window.__lbe=${state}</script><script>${LIVE_BRIDGE}</script>`
      const doc = html.includes('</body>') ? html.replace('</body>', `${layer}</body>`) : html + layer
      const target = shown.current ? 1 - activeRef.current : activeRef.current
      pending.current = target
      shown.current = signature
      setDocs((prev) => (target === 0 ? [doc, prev[1]] : [prev[0], doc]))
    }, shown.current ? 220 : 0)
    return () => window.clearTimeout(timer)
  }, [html, signature, typing, extras])

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      const data = event.data
      if (!data || !data.lbe) return
      const from = frames.findIndex((frame) => frame.current?.contentWindow === event.source)
      if (from < 0) return
      if (data.type === 'ready') {
        if (pending.current === from) {
          pending.current = null; activeRef.current = from; setActive(from)
          if (wanted.current.anchor) {
            frames[from].current?.contentWindow?.postMessage({ lbe: 1, type: 'go', ...wanted.current }, '*')
            wanted.current = { anchor: '', item: '' }
          }
        }
        return
      }
      if (from !== activeRef.current) return
      if (data.type === 'where') { where.current = { ...where.current, screen: Number(data.screen) || 0, scroll: Number(data.scroll) || 0, ui: data.ui }; return }
      if (data.type === 'typing') { setTyping(!!data.on); return }
      if (data.type === 'history') { window.dispatchEvent(new CustomEvent('lb-history', { detail: data.dir })); return }
      if (data.type === 'select') where.current = { ...where.current, sel: data.anchor || '' }
      send.current(data as LiveMessage)
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useImperativeHandle(handle, () => ({
    go: (anchor: string, afterChange = false, item = '') => {
      where.current = { ...where.current, sel: anchor }
      // Tras un cambio, la parte aún no está pintada: se va a ella cuando llegue.
      if (afterChange) { wanted.current = { anchor, item }; return }
      frames[activeRef.current].current?.contentWindow?.postMessage({ lbe: 1, type: 'go', anchor, item }, '*')
    },
  }))

  return (
    <div className="relative h-full min-h-[420px] w-full overflow-hidden bg-white">
      {[0, 1].map((index) => (
        <iframe
          key={index}
          ref={frames[index]}
          title={index === active ? 'El recurso, tal como se publica' : 'Preparando el cambio'}
          aria-hidden={index !== active}
          tabIndex={index === active ? 0 : -1}
          srcDoc={docs[index]}
          sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
          className="absolute inset-0 h-full w-full border-0"
          style={index === active ? { zIndex: 2 } : { zIndex: 1, visibility: 'hidden', pointerEvents: 'none' }}
        />
      ))}
    </div>
  )
})
