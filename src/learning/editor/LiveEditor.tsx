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
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { LbContent, LbIssue } from '../lib/blocks'
import type { LbDirectives } from '../lib/directives'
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
  function rule(){ bar.appendChild(document.createElement('i')); }
  function paint(){
    bar.innerHTML = '';
    if (!sel) { bar.classList.remove('is-on'); return; }
    var anchor = selAnchor, kind = kindOf(anchor);
    button(kind === 'unit' ? 'Abrir sus opciones' : kind === 'cover' ? 'Editar la portada' : kind === 'lesson' ? 'Editar el encabezado' : 'Editar', 'Abrir sus opciones', 'lbe-main', function(){ post({ type: 'edit', anchor: anchor }); });
    if (kind === 'block') {
      rule();
      button('↑', 'Subir (Alt+↑)', '', function(){ post({ type: 'move', anchor: anchor, delta: -1 }); });
      button('↓', 'Bajar (Alt+↓)', '', function(){ post({ type: 'move', anchor: anchor, delta: 1 }); });
      button('Duplicar', 'Duplicar este componente (Ctrl/Cmd+D)', '', function(){ post({ type: 'duplicate', anchor: anchor }); });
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
      button('↑', 'Subir (Alt+↑)', '', function(){ post({ type: 'move', anchor: anchor, delta: -1 }); });
      button('↓', 'Bajar (Alt+↓)', '', function(){ post({ type: 'move', anchor: anchor, delta: 1 }); });
      button('Duplicar', 'Duplicar: ' + noun + ' (Ctrl/Cmd+D)', '', function(){ post({ type: 'duplicate', anchor: anchor }); });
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
      if (drag || document.activeElement && document.activeElement.hasAttribute('data-lbe-field')) { ins.classList.remove('is-on'); return; }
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
    el.addEventListener('blur', function(){ clearTimeout(timer); send(); post({ type: 'typing', on: false }); });
    el.addEventListener('keydown', function(event){
      event.stopPropagation();
      if (!rich && (event.metaKey || event.ctrlKey) && /^[biu]$/i.test(event.key || '')) { event.preventDefault(); return; }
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
  function format(){
    var s = window.getSelection();
    var node = s && s.rangeCount && !s.isCollapsed ? s.anchorNode : null;
    var at = node && (node.nodeType === 1 ? node : node.parentElement);
    var field = at && at.closest('[data-lbe-rich]');
    if (!field || !field.contains(s.focusNode)) { fmt.classList.remove('is-on'); return; }
    var rect = s.getRangeAt(0).getBoundingClientRect();
    if (!rect.width && !rect.height) { fmt.classList.remove('is-on'); return; }
    fmt.classList.add('is-on');
    Array.prototype.forEach.call(fmt.children, function(b){ b.classList.toggle('is-on', document.queryCommandState(b.getAttribute('data-cmd'))); });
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
  onMessage: (message: LiveMessage) => void
}>(function LiveEditor({ kind, meta, content, directives, issues, onMessage }, handle) {
  const html = useMemo(() => {
    try { return renderLive(kind, meta, content, directives) } catch { return '' }
  }, [kind, meta, content, directives])
  return <LiveFrame ref={handle} html={html} issues={issues} onMessage={onMessage} />
})

/**
 * El marco: recibe la página del recurso ya pintada, le pone la capa de
 * edición y la cambia sin parpadeo. Sirve a cualquier tipo de recurso.
 */
export const LiveFrame = forwardRef<LiveHandle, {
  html: string
  issues?: LbIssue[]
  onMessage: (message: LiveMessage) => void
}>(function LiveFrame({ html, issues = NO_ISSUES, onMessage }, handle) {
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
  const signature = useMemo(() => html + JSON.stringify(issueMap), [html, issueMap])

  useEffect(() => {
    if (!html || typing || signature === shown.current) return
    const timer = window.setTimeout(() => {
      const state = JSON.stringify({ ...where.current, issues: issueMap }).replace(/</g, '\\u003c')
      const layer = `<style>${LIVE_CSS}</style><script>window.__lbe=${state}</script><script>${LIVE_BRIDGE}</script>`
      const doc = html.includes('</body>') ? html.replace('</body>', `${layer}</body>`) : html + layer
      const target = shown.current ? 1 - activeRef.current : activeRef.current
      pending.current = target
      shown.current = signature
      setDocs((prev) => (target === 0 ? [doc, prev[1]] : [prev[0], doc]))
    }, shown.current ? 220 : 0)
    return () => window.clearTimeout(timer)
  }, [html, signature, typing, issueMap])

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
