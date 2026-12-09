// T18 · Programa que corre DENTRO del HTML final (navegador, sin red). Se empaqueta aparte (mcp/build.mjs) y se pega en el .html.
// Páginas con #hash, filtros que recalculan con el mismo motor de consultas, ordenar tablas, buscar, tooltips y
// redibujo a la medida en pantallas angostas.
import type { FilterSpec } from '../../data/query';
import type { Cell, Table } from '../../data/types';
import { computeEl } from '../compute';
import type { ElModel, EncodedSource, HtmlModel } from '../model';
import { renderBody } from '../render';

const model: HtmlModel = JSON.parse(document.getElementById('mmd-data')!.textContent || '{}');
const lang = model.lang;
const T = model.tokens;
const $ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document): E | null => root.querySelector<E>(sel);
const $$ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document): E[] => Array.from(root.querySelectorAll<E>(sel));

// ---------------------------------------------------------------- datos incrustados

function decode(s: EncodedSource): Table {
  const rows: Cell[][] = s.rows.map((r) => r.map((v, i) => (s.dict[i] && typeof v === 'number' ? s.dict[i]![v] : v)));
  return { kind: 'csv', columns: s.columns, rows, totalRows: rows.length };
}
const tables = new Map<string, Table>();
if (model.sources) for (const [id, s] of Object.entries(model.sources)) tables.set(id, decode(s));

const pages = new Map(model.pages.map((p) => [p.id, p]));
const els = new Map<string, { el: ElModel; pageId: string }>();
for (const p of model.pages) for (const e of p.els) els.set(e.id, { el: e, pageId: p.id });

// ---------------------------------------------------------------- filtros

interface FState {
  sel?: string;
  min?: string;
  max?: string;
}
const fstate = new Map<string, FState>();
const ctls = new Map<string, { sourceId: string; field: string; type: 'select' | 'range'; min?: string; max?: string }>();
for (const { el } of els.values()) if (el.ctl) ctls.set(el.ctl.key, { sourceId: el.ctl.sourceId, field: el.ctl.field, type: el.ctl.type, min: el.ctl.min, max: el.ctl.max });

function extraFor(sourceId: string): FilterSpec[] {
  const out: FilterSpec[] = [];
  for (const [key, st] of fstate) {
    const c = ctls.get(key);
    if (!c || c.sourceId !== sourceId) continue;
    if (c.type === 'select' && st.sel) out.push({ field: c.field, op: '=', value: st.sel });
    if (c.type === 'range') {
      if (st.min && st.min !== c.min) out.push({ field: c.field, op: '>=', value: st.min });
      if (st.max && st.max !== c.max) out.push({ field: c.field, op: '<=', value: st.max });
    }
  }
  return out;
}

const active = (): boolean => Array.from(fstate.values()).some((s) => s.sel || s.min || s.max);

// ---------------------------------------------------------------- dibujo de cada elemento

const KEEP = new Set(['filter-dropdown', 'filter-date', 'search', 'header', 'tabs', 'sidebar', 'button']);
const mq = window.matchMedia(`(max-width:${model.canvas.w ? stackMax() : 899}px)`);

function stackMax(): number {
  const w = model.canvas.w;
  return Math.round(Math.max(Math.min(w, 700), w * 0.72)) - 1;
}

const dirty = new Set<string>(); // páginas con datos por recalcular
const searchText = { v: '' };

function nodeOf(id: string): HTMLElement | null {
  return document.getElementById('e-' + id);
}

function paintEl(el: ElModel, pageId: string, force: boolean): void {
  if (KEEP.has(el.type)) return;
  const node = nodeOf(el.id);
  const cb = node && $('.cb', node);
  if (!node || !cb) return;
  const stack = mq.matches;
  let bw: number;
  let bh: number;
  if (stack) {
    bw = cb.clientWidth;
    bh = cb.clientHeight;
  } else {
    bw = Number(node.dataset.bw) || cb.clientWidth;
    bh = Number(node.dataset.bh) || cb.clientHeight;
  }
  if (bw <= 0 || bh <= 0) return;
  const key = `${Math.round(bw)}x${Math.round(bh)}`;
  if (!force && node.dataset.rk === key) return;
  node.dataset.rk = key;
  cb.innerHTML = renderBody(el, T, lang, bw, bh, model, pageId);
  if (el.type === 'table') applySearch(cb);
}

function recompute(pageId: string): void {
  const p = pages.get(pageId);
  if (!p) return;
  for (const e of p.els) {
    if (!e.bind) continue;
    const table = tables.get(e.bind.sourceId);
    if (table) computeEl(e, table, extraFor(e.bind.sourceId), lang);
  }
}

function refreshPage(pageId: string, force = false): void {
  const p = pages.get(pageId);
  if (!p) return;
  const redo = dirty.has(pageId);
  if (redo) {
    recompute(pageId);
    dirty.delete(pageId);
  }
  for (const e of p.els) paintEl(e, pageId, force || redo);
}

function currentPage(): string {
  const sec = $('.page:not([hidden])');
  return sec?.getAttribute('data-page') ?? model.pages[0].id;
}

// ---------------------------------------------------------------- páginas

function showPage(id: string, fromUser = false): void {
  const target = pages.has(id) ? id : model.pages[0].id;
  let changed = false;
  for (const sec of $$('.page')) {
    const on = sec.getAttribute('data-page') === target;
    if (sec.hidden === on) changed = true;
    sec.hidden = !on;
  }
  const pg = pages.get(target)!;
  document.title = model.pages.length > 1 ? `${pg.name} · ${model.name}` : model.name;
  refreshPage(target);
  if (changed && fromUser) window.scrollTo(0, 0);
}

window.addEventListener('hashchange', () => showPage(location.hash.slice(1), true));
document.addEventListener('click', (ev) => {
  const t = ev.target as Element;
  const go = t.closest('[data-link]') as HTMLElement | null;
  if (go && !t.closest('a,select,input,button')) location.hash = go.dataset.link ?? '';
});
document.addEventListener('keydown', (ev) => {
  const t = ev.target as HTMLElement;
  if ((ev.key === 'Enter' || ev.key === ' ') && t.matches?.('[data-link]')) {
    ev.preventDefault();
    location.hash = t.dataset.link ?? '';
  }
  if ((ev.key === 'Enter' || ev.key === ' ') && t.matches?.('.tb th')) {
    ev.preventDefault();
    sortBy(t as HTMLTableCellElement);
  }
});

// ---------------------------------------------------------------- filtros: eventos

function onFilter(input: HTMLInputElement | HTMLSelectElement): void {
  const key = input.dataset.f;
  if (!key) return;
  const st = fstate.get(key) ?? {};
  if (input instanceof HTMLSelectElement) st.sel = input.value;
  else if (input.dataset.r === 'min') st.min = input.value;
  else st.max = input.value;
  fstate.set(key, st);
  // los demás controles del mismo filtro (en otras páginas) muestran lo mismo
  for (const other of $$<HTMLInputElement | HTMLSelectElement>('[data-f]')) {
    if (other === input || other.dataset.f !== key) continue;
    if (other instanceof HTMLSelectElement) other.value = st.sel ?? '';
    else other.value = (other.dataset.r === 'min' ? st.min : st.max) ?? '';
  }
  for (const id of pages.keys()) dirty.add(id);
  refreshPage(currentPage());
}
document.addEventListener('change', (ev) => {
  const t = ev.target as HTMLInputElement | HTMLSelectElement;
  if (t?.matches?.('[data-f]')) onFilter(t);
});

// ---------------------------------------------------------------- tablas: ordenar y buscar

const sortState = new Map<string, { c: number; dir: 1 | -1 }>();

function sortBy(th: HTMLTableCellElement): void {
  const table = th.closest('table');
  const host = th.closest<HTMLElement>('.el');
  if (!table || !host) return;
  const c = Number(th.dataset.c);
  const prev = sortState.get(host.dataset.id ?? '');
  const dir: 1 | -1 = prev && prev.c === c && prev.dir === 1 ? -1 : 1;
  sortState.set(host.dataset.id ?? '', { c, dir });
  const tb = table.tBodies[0];
  const rows = Array.from(tb.rows);
  const numeric = th.classList.contains('num');
  const val = (r: HTMLTableRowElement): string | number => {
    const v = r.cells[c]?.dataset.v ?? r.cells[c]?.textContent ?? '';
    return numeric ? (v === '' ? -Infinity : Number(v)) : v;
  };
  rows.sort((a, b) => {
    const x = val(a);
    const y = val(b);
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), lang, { numeric: true })) * dir;
  });
  for (const r of rows) tb.appendChild(r);
  for (const h of Array.from(table.tHead!.rows[0].cells)) h.removeAttribute('aria-sort');
  th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
}
document.addEventListener('click', (ev) => {
  const th = (ev.target as Element).closest('.tb th') as HTMLTableCellElement | null;
  if (th) sortBy(th);
});

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function applySearch(root: ParentNode): void {
  const q = norm(searchText.v.trim());
  for (const tr of $$<HTMLTableRowElement>('tbody tr', root)) tr.hidden = !!q && !norm(tr.textContent ?? '').includes(q);
}
document.addEventListener('input', (ev) => {
  const t = ev.target as HTMLInputElement;
  if (!t?.matches?.('[data-search]')) return;
  searchText.v = t.value;
  for (const input of $$<HTMLInputElement>('[data-search]')) if (input !== t) input.value = t.value;
  applySearch(document);
});

// ---------------------------------------------------------------- tooltips

const tip = $('#tip')!;
function showTip(target: Element, x: number, y: number): void {
  const text = target.getAttribute('data-tip') ?? '';
  if (!text) return hideTip();
  const [head, ...rest] = text.split('\n');
  tip.textContent = '';
  if (rest.length) {
    const b = document.createElement('b');
    b.textContent = head;
    tip.appendChild(b);
    tip.appendChild(document.createTextNode(rest.join('\n')));
  } else tip.textContent = head;
  tip.classList.add('on');
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  tip.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, x + 14)) + 'px';
  tip.style.top = Math.max(4, y + 16 + h > window.innerHeight ? y - h - 12 : y + 16) + 'px';
}
function hideTip(): void {
  tip.classList.remove('on');
}
document.addEventListener('mousemove', (ev) => {
  const t = (ev.target as Element).closest?.('[data-tip]');
  if (t) showTip(t, ev.clientX, ev.clientY);
  else hideTip();
});
document.addEventListener('mouseleave', hideTip);
document.addEventListener('scroll', hideTip, true);
document.addEventListener('touchstart', (ev) => {
  const touch = ev.touches[0];
  const t = (ev.target as Element).closest?.('[data-tip]');
  if (t && touch) {
    showTip(t, touch.clientX, touch.clientY);
    setTimeout(hideTip, 2600);
  } else hideTip();
}, { passive: true });

// ---------------------------------------------------------------- tamaño de ventana

let raf = 0;
function relayout(force = false): void {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    document.body.classList.toggle('stack', mq.matches);
    refreshPage(currentPage(), force);
  });
}
mq.addEventListener('change', () => relayout(true));
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => relayout()).observe(document.querySelector('main')!);
else window.addEventListener('resize', () => relayout());

// ---------------------------------------------------------------- arranque

showPage(location.hash.slice(1));
relayout(mq.matches);
if (active()) refreshPage(currentPage(), true);
