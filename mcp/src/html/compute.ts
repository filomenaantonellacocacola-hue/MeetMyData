// T18 · Cálculo de cada elemento con datos (resultado, minigráfica y variación del KPI). Mismo motor de consultas
// que query_data; corre en Node (HTML inicial) y en el navegador (cuando cambian los filtros).
import type { Lang, TimeGrain } from '../../../src/types/document';
import type { FilterSpec, QuerySpec } from '../data/query';
import { runQuery } from '../data/query';
import type { Table } from '../data/types';
import { formatNumber } from '../data/types';
import { periodLabel, r2 } from './fmt';
import type { Bind, Delta, ElModel } from './model';

export function queryOf(b: Bind, extra: FilterSpec[] = []): QuerySpec {
  return { measures: b.measures, dimensions: b.dimensions, timeGrain: b.timeGrain, filters: [...b.filters, ...extra], sort: b.sort, limit: b.limit };
}

/** "vs. año anterior" → 'year'; null si el texto no pide comparar contra el periodo anterior. */
export function compareGrain(calc: string | undefined): TimeGrain | null {
  if (!calc) return null;
  const s = calc
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const asks = /\b(vs\.?|versus|contra|compar\w*|variacion|cambio|crecimiento|change|growth|delta)\b|\b(mom|yoy|qoq|wow)\b/.test(s);
  if (!asks) return null;
  if (/\b(ano|years?|yoy|anual\w*)\b/.test(s)) return 'year';
  if (/\b(trimestre|quarter|qoq)\b/.test(s)) return 'quarter';
  if (/\b(semana|week|wow)\b/.test(s)) return 'week';
  if (/\b(dia|day|diari\w*)\b/.test(s)) return 'day';
  return 'month';
}

/** Rótulo corto de qué se compara: "jun vs. may" (para que no se lea como variación del total). */
function compareLabel(cur: string, prev: string, g: TimeGrain, lang: Lang): string {
  if (g === 'day' || g === 'year') return `${cur} vs. ${prev}`;
  const sameYear = cur.slice(0, 4) === prev.slice(0, 4);
  const short = (v: string): string => {
    const t = periodLabel(v, g, lang, true);
    return sameYear ? t.replace(/\s\d{2}$/, '') : t;
  };
  return `${short(cur)} vs. ${short(prev)}`;
}

function periodName(v: string, g: TimeGrain, lang: Lang): string {
  return g === 'day' || g === 'year' ? v : periodLabel(v, g, lang);
}

export function computeEl(el: ElModel, table: Table, extra: FilterSpec[], lang: Lang): void {
  const b = el.bind;
  if (!b) return;
  el.err = undefined;
  el.spark = undefined;
  el.delta = undefined;
  try {
    const r = runQuery(table, queryOf(b, extra));
    el.result = { columns: r.columns, rows: r.rows, totalRows: r.totalRows };
  } catch (e) {
    el.result = undefined;
    el.err = e instanceof Error ? e.message : String(e);
    return;
  }
  if (el.type !== 'kpi' || !b.dateCol || !b.measures.length) return;
  const m0 = b.measures[0];
  const base: QuerySpec = { measures: [m0], dimensions: [b.dateCol], filters: [...b.filters, ...extra] };
  try {
    if (el.props.sparkline !== false && el.props.sparkline !== 'false') {
      let r = runQuery(table, { ...base, timeGrain: 'month' });
      if (r.rows.length < 4) r = runQuery(table, { ...base, timeGrain: 'day' });
      if (r.rows.length >= 4) el.spark = r.rows.slice(-36).map((x) => [String(x[0]), typeof x[1] === 'number' ? x[1] : 0]);
    }
    if (b.compare) {
      const r = runQuery(table, { ...base, timeGrain: b.compare });
      const n = r.rows.length;
      if (n >= 2) {
        const [kc, cur] = r.rows[n - 1];
        const [kp, prev] = r.rows[n - 2];
        if (typeof cur === 'number' && typeof prev === 'number' && prev !== 0) {
          const pct = ((cur - prev) / Math.abs(prev)) * 100;
          const dir: Delta['dir'] = Math.abs(pct) < 0.05 ? 'flat' : pct > 0 ? 'up' : 'down';
          const meta = el.fmts?.find((f) => f.role === 'measure')?.meta;
          const dec = meta?.decimalSep ?? '.';
          const txt = `${pct > 0 ? '+' : pct < 0 ? '-' : ''}${Math.abs(pct).toFixed(1).replace('.', dec)}%`;
          const show = (v: number) => (meta ? formatNumber(v, meta) : String(r2(v)));
          el.delta = {
            text: txt,
            dir,
            label: compareLabel(String(kc), String(kp), b.compare, lang),
            tip: `${periodName(String(kc), b.compare, lang)}: ${show(cur)} · ${periodName(String(kp), b.compare, lang)}: ${show(prev)}`,
          };
        }
      }
    }
  } catch {
    /* la minigráfica y la variación son un extra: si fallan no se muestran */
  }
}
