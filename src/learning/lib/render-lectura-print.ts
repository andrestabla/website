/**
 * Learning Builder · la lectura en papel (y en PDF).
 *
 * El PDF no es la página impresa a secas: es una publicación. Portada y
 * contraportada a sangre, tabla de contenido, cabecera y folio en cada hoja,
 * cada sección en página nueva y todo lo que en pantalla se abre con un clic
 * —pestañas, pasos, tarjetas, acordeones— desplegado, porque en papel no hay
 * dónde pulsar. La misma hoja sirve al PDF del servidor (api/learning/pdf.ts)
 * y al «Imprimir» del navegador.
 */
import type { LbDirectives } from './directives.js'
import { safeColors } from './contrast.js'

/** Un texto dentro de `content:"…"`, sin que pueda cerrar la cadena ni la hoja. */
function cssText(value: string, max = 90): string {
  const clean = String(value || '').replace(/[*_]{1,2}/g, '').replace(/\s+/g, ' ').trim()
  const short = clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean
  return `"${short.replace(/[\\"<>]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`
}

export function lecturaPrintCss(directives: LbDirectives, running: { title: string; left: string; right: string }): string {
  const c = safeColors(directives.graphic)
  const font = directives.graphic.bodyFont.replace(/[;{}<>]/g, '')
  const small = `font-family:${font};font-size:8pt;color:${c.muted}`
  return `
.lc-contents{display:none}
@page{size:A4;margin:25mm 21mm 23mm;
  @top-left{content:${cssText(running.title)};${small};font-weight:700;vertical-align:bottom;padding-bottom:5mm;width:70%;text-align:left}
  @top-right{content:${cssText(running.right, 40)};${small};vertical-align:bottom;padding-bottom:5mm;text-align:right}
  @bottom-left{content:${cssText(running.left)};${small};vertical-align:top;padding-top:5mm;width:80%;text-align:left}
  @bottom-right{content:counter(page);${small};color:${c.accentInk};font-weight:700;font-size:9pt;vertical-align:top;padding-top:5mm;text-align:right}
}
@page cubierta{margin:0;
  @top-left{content:none}
  @top-right{content:none}
  @bottom-left{content:none}
  @bottom-right{content:none}
}
@media print{
  *,*::before,*::after{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;animation:none !important;transition:none !important;box-shadow:none !important}
  html{scroll-behavior:auto}
  body{font-size:10.6pt;line-height:1.62;background:#fff;orphans:3;widows:3}
  .lc-progress,.lc-bar,.lb-nav,.lc-back__go,.lb-check__foot,.lb-process__arrow,.lb-process__rail,.lb-sorting__foot,.lb-sorting__hint,.lb-tabs__bar,.lb-hotspots__hint,.lb-carousel__bar,.lb-carousel__hint,.lb-card__hint,.lb-reveal__face small,.lb-scenario__retry,.lb-accordion__sign,.lb-tf__score{display:none !important}
  .lc-wrap{display:block;max-width:none}
  .lc-doc{padding:0}
  .lc-col{max-width:none}
  .lb-block.lc-wide{margin-left:0;margin-right:0}

  /* Portada y contraportada, a sangre */
  .lc-cover,.lc-back{page:cubierta;width:210mm;height:297mm;min-height:0;max-width:none;margin:0;overflow:hidden;break-inside:avoid}
  .lc-cover{display:flex;flex-direction:column;break-after:page}
  .lc-cover__art{order:-1;flex:none;height:132mm;min-height:0;clip-path:ellipse(135% 100% at 72% 0)}
  .lc-cover__text{flex:1;padding:14mm 22mm 18mm;justify-content:space-between}
  .lc-cover__text h1{font-size:30pt;line-height:1.12}
  .lc-cover .lc-sub{font-size:13.5pt}
  .lc-cover.is-plain .lc-cover__art{height:96mm}
  .lc-back{break-before:page;display:flex;flex-direction:column;padding:34mm 26mm 20mm}
  .lc-back__in{flex:1;max-width:none;text-align:left;margin:0}
  .lc-back h2{font-size:22pt}
  .lc-back__foot{width:100%;max-width:none;margin:0}
  .lc-back .lc-orb{display:block}

  /* Presentación y contenido */
  .lc-intro{padding-top:0}
  .lc-summary{margin-top:0;font-size:12pt}
  .lc-contents{display:block;margin:9mm 0 0;break-inside:avoid}
  .lc-contents h2{font-size:8.5pt;letter-spacing:.18em;text-transform:uppercase;color:var(--lb-muted);margin:0 0 4mm}
  .lc-contents ol{list-style:none;margin:0;padding:0}
  .lc-contents a{display:flex;align-items:baseline;gap:5mm;padding:2.2mm 0;border-bottom:1px solid var(--lb-line);color:var(--lb-text);text-decoration:none;font-family:var(--lb-heading);font-weight:600;font-size:11pt;line-height:1.35}
  .lc-contents a>b{flex:none;width:9mm;color:var(--lb-accent-ink);font-weight:800}
  .lc-contents a>span{flex:1}
  .lc-contents a>i{flex:none;font-style:normal;color:var(--lb-muted);font-size:10pt}

  /* Cada sección abre página */
  .lc-sec{break-before:page;padding:0;margin:0;border:0}
  .lc-sec__head{align-items:flex-start;gap:6mm;padding-bottom:5mm;margin-bottom:5mm;position:relative}
  .lc-sec__head::after{content:"";position:absolute;left:0;bottom:0;width:46mm;height:1.1mm;border-radius:1mm;background:var(--lb-stripe)}
  .lc-sec__n{font-size:30pt}
  .lc-sec__t{font-size:20pt}
  .lc-lead{font-size:12.5pt}
  .lc-sec__head,.lc-sec__k,.lc-lead,.lb-h2,.lb-h3,h4{break-after:avoid;break-inside:avoid}
  .lb-block{padding:2.4mm 0}
  .lb-block--heading{break-after:avoid}

  /* Lo que no se parte entre dos hojas */
  .lb-figure,.lc-outcomes,.lb-note,.lb-bandnote,.lb-quote,.lb-statement,.lb-card,.lb-option,.lb-check,.lb-objs li,.lb-process--cards li,.lb-timeline li,.lb-list li,.lb-stats__cell,.lb-compare__col,.lb-links__row,.lb-tf__row,.lb-reveal__card,.lb-hotspots__frame,.lb-hotspots__panel,.lb-gallery figure,.lb-tabs__panel,.lb-process__panel,.lb-carousel__slide,.lb-reveal,.lb-scenario,.lb-tf,.lb-sorting,tr{break-inside:avoid}
  thead{display:table-header-group}
  .lb-tablewrap{overflow:visible}
  .lb-figure__frame img,.lb-hotspots__frame img{max-height:90mm;object-fit:contain;margin:0 auto}
  .lb-figure--aside{grid-template-columns:minmax(0,1.35fr) minmax(0,.8fr);gap:8mm}

  /* Recuadros y tarjetas: filete en vez de sombra */
  .lb-check,.lb-tabs,.lb-process,.lb-sorting,.lb-scenario,.lb-reveal,.lb-tf,.lb-objs li,.lb-process--cards li,.lb-stats__cell,.lb-compare__col,.lb-figure__frame,.lb-tablewrap,.lb-hotspots__panel{border:1px solid var(--lb-line)}
  .lb-stats__cell{border-top:4px solid var(--lb-accent)}
  .lb-note--case{transform:none}
  .lb-process--cards{gap:2.4mm}
  .lb-process--cards li,.lb-objs li{padding:3mm 4.5mm}
  .lb-note,.lb-bandnote{padding:4.5mm 5.5mm}

  /* Lo que en pantalla se abre, aquí sale abierto */
  .lb-tabs{border:0;background:none;overflow:visible;display:grid;gap:3mm}
  .lb-tabs__panel,.lb-process__panel{display:block !important}
  .lb-tabs__panel{border:1px solid var(--lb-line);border-left:1.2mm solid var(--lb-accent);border-radius:0 var(--lb-radius) var(--lb-radius) 0;padding:5mm 6mm}
  .lb-tabs__panel::before{content:attr(data-title);display:block;font-family:var(--lb-heading);font-weight:800;color:var(--lb-accent-dark);margin:0 0 2mm}
  .lb-process{padding:6mm;overflow:visible;box-decoration-break:clone;-webkit-box-decoration-break:clone}
  .lb-process__stage{display:block}
  .lb-process__panel{text-align:left;padding:0 0 4mm;margin:0 0 4mm;border-bottom:1px solid var(--lb-line)}
  .lb-process__panel:last-child{border:0;margin:0;padding:0}
  .lb-process__panel h4{font-size:1.1em;margin:1mm 0 2mm}
  .lb-process__media{margin-left:0;max-height:60mm}
  .lb-accordion__item summary{padding:3mm 0 1.5mm}
  .lb-accordion__item::details-content{content-visibility:visible;display:block;height:auto}
  .lb-cards{grid-template-columns:repeat(2,minmax(0,1fr));gap:4mm}
  .lb-card{display:flex;flex-direction:column;min-height:0;perspective:none;border:1px solid var(--lb-line);border-radius:var(--lb-radius);overflow:hidden;text-align:left}
  .lb-card__face{position:static;transform:none !important;backface-visibility:visible;-webkit-backface-visibility:visible;border-radius:0;padding:4mm 5mm;align-items:flex-start;justify-content:flex-start}
  .lb-card__face--front{border-top-width:1mm}
  .lb-card__face--back{flex:1;background:var(--lb-tint);color:var(--lb-text);font-size:.95em}
  .lb-reveal__card{min-height:0}
  .lb-reveal__face{position:static;transform:none !important;backface-visibility:visible}
  .lb-reveal__face--a{display:none}
  .lb-carousel__slide{display:block !important;margin-bottom:3mm;border:1px solid var(--lb-line)}
  .lb-carousel--band{color:var(--lb-text);background:none;padding:0}
  .lb-carousel--band .lb-carousel__slide{background:var(--lb-tint);border-color:var(--lb-line)}
  .lb-carousel--band .lb-carousel__slide h4{color:var(--lb-accent-dark)}
  .lb-carousel--band .lb-carousel__slide .lb-prose,.lb-carousel--band .lb-carousel__slide .lb-prose strong{color:var(--lb-text)}
  .lb-hotspots__panel[hidden]{display:flex !important}
  .lb-hotspots__pin::after{display:none}
  .lb-fillin .lb-input,.lb-match__select{border:0;border-bottom:1px solid var(--lb-muted);border-radius:0;background:none;color:transparent;appearance:none}
  .lb-input::placeholder{color:transparent}
  .lb-pile__drop{min-height:18mm}
  .lb-video iframe,.lb-video video,.lb-embed iframe,.lb-audio audio{display:none}
  .lb-video .lb-figure__frame,.lb-embed__frame{aspect-ratio:auto;background:var(--lb-tint);padding:5mm 6mm}
  .lb-video .lb-figure__frame::before{content:"Video disponible en la versión en línea de esta lectura.";font-weight:700}
  .lb-embed__frame::before{content:"Contenido interactivo disponible en la versión en línea de esta lectura.";font-weight:700}
  .lb-audio__title::after{content:" · disponible en la versión en línea";font-weight:400}
}
`
}
