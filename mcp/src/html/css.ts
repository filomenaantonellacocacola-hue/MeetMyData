// T18 · Hoja de estilo del HTML final: variables CSS del estilo (las mismas que la guía de estilo) + diseño del plano.
import { readableOn, alpha } from '../../../src/render/color';
import { cssVars } from '../../../src/export/styleGuide';
import type { StyleTokens } from '../../../src/types/style';

/** Ancho de ventana desde el que se replica el plano; por debajo se apila en orden de lectura. */
export function planMinWidth(canvasW: number): number {
  return Math.round(Math.max(Math.min(canvasW, 700), canvasW * 0.72));
}

export function pageCss(t: StyleTokens, canvasW: number, fontFaces: string): string {
  const p = t.palette;
  const bw = t.shape.borderWidth;
  const rad = t.shape.radius;
  const stackMax = planMinWidth(canvasW) - 1;
  const u = (n: number) => `calc(var(--u)*${n})`;
  const vars = cssVars(t)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
  return `${fontFaces}
:root{${vars};--on-primary:${readableOn(p.primary)};--grid:${alpha(p.text, t.mode === 'dark' ? 0.16 : 0.12)};--u:1px;color-scheme:${t.mode}}
@supports (width:1cqw){.stage{--u:calc(100cqw/${canvasW})}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:var(--bg);color:var(--text);font-family:var(--font-body);font-size:var(--base-size)}
a{color:inherit}
:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.skip{position:absolute;left:-999px;top:0;background:var(--primary);color:var(--on-primary);padding:8px 12px;z-index:60}
.skip:focus{left:8px;top:8px}
main{flex:1;width:100%;padding:14px 12px}
.page[hidden]{display:none}
.stage{position:relative;width:100%;max-width:${Math.round(canvasW * 1.4)}px;margin:0 auto;container-type:inline-size;aspect-ratio:var(--ar)}
.el{position:absolute;left:var(--x);top:var(--y);width:var(--w);height:var(--h);overflow:hidden;display:flex;flex-direction:column;min-width:0;min-height:0}
.el.lk{cursor:pointer}
.el.lk:hover{filter:brightness(${t.mode === 'dark' ? '1.12' : '0.97'})}
.ct{flex:none;display:flex;align-items:center;font-family:var(--font-heading);font-weight:var(--heading-weight);text-transform:var(--label-transform);letter-spacing:var(--letter-spacing)}
.ct span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.cb{flex:1;min-height:0;min-width:0;position:relative}
.cb>svg,.ghost>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.ch text{font-family:var(--font-body)}
.ch [font-family="var(--font-number)"]{font-family:var(--font-number)}
.ghost{position:absolute;inset:0;opacity:.22;pointer-events:none}
.empty{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;color:var(--text-muted);padding:4px}
.empty small{font-size:.85em;opacity:.8}
.hg .hl,.hg .hp{opacity:0;transition:opacity .08s}
.hg:hover .hl,.hg:hover .hp{opacity:1}
.sl{transition:opacity .12s}
.sl:hover{opacity:.8}
.dot:hover{stroke-width:2.5}
.kpi{position:absolute;inset:0;display:flex;align-items:center;gap:${u(8)}}
.kmain{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:${u(6)}}
.kv{line-height:1.12;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text)}
.kd{display:flex;align-items:center;gap:${u(5)};white-space:nowrap;overflow:hidden}
.kd b{font-weight:600}
.kd span{font-size:.92em;overflow:hidden;text-overflow:ellipsis}
.ksp{flex:none;position:relative}
.ksp svg{position:absolute;inset:0;width:100%;height:100%}
.k-table .cb{display:flex;flex-direction:column}
.tw{flex:1;min-height:0;overflow:auto}
.tb{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.tb th{position:sticky;top:0;z-index:1;background:var(--surface-alt);text-align:left;font-family:var(--font-heading);font-weight:var(--heading-weight);text-transform:var(--label-transform);letter-spacing:var(--letter-spacing);padding:${u(t.layout.density === 'compact' ? 4 : 7)} ${u(10)};white-space:nowrap;cursor:pointer;user-select:none;border-bottom:${u(Math.max(1, bw))} solid var(--border)}
.tb th span{display:inline-block;max-width:${u(220)};overflow:hidden;text-overflow:ellipsis;vertical-align:bottom}
.tb th[aria-sort=ascending]::after{content:" ▲";font-size:.7em}
.tb th[aria-sort=descending]::after{content:" ▼";font-size:.7em}
.tb td{padding:${u(t.layout.density === 'compact' ? 3 : 6)} ${u(10)};border-top:1px solid var(--grid);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:${u(280)}}
.tb .num{text-align:right;font-family:var(--font-number)}
.tb tbody tr:hover td{background:${alpha(p.primary, 0.1)}}
.tb tr[hidden]{display:none}
.tn{flex:none;color:var(--text-muted);padding-top:${u(4)}}
.k-header .cb,.k-ctl .cb,.k-nav .cb{display:flex;align-items:center}
.hd{width:100%;display:flex;align-items:center;min-width:0}
.ht{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nav{display:flex;gap:${u(4)};width:100%;min-width:0}
.nav.h{align-items:center;overflow:hidden}
.nav.v{flex-direction:column;align-items:stretch;align-self:flex-start}
.tab{padding:${u(7)} ${u(14)};border-radius:${u(Math.max(0, rad * 0.7))};color:var(--text-muted);text-decoration:none;white-space:nowrap;font-family:var(--font-heading);font-weight:500;border:${u(bw > 0 ? Math.min(bw, 2) : 0)} solid transparent}
a.tab:hover{background:${alpha(p.primary, 0.12)};color:var(--text)}
.tab.on{background:var(--primary);color:var(--on-primary)}
.fc{display:flex;align-items:center;gap:${u(8)};width:100%;min-width:0}
.fl{color:var(--text-muted);white-space:nowrap;font-family:var(--font-heading);text-transform:var(--label-transform);letter-spacing:var(--letter-spacing)}
select,input[type=date],input[type=search]{font:inherit;color:var(--text);background:var(--surface-alt);border:${u(Math.max(1, bw))} solid var(--border);border-radius:${u(Math.max(0, rad * 0.6))};padding:${u(6)} ${u(8)};min-width:0;flex:1}
select:disabled,input:disabled{opacity:.6}
.fd input{flex:1}
.fs{color:var(--text-muted)}
.lg{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:${u(6)};width:100%;overflow:hidden}
.lg.hz{flex-direction:row;flex-wrap:wrap}
.lg li{display:flex;align-items:center;gap:${u(7)};white-space:nowrap}
.lg i{width:${u(10)};height:${u(10)};border-radius:${u(2)};flex:none}
.btn{display:flex;align-items:center;justify-content:center;width:100%;height:100%;text-decoration:none;font-family:var(--font-heading);font-weight:600;white-space:nowrap;overflow:hidden}
.sb{display:flex;align-items:center;gap:${u(8)};width:100%;color:var(--text-muted)}
.sb svg{width:${u(16)};height:${u(16)};flex:none}
.sb input{background:transparent;border:0;padding:0;outline:none}
.k-text{overflow:hidden}
.k-text span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:inherit;overflow:hidden;line-height:1.3;white-space:pre-wrap}
.k-image img{width:100%;height:100%;object-fit:contain;display:block}
.k-image{background:none;border:0}
.k-line{overflow:visible}
.foot{padding:14px 12px 22px;text-align:center;color:var(--text-muted);font-size:12px}
.foot small{display:block;margin-top:4px;opacity:.85}
#tip{position:fixed;z-index:80;left:0;top:0;pointer-events:none;background:var(--text);color:var(--bg);padding:6px 10px;border-radius:6px;font-size:12px;line-height:1.35;max-width:300px;white-space:pre-line;box-shadow:0 4px 14px rgba(0,0,0,.28);opacity:0;transition:opacity .08s}
#tip.on{opacity:1}
#tip b{display:block;font-weight:700}
.warn{margin:8px auto 0;max-width:900px;padding:6px 12px;border-radius:6px;background:${alpha(p.warning, 0.18)};border:1px solid ${p.warning};font-size:12px;text-align:center}
@media (max-width:${stackMax}px){
  main{padding:10px 10px}
  .stage{aspect-ratio:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:${t.layout.gap}px;container-type:normal;--u:1px;max-width:900px}
  .el{position:relative;left:auto;top:auto;width:auto;height:auto;transform:none!important;grid-column:1/-1;order:var(--o,0)}
  .k-kpi{grid-column:span 1;height:132px}
  .k-chart{height:290px}
  .k-table{height:360px}
  .k-ctl{height:60px}
  .k-nav{height:54px}
  .k-nav .nav.v{flex-direction:row;overflow-x:auto;align-self:center}
  .k-nav .nav{overflow-x:auto}
  .k-header{height:64px}
  .k-text{height:auto;min-height:32px}
  .k-text span{-webkit-line-clamp:unset}
  .k-image{height:140px}
  .k-shape{height:auto;min-height:0}
  .k-shape:not(:has(.ct)),.k-line{display:none}
}
@media (max-width:420px){.k-kpi{height:118px}}
`;
}
