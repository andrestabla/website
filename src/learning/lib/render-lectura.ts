/**
 * Learning Builder · plantilla de la lectura.
 *
 * Una lectura no es un OVA: no se pasa de pantalla en pantalla, se lee de
 * corrido. Por eso su plantilla es un documento continuo —columna estrecha,
 * tipografía de lectura, tabla de contenido que acompaña y avance que mide lo
 * leído— y se imprime o se guarda en PDF tal cual.
 *
 * El contenido es el mismo del motor de bloques (portada, secciones, bloques),
 * y los bloques se pintan con el mismo `renderBlock`: lo que cambia es la
 * puesta en página. Cada sección conserva `data-screen` y su entrada en el
 * índice la clase `lb-nav__item`, que es lo que usa la revisión para llegar a
 * un comentario.
 */
import { coverMedia } from './common.js'
import { fontLinks } from './fonts.js'
import type { LbBlock, LbContent } from './blocks.js'
import type { LbDirectives } from './directives.js'
import { lecturaPrintCss } from './render-lectura-print.js'
import {
  ICON, blocksCss, brandVars, cleanTitle, escapeHtml, inline, isFigure, mediaTag, prose, renderBlock, widgetsScript,
  type LbRenderMeta, type LbRenderMode,
} from './render-ova.js'

/** Palabras de un bloque, para estimar el tiempo de lectura. */
function wordsOf(block: LbBlock): number {
  const parts = [block.text, block.caption, ...(block.items || []).flatMap((item) => [item.title, item.description, item.back, item.feedback])]
  return parts.reduce((total: number, part) => total + String(part || '').split(/\s+/).filter(Boolean).length, 0)
}

/** Minutos de lectura a unas 200 palabras por minuto, nunca menos de uno. */
export function readingMinutes(content: LbContent): number {
  const cover = content.cover || {}
  let words = String(cover.summary || '').split(/\s+/).filter(Boolean).length
  for (const lesson of content.lessons || []) for (const block of lesson.blocks) words += wordsOf(block)
  return Math.max(1, Math.round(words / 200))
}

/** Los bloques que piden más ancho que la columna de texto. */
const WIDE = new Set(['image', 'video', 'table', 'gallery', 'hotspots', 'compare', 'stats', 'flashcards', 'sorting', 'carousel', 'timeline', 'process', 'embed', 'reveal'])

function lecturaCss(): string {
  return `
html{scroll-behavior:smooth;scroll-padding-top:84px}
body{background:#fff;font-size:calc(var(--lb-size) + 1px);line-height:1.8}

/* Avance de la lectura */
.lc-progress{position:fixed;inset:0 0 auto 0;height:4px;z-index:40;background:transparent}
.lc-progress span{display:block;height:100%;width:0;background:var(--lb-stripe);transition:width .15s linear}

/* Franja superior */
.lc-bar{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:14px;padding:12px 22px;background:rgba(255,255,255,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--lb-line)}
.lc-bar__brand{display:flex;align-items:center;gap:10px;min-width:0;flex:none}
.lc-bar__brand img{max-height:28px;width:auto}
.lc-bar__client{font-size:.62em;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--lb-muted)}
.lc-bar__title{flex:1;min-width:0;font-family:var(--lb-heading);font-weight:700;font-size:.86em;color:var(--lb-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0;transition:opacity .25s}
.lc-bar.is-scrolled .lc-bar__title{opacity:1}
.lc-bar__pct{flex:none;font-size:.7em;font-weight:800;letter-spacing:.08em;color:var(--lb-muted)}
.lc-btn{flex:none;display:inline-flex;align-items:center;gap:8px;border:1px solid var(--lb-line);background:#fff;color:var(--lb-text);border-radius:999px;padding:8px 14px;font-size:.74em;font-weight:700;cursor:pointer;transition:background .2s,border-color .2s}
.lc-btn:hover{background:var(--lb-soft);border-color:color-mix(in srgb,var(--lb-accent) 40%,var(--lb-line))}
.lc-btn .lb-i{width:16px;height:16px}
.lc-menu{display:none}

/* Dos columnas: el índice acompaña, el texto manda */
.lc-wrap{display:grid;grid-template-columns:300px minmax(0,1fr);align-items:start;max-width:1240px;margin:0 auto}
.lb-nav{position:sticky;top:61px;max-height:calc(100vh - 61px);overflow-y:auto;padding:38px 14px 40px 26px}
.lc-toc__h{font-size:.66em;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:var(--lb-muted);margin:0 0 12px 14px}
.lb-nav__list{display:flex;flex-direction:column;border-left:2px solid var(--lb-line)}
.lb-nav__item{position:relative;display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;background:none;border:0;margin-left:-2px;border-left:2px solid transparent;padding:9px 8px 9px 14px;cursor:pointer;font-size:.8em;line-height:1.4;color:var(--lb-muted);transition:color .2s,border-color .2s}
.lb-nav__item:hover{color:var(--lb-text)}
.lb-nav__item.is-active{color:var(--lb-accent-dark);font-weight:700;border-left-color:var(--lb-accent)}
.lb-nav__n{flex:none;font-family:var(--lb-heading);font-weight:800;font-size:.86em;color:var(--lb-accent-ink);min-width:20px}
.lb-nav__label{flex:1;min-width:0}
.lb-status{flex:none;width:16px;height:16px;border-radius:999px;border:2px solid #c3cad5;display:grid;place-items:center;margin-top:2px;background:#fff;transition:all .25s}
.lb-status .lb-i{width:10px;height:10px;opacity:0;color:#fff;stroke-width:3.4}
.is-done>.lb-status{background:var(--lb-accent);border-color:var(--lb-accent)}
.is-done>.lb-status .lb-i{opacity:1}
.lb-nav__foot{margin:22px 0 0 14px;font-size:.68em;color:var(--lb-muted)}

/* La hoja */
.lc-doc{min-width:0;padding:0 40px 110px}
.lc-col{max-width:720px;margin:0 auto}

/* Encabezado del documento */
.lc-head{padding:64px 0 10px}
.lc-kicker{display:inline-flex;align-items:center;gap:10px;font-size:.68em;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:var(--lb-accent-ink)}
.lc-kicker::before{content:"";width:28px;height:3px;border-radius:3px;background:var(--lb-hl)}
.lc-head h1{font-size:clamp(2em,4vw,2.9em);font-weight:800;line-height:1.12;margin:18px 0 0;color:var(--lb-text)}
.lc-sub{font-size:1.18em;line-height:1.5;color:var(--lb-muted);margin:16px 0 0}
.lc-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;margin:26px 0 0;padding:14px 0;border-top:1px solid var(--lb-line);border-bottom:1px solid var(--lb-line);font-size:.78em;color:var(--lb-muted)}
.lc-meta span{display:inline-flex;align-items:center;gap:7px}
.lc-meta b{color:var(--lb-text)}
.lc-meta .lb-i{width:15px;height:15px;color:var(--lb-accent-ink)}
.lc-figure{margin:34px 0 0}
.lc-figure img{width:100%;max-height:420px;object-fit:cover;border-radius:calc(var(--lb-radius) + 6px)}
.lc-summary{margin:34px 0 0;font-size:1.1em;line-height:1.75;color:var(--lb-text)}
.lc-summary p:first-child::first-letter{float:left;font-family:var(--lb-heading);font-weight:800;font-size:3.3em;line-height:.82;padding:6px 10px 0 0;color:var(--lb-accent-ink)}
.lc-outcomes{margin:34px 0 0;background:var(--lb-tint);border-left:4px solid var(--lb-accent);border-radius:0 var(--lb-radius) var(--lb-radius) 0;padding:22px 26px}
.lc-outcomes h2{font-size:.7em;text-transform:uppercase;letter-spacing:.16em;color:var(--lb-accent-dark);margin-bottom:12px}
.lc-outcomes ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.lc-outcomes li{display:flex;gap:11px;align-items:flex-start;font-size:.95em;line-height:1.55}
.lc-outcomes li .lb-list__c{background:var(--lb-accent-ink);color:#fff;margin-top:3px}

/* Portada: lo primero que se ve, a todo el ancho y con los colores de la marca */
.lc-cover{position:relative;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);min-height:min(680px,calc(100vh - 61px));color:#fff;background:linear-gradient(150deg,var(--lb-accent-dark),var(--lb-accent-ink));overflow:hidden}
.lc-cover__text{display:flex;flex-direction:column;justify-content:space-between;gap:34px;padding:54px 48px 46px max(48px,calc((100vw - 1240px) / 2 + 26px));min-width:0}
.lc-plate{display:inline-flex;align-self:flex-start;align-items:center;background:#fff;border-radius:calc(var(--lb-radius) * .8);padding:10px 16px}
.lc-plate img{max-height:38px;max-width:220px;width:auto}
.lc-plate--name{background:none;padding:0;font-family:var(--lb-heading);font-weight:800;letter-spacing:.14em;text-transform:uppercase;font-size:.74em;color:#fff}
.lc-cover .lc-kicker{color:var(--lb-hl-on-dark)}
.lc-cover h1{font-size:clamp(2em,4.3vw,3.3em);font-weight:800;line-height:1.1;margin:18px 0 0;color:#fff;overflow-wrap:break-word}
.lc-cover .lc-sub{color:#fff;font-size:1.18em;line-height:1.5;margin:16px 0 0}
.lc-cover .lc-meta{border-color:rgba(255,255,255,.34);border-bottom:0;padding-bottom:0;margin:0;color:#fff}
.lc-cover .lc-meta b{color:#fff}
.lc-cover .lc-meta .lb-i{color:var(--lb-hl-on-dark)}
.lc-cover__art{position:relative;min-height:260px;overflow:hidden;clip-path:ellipse(100% 135% at 100% 42%);background:color-mix(in srgb,var(--lb-accent) 62%,#fff)}
.lc-cover__art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.lc-cover__art .lb-fig{object-fit:contain;padding:9% 7% 9% 14%;background:#fff}
.lc-cover.is-plain .lc-cover__art{background:linear-gradient(140deg,var(--lb-accent),color-mix(in srgb,var(--lb-accent) 55%,#fff))}
.lc-orb{position:absolute;border-radius:999px;pointer-events:none}
.lc-orb--1{width:76%;aspect-ratio:1;right:-16%;top:-12%;border:2px solid rgba(255,255,255,.55)}
.lc-orb--2{width:46%;aspect-ratio:1;right:16%;bottom:-10%;background:var(--lb-hl);opacity:.92}
.lc-orb--3{width:30%;aspect-ratio:1;left:24%;top:24%;background:rgba(255,255,255,.32)}
.lc-orb--4{width:26%;aspect-ratio:1;right:8%;top:30%;background-image:radial-gradient(#fff 2px,transparent 2.4px);background-size:14px 14px;border-radius:0;opacity:.85}

/* Presentación, al empezar a leer */
.lc-intro{padding:56px 0 0}
.lc-intro .lc-summary{margin-top:0}
.lc-intro:empty{display:none}
.lc-intro:empty+*+.lc-sec,.lc-intro:empty+.lc-sec{border-top:0;margin-top:0}

/* Contraportada */
.lc-back{position:relative;margin:0;padding:84px 40px 46px;color:#fff;background:linear-gradient(210deg,var(--lb-accent-dark),var(--lb-accent-ink));overflow:hidden}
.lc-back::before{content:"";position:absolute;right:-130px;bottom:-190px;width:460px;height:460px;border-radius:999px;border:2px solid rgba(255,255,255,.22)}
.lc-back::after{content:"";position:absolute;left:0;right:0;top:0;height:6px;background:var(--lb-stripe)}
.lc-back>*{position:relative;z-index:1}
.lc-back .lc-orb{display:none;position:absolute;z-index:0}
.lc-back .lc-orb--2{width:74mm;right:-18mm;bottom:38mm}
.lc-back .lc-orb--3{width:46mm;left:auto;right:44mm;top:auto;bottom:66mm}
.lc-back .lc-orb--4{width:52mm;right:14mm;top:auto;bottom:86mm;opacity:.5}
.lc-back__in{max-width:760px;margin:0 auto}
.lc-back .lc-kicker{color:var(--lb-hl-on-dark)}
.lc-back h2{font-size:1.9em;font-weight:800;line-height:1.18;margin:16px 0 0;color:#fff}
.lc-back__text{margin:18px 0 0;font-size:1.08em;line-height:1.65;color:#fff}
.lc-back__text p{margin:0 0 .8em}
.lc-back__take{margin:26px 0 0}
.lc-back__take h3{font-size:.7em;letter-spacing:.16em;text-transform:uppercase;color:var(--lb-hl-on-dark);margin:0 0 12px}
.lc-back__take ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.lc-back__take li{display:flex;gap:11px;align-items:flex-start;font-size:.95em;line-height:1.55}
.lc-back__take li .lb-i{flex:none;width:17px;height:17px;margin-top:.28em;color:var(--lb-hl-on-dark);stroke-width:3}
.lc-back__go{margin-top:28px}
.lc-back__foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px 28px;max-width:760px;margin:44px auto 0;padding-top:22px;border-top:1px solid rgba(255,255,255,.34);font-size:.78em;line-height:1.5}
.lc-back__foot p{margin:0;max-width:60ch}

/* Secciones */
.lc-sec{padding:58px 0 0;margin:58px 0 0;border-top:1px solid var(--lb-line)}
.lc-sec__head{display:flex;align-items:baseline;gap:16px;margin:0 0 6px}
.lc-sec__n{flex:none;font-family:var(--lb-heading);font-weight:800;font-size:2.5em;line-height:1;color:var(--lb-accent-ink)}
.lc-sec__t{font-size:clamp(1.5em,2.6vw,1.95em);font-weight:800;line-height:1.2;color:var(--lb-accent-dark)}
.lc-sec__k{font-size:.66em;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:var(--lb-muted);margin:0 0 10px}
.lc-lead{font-family:var(--lb-heading);font-weight:600;font-size:1.16em;line-height:1.5;color:var(--lb-text);margin:14px 0 0}
.lb-block{padding:calc(var(--lb-gap) * .5) 0}
.lb-block:first-of-type{padding-top:calc(var(--lb-gap) * .9)}
.lc-doc .lb-h2{font-size:1.32em;margin:.9em 0 .2em}
.lc-doc .lb-h3{margin-top:.6em}
:where(.lc-doc) .lb-prose{color:color-mix(in srgb,var(--lb-text) 90%,#fff)}
:where(.lc-doc) .lb-prose p{margin:0 0 1.15em}

/* Cierre */
.lc-end{margin:70px 0 0;text-align:center;padding:34px 24px;border-radius:calc(var(--lb-radius) + 6px);background:var(--lb-soft)}
.lc-end__badge{width:54px;height:54px;border-radius:999px;margin:0 auto;background:var(--lb-accent-ink);color:#fff;display:grid;place-items:center}
.lc-end__badge .lb-i{width:26px;height:26px;stroke-width:3}
.lc-end strong{display:block;font-family:var(--lb-heading);font-size:1.25em;margin:12px 0 4px}
.lc-end p{margin:0 0 16px;color:var(--lb-muted);font-size:.92em}
.lc-foot{margin:26px 0 0;text-align:center;font-size:.72em;color:var(--lb-muted)}

@media (min-width:1180px){
  .lb-block.lc-wide{margin-left:-56px;margin-right:-56px}
}
@media (max-width:980px){
  .lc-wrap{grid-template-columns:minmax(0,1fr)}
  .lc-menu{display:inline-flex}
  .lb-nav{position:fixed;inset:0 auto 0 0;top:0;width:320px;max-width:88vw;max-height:none;height:100vh;background:#fff;padding:74px 16px 30px 22px;transform:translateX(-100%);transition:transform .3s ease;z-index:35}
  .lb-nav.is-open{transform:none;box-shadow:0 0 40px rgba(15,23,42,.3)}
  .lc-doc{padding:0 22px 80px}
  .lc-head{padding-top:40px}
  .lc-cover{padding-top:0;grid-template-columns:minmax(0,1fr);min-height:0}
  .lc-cover__art{order:-1;min-height:0;height:min(58vw,300px);clip-path:ellipse(135% 100% at 72% 0)}
  .lc-cover__art .lb-fig{padding:5% 6% 9%}
  .lc-cover__text{padding:28px 22px 34px;gap:26px}
  .lc-back{padding:56px 22px 34px}
  .lc-bar__client{display:none}
  .lc-btn span{display:none}
}
`
}

/**
 * Lo que hace la página: mide lo leído, mantiene el índice al día y avisa al
 * LMS. Una sección cuenta como leída cuando su final entra en la ventana.
 */
function lecturaScript(mode: LbRenderMode, completion: LbDirectives['exports']['completion']): string {
  const scorm = mode === 'scorm'
  return `
(function(){
  var sections = Array.prototype.slice.call(document.querySelectorAll('.lb-screen'));
  var navItems = Array.prototype.slice.call(document.querySelectorAll('.lb-nav__item'));
  var nav = document.querySelector('.lb-nav');
  var bar = document.querySelector('.lc-bar');
  var fill = document.querySelector('.lc-progress span');
  var pct = document.querySelector('.lc-bar__pct');
  var visited = {};
  var checksTotal = document.querySelectorAll('.lb-check').length;
  var checksPassed = {};
  var completed = false;
  var current = -1;
  var ticking = false;

  function maybeComplete(){
    if (completed) return;
    var rule = ${JSON.stringify(completion)};
    var all = Object.keys(visited).length === sections.length;
    var ok = false;
    if (rule === 'immediate') ok = true;
    else if (rule === 'checks-passed') ok = checksTotal === 0 ? all : Object.keys(checksPassed).length >= checksTotal;
    else ok = all;
    if (!ok) return;
    completed = true;
    if (window.LBSCORM) window.LBSCORM.complete();
  }

  function measure(){
    ticking = false;
    var view = window.innerHeight;
    var total = document.documentElement.scrollHeight - view;
    var ratio = total > 0 ? Math.min(1, Math.max(0, window.scrollY / total)) : 1;
    if (fill) fill.style.width = Math.round(ratio * 100) + '%';
    if (pct) pct.textContent = Math.round(ratio * 100) + ' %';
    if (bar) bar.classList.toggle('is-scrolled', window.scrollY > 220);
    var active = 0;
    sections.forEach(function(section, i){
      var rect = section.getBoundingClientRect();
      if (rect.top <= 140) active = i;
      if (!visited[i] && rect.bottom <= view + 60) {
        visited[i] = true;
        if (navItems[i]) navItems[i].classList.add('is-done');
      }
    });
    if (active !== current) {
      current = active;
      navItems.forEach(function(item, i){ item.classList.toggle('is-active', i === active); });
      if (window.LBSCORM) window.LBSCORM.bookmark(String(active));
    }
    maybeComplete();
  }
  function schedule(){ if (!ticking) { ticking = true; window.requestAnimationFrame(measure); } }

  function go(index){
    var section = sections[index];
    if (!section) return;
    if (nav) nav.classList.remove('is-open');
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // En línea, el PDF lo compone el servidor: portada, contenido con páginas y folios.
  // Dentro de un campus o en un archivo suelto no hay servidor: se imprime con la misma hoja.
  var path = location.pathname.match(/^\\/ova\\/([^\\/]+)\\/?$/);
  var draft = /\\/api\\/learning\\/view$/.test(location.pathname) && location.search.match(/[?&]preview=([^&]+)/);
  var pdfUrl = path ? '/api/learning/pdf?public=' + path[1] : draft ? '/api/learning/pdf?id=' + draft[1] : '';
  var preparing = false;
  function unlazy(){ Array.prototype.forEach.call(document.images, function(img){ img.loading = 'eager'; }); }
  function download(button){
    if (!pdfUrl || !window.fetch) { unlazy(); window.print(); return; }
    if (preparing) return;
    preparing = true;
    var label = button.querySelector('span'), before = label ? label.textContent : '';
    if (label) label.textContent = 'Preparando el PDF…';
    button.setAttribute('aria-busy', 'true');
    fetch(pdfUrl, { credentials: 'same-origin' }).then(function(response){
      if (!response.ok || (response.headers.get('content-type') || '').indexOf('application/pdf') < 0) throw new Error('pdf');
      return response.blob();
    }).then(function(blob){
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = (document.title || 'lectura').replace(/[\\\\/:*?"<>|]+/g, ' ').trim() + '.pdf';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(function(){ URL.revokeObjectURL(link.href); }, 60000);
    }).catch(function(){ unlazy(); window.print(); }).then(function(){
      preparing = false; button.removeAttribute('aria-busy'); if (label) label.textContent = before;
    });
  }
  // Los acordeones se abren para el papel y vuelven a como estaban.
  var opened = [];
  window.addEventListener('beforeprint', function(){
    unlazy();
    opened = Array.prototype.filter.call(document.querySelectorAll('.lc-doc details:not([open])'), function(d){ d.open = true; return true; });
  });
  window.addEventListener('afterprint', function(){ opened.forEach(function(d){ d.open = false; }); opened = []; });
  window.addEventListener('load', function(){ setTimeout(unlazy, 2500); });

  window.__lbShow = function(index){ var section = sections[index]; if (section) section.scrollIntoView({ behavior: 'auto', block: 'start' }); };
  window.__lbAt = function(){ return current; };
  navItems.forEach(function(item, i){ item.addEventListener('click', function(){ go(i); }); });
  document.addEventListener('click', function(event){
    var target = event.target.closest('[data-go]');
    if (target) go(parseInt(target.getAttribute('data-go'), 10));
    if (event.target.closest('[data-nav-toggle]') && nav) nav.classList.toggle('is-open');
    var pdf = event.target.closest('[data-print]');
    if (pdf) download(pdf);
  });
  document.addEventListener('lb:pass', function(event){ checksPassed[event.detail.index] = true; maybeComplete(); });
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('load', schedule);

  ${scorm ? "var resume = window.LBSCORM ? window.LBSCORM.start() : ''; var at = resume ? parseInt(resume, 10) || 0 : 0; if (at > 0 && sections[at]) sections[at].scrollIntoView({ block: 'start' });" : ''}
  measure();
  ${scorm ? "window.addEventListener('beforeunload', function(){ if (window.LBSCORM) window.LBSCORM.finish(); });" : ''}
})();
`
}

const ICON_CLOCK = '<svg class="lb-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
const ICON_DOC = '<svg class="lb-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>'
const ICON_PRINT = '<svg class="lb-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9V3h10v6"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v7H7z"/></svg>'

function renderSection(content: LbContent, index: number, label: string): string {
  const lesson = content.lessons[index]
  const n = index + 1
  // «Continuar» pasa de pantalla en un OVA; en un documento corrido no hay a dónde.
  let body = lesson.blocks.filter((block) => block.type !== 'continue')
  // La frase que abre la sección sube a su cabecera, como entradilla.
  const lead = body[0]?.type === 'statement' && body[0].variant !== 'c' ? body[0] : null
  if (lead) body = body.slice(1)
  const rows = body
    .map((block, j) => {
      const inner = renderBlock(block, j)
      if (!inner) return ''
      return `<div class="lb-block lb-block--${escapeHtml(block.type)}${WIDE.has(block.type) ? ' lc-wide' : ''}" data-lb-anchor="block:${escapeHtml(block.id || '')}">${inner}</div>`
    })
    .join('')
  return `<section class="lb-screen lc-sec" data-screen="${n}" id="lb-screen-${n}" data-lb-anchor="lesson:${escapeHtml(lesson.id)}">
    ${lesson.kicker ? `<p class="lc-sec__k">${inline(lesson.kicker)}</p>` : ''}
    <div class="lc-sec__head"><span class="lc-sec__n" aria-hidden="true">${String(n).padStart(2, '0')}</span><h2 class="lc-sec__t">${inline(cleanTitle(lesson.title, label))}</h2></div>
    ${lead ? `<p class="lc-lead" data-lb-anchor="block:${escapeHtml(lead.id || '')}">${inline(lead.text)}</p>` : ''}
    ${rows}
  </section>`
}

export function renderLecturaHtml(options: {
  meta: LbRenderMeta
  content: LbContent
  directives: LbDirectives
  mode: LbRenderMode
}): string {
  const { meta, content, directives, mode } = options
  const lessons = content.lessons || []
  const label = directives.instructional.lessonLabel
  const cover = content.cover || {}
  const outcomes = cover.outcomes || []
  const docTitle = cover.title || meta.title
  const subtitle = cover.subtitle || meta.subtitle
  const kicker = cover.kicker || meta.course
  const minutes = readingMinutes(content)
  const scormShim = mode === 'scorm' ? '<script src="scorm-api.js"></script>' : ''
  const noindex = mode === 'public' ? '' : '<meta name="robots" content="noindex">'

  const nav = [
    `<button type="button" class="lb-nav__item is-active"><span class="lb-nav__label">Presentación</span><span class="lb-status">${ICON.check}</span></button>`,
    ...lessons.map(
      (lesson, i) =>
        `<button type="button" class="lb-nav__item"><span class="lb-nav__n">${String(i + 1).padStart(2, '0')}</span><span class="lb-nav__label">${escapeHtml(cleanTitle(lesson.title, label))}</span><span class="lb-status">${ICON.check}</span></button>`
    ),
  ].join('')

  const covers = content.covers !== false
  const brandMark = directives.graphic.logoUrl
    ? `<div class="lc-plate"><img src="${escapeHtml(directives.graphic.logoUrl)}" alt="${escapeHtml(meta.workspaceName)}"></div>`
    : `<div class="lc-plate lc-plate--name">${escapeHtml(meta.workspaceName)}</div>`
  const facts = `<div class="lc-meta">
        <span>${ICON_DOC}<b>Lectura</b></span>
        <span>${ICON_CLOCK}<b>${minutes} min</b> de lectura</span>
        ${lessons.length ? `<span><b>${lessons.length}</b> ${lessons.length === 1 ? 'sección' : 'secciones'}</span>` : ''}
        ${covers ? '' : `<span>${escapeHtml(meta.workspaceName)}</span>`}
      </div>`
  const titles = `${kicker ? `<div class="lc-kicker">${inline(kicker)}</div>` : ''}
      <h1>${inline(docTitle)}</h1>
      ${subtitle ? `<p class="lc-sub">${inline(subtitle)}</p>` : ''}`
  const opening = `${cover.summary ? `<div class="lb-prose lc-summary">${prose(cover.summary)}</div>` : ''}${outcomes.length
        ? `<div class="lc-outcomes"><h2>Lo que lograrás con esta lectura</h2><ul>${outcomes.map((outcome) => `<li><span class="lb-list__c">${ICON.check}</span><span>${inline(outcome)}</span></li>`).join('')}</ul></div>`
        : ''}`
  const art = coverMedia(cover)
  const plain = !art

  // La portada es la pantalla 0: la revisión y el índice cuentan con ella.
  const coverPage = covers
    ? `<header class="lb-screen lc-head lc-cover${plain ? ' is-plain' : ''}${isFigure(art?.url) ? ' is-figure' : ''}" data-screen="0" id="lb-screen-0" data-lb-anchor="cover">
  <div class="lc-cover__text">
    ${brandMark}
    <div>${titles}</div>
    ${facts}
  </div>
  <div class="lc-cover__art">${plain ? '<i class="lc-orb lc-orb--1"></i><i class="lc-orb lc-orb--2"></i><i class="lc-orb lc-orb--3"></i><i class="lc-orb lc-orb--4"></i>' : mediaTag(art)}</div>
</header>`
    : ''
  const head = covers
    ? `<div class="lc-intro" data-lb-anchor="cover">${opening}</div>`
    : `<header class="lb-screen lc-head" data-screen="0" id="lb-screen-0" data-lb-anchor="cover">
      ${titles}
      ${facts}
      ${plain ? '' : `<figure class="lc-figure">${mediaTag(art)}</figure>`}
      ${opening}
    </header>`
  const contents = lessons.length
    ? `<nav class="lc-contents" aria-hidden="true"><h2>Contenido</h2><ol>${lessons.map((lesson, i) => `<li><a href="#lb-screen-${i + 1}" tabindex="-1"><b>${String(i + 1).padStart(2, '0')}</b><span>${escapeHtml(cleanTitle(lesson.title, label))}</span><i data-page="lb-screen-${i + 1}"></i></a></li>`).join('')}</ol></nav>`
    : ''
  const footer = directives.graphic.footerText
  const ending = covers
    ? `<footer class="lc-back" data-lb-anchor="cover">
  <i class="lc-orb lc-orb--4"></i><i class="lc-orb lc-orb--2"></i><i class="lc-orb lc-orb--3"></i>
  <div class="lc-back__in">
    ${kicker ? `<div class="lc-kicker">${inline(kicker)}</div>` : ''}
    <h2>${inline(docTitle)}</h2>
    ${cover.closing ? `<div class="lc-back__text">${prose(cover.closing)}</div>` : ''}
    ${outcomes.length ? `<div class="lc-back__take"><h3>Lo que te llevas</h3><ul>${outcomes.slice(0, 5).map((outcome) => `<li>${ICON.check}<span>${inline(outcome)}</span></li>`).join('')}</ul></div>` : ''}
    <button type="button" class="lc-btn lc-back__go" data-go="0">Volver al inicio</button>
  </div>
  <div class="lc-back__foot">${brandMark}${footer ? `<p>${escapeHtml(footer)}</p>` : ''}</div>
</footer>`
    : ''

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(docTitle)}</title>
${noindex}
${fontLinks(directives)}
<meta name="description" content="${escapeHtml(cover.summary || meta.subtitle || '')}">
<style>${brandVars(directives)}${blocksCss()}${lecturaCss()}${lecturaPrintCss(directives, { title: docTitle, right: meta.workspaceName, left: directives.graphic.footerText || kicker || '' })}</style>
</head>
<body>
<div class="lc-progress" aria-hidden="true"><span></span></div>
<div class="lc-bar">
  <button type="button" class="lc-btn lc-menu" data-nav-toggle aria-label="Mostrar u ocultar el contenido">${ICON.menu}</button>
  <div class="lc-bar__brand">
    ${directives.graphic.logoUrl ? `<img src="${escapeHtml(directives.graphic.logoUrl)}" alt="${escapeHtml(meta.workspaceName)}">` : ''}
    <span class="lc-bar__client">${escapeHtml(meta.workspaceName)}</span>
  </div>
  <div class="lc-bar__title">${escapeHtml(docTitle)}</div>
  <span class="lc-bar__pct" aria-label="Avance de la lectura">0 %</span>
  <button type="button" class="lc-btn" data-print aria-label="Descargar la lectura en PDF">${ICON_PRINT}<span>Descargar PDF</span></button>
</div>
${coverPage}
<div class="lc-wrap">
  <nav class="lb-nav" aria-label="Contenido de la lectura">
    <div class="lc-toc__h">Contenido</div>
    <div class="lb-nav__list">${nav}</div>
    ${directives.graphic.footerText ? `<div class="lb-nav__foot">${escapeHtml(directives.graphic.footerText)}</div>` : ''}
  </nav>
  <main class="lc-doc"><article class="lc-col">
    ${head}
    ${contents}
    ${lessons.map((_, i) => renderSection(content, i, label)).join('')}
    ${covers ? '' : `<div class="lc-end">
      <div class="lc-end__badge">${ICON.check}</div>
      <strong>Terminaste la lectura</strong>
      <p>Puedes volver a cualquier sección desde el contenido.</p>
      <button type="button" class="lc-btn" data-go="0">Volver al inicio</button>
    </div>
    ${footer ? `<div class="lc-foot">${escapeHtml(footer)}</div>` : ''}`}
  </article></main>
</div>
${ending}
${scormShim}
<script>${widgetsScript()}</script>
<script>${lecturaScript(mode, directives.exports.completion)}</script>
</body>
</html>`
}
