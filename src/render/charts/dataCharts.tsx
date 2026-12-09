// Moldes que dibujan los valores de un `snapshot` (T14) en lugar de su forma de muestra: barras, columnas apiladas, líneas,
// áreas, dispersión, pastel, dona, embudo, mapa de calor, mapa, minigráfica, velocímetro, completitud, KPI, tabla y filtros.
// Todo sale de la vista memoizada (src/render/dataView.ts): al arrastrar un elemento no se recalcula nada. DUEÑA: Astra.
import type { ReactNode } from 'react';
import { Circle, Group, Line, Rect, Wedge } from 'react-konva';
import { mix, readableOn } from '../color';
import { bool, str, type Box, type Ctx } from '../theme';
import { Dot, HLine, PathArea, PathLine, RRect, Ring, Txt, type Pt } from '../prims';
import { Legend, XLabels, labelSize, layoutPlot, wantLegend } from './axes';
import { GaugeChart, ProgressChart } from './round';
import { Kpi } from './kpi';
import { FilterDropdown } from './controls';
import { extent, niceScale, progressOf, sampleIndexes, seriesOf, type DataView, type Scale, type SeriesData } from '../dataView';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

interface P {
  ctx: Ctx;
  box: Box;
  view: DataView;
}

/** Mensaje centrado cuando no hay con qué dibujar. */
export function NoData({ ctx, box }: { ctx: Ctx; box: Box }) {
  return <Txt x={box.x} y={box.y} w={box.w} h={box.h} valign="middle" align="center" text={ctx.tr('data.render.empty')} size={labelSize(ctx)} color={ctx.c.muted} family={ctx.fam.body} />;
}

const lgW = (ctx: Ctx, names: string[]) => Math.max(...names.map((n) => n.length), 1) * labelSize(ctx) * 0.58 + 30;

/** Marcas del eje Y (rejilla + etiquetas compactas con el formato de la medida). */
function YGrid({ ctx, plot, scale, label, left, liftFirst = false }: { ctx: Ctx; plot: Box; scale: Scale; label: (v: number) => string; left: number; liftFirst?: boolean }) {
  const mode = ctx.props.showGrid === false ? 'none' : ctx.t.charts.gridLines;
  const size = labelSize(ctx);
  const nodes: ReactNode[] = [];
  const span = scale.max - scale.min || 1;
  const every = Math.max(1, Math.ceil(scale.ticks.length / Math.max(1, Math.floor(plot.h / (size + 10)))));
  scale.ticks.forEach((t, i) => {
    if (i % every !== 0 && i !== scale.ticks.length - 1) return;
    const y = plot.y + plot.h * (1 - (t - scale.min) / span);
    if (mode !== 'none') nodes.push(<HLine key={`h${i}`} x1={plot.x} x2={plot.x + plot.w} y={y} color={ctx.c.grid} w={1} dash={t !== 0 && ctx.t.family === 'terminal' ? [2, 3] : undefined} />);
    if (plot.h >= size * 2 + 6 && left > 8) nodes.push(<Txt key={`l${i}`} x={plot.x - left} y={(liftFirst && i === 0 ? y - size - 2 : y - size / 2 - 1)} w={left - 5} text={label(t)} size={size} color={ctx.c.muted} family={ctx.fam.number} align="right" />);
  });
  return <Group listening={false}>{nodes}</Group>;
}

function yLabelWidth(scale: Scale, label: (v: number) => string): string {
  // un carácter de más: las fuentes anchas no deben recortar la etiqueta con "…"
  return scale.ticks.map(label).reduce((a, b) => (b.length > a.length ? b : a), '0') + '0';
}

// ------------------------------------------------------------------------------------ barras y columnas
export function BarData({ ctx, box, view, stacked = false }: P & { stacked?: boolean }) {
  const sd = seriesOf(view);
  if (!sd || sd.cats.length === 0) return <NoData ctx={ctx} box={box} />;
  const horizontal = !stacked && ctx.props.orientation === 'horizontal';
  const k = sd.names.length;
  const lab = (v: number) => view.compact(sd.fmtCol, v);
  const sums = sd.cats.map((_, i) => sd.values.reduce((s, row) => s + (Number.isFinite(row[i]) ? Math.max(0, row[i]) : 0), 0));
  const [lo, hi] = stacked ? [0, Math.max(...sums, 0)] : extent(sd.values);
  const scale = niceScale(lo, hi, horizontal ? 4 : 5, true);
  const size = labelSize(ctx);
  const legend = k > 1 && wantLegend(ctx, k);
  const L = layoutPlot(ctx, box, { yLabels: !horizontal, xLabels: !horizontal, legend, yLabelText: yLabelWidth(scale, lab) });
  let plot = L.plot;
  let catW = 0;
  if (horizontal) {
    catW = Math.min(plot.w * 0.34, Math.max(...sd.cats.map((c) => c.length)) * size * 0.58 + 8);
    plot = { ...plot, x: plot.x + catW, w: plot.w - catW };
  }
  const cap = Math.max(1, Math.floor((horizontal ? plot.h : plot.w) / (horizontal ? 9 : 5)));
  const n = Math.min(sd.cats.length, cap);
  const hidden = sd.cats.length - n;
  const span = scale.max - scale.min || 1;
  const along = horizontal ? plot.w : plot.h;
  const pos = (v: number) => ((v - scale.min) / span) * along; // longitud desde el mínimo
  const zero = pos(0);
  const slot = (horizontal ? plot.h : plot.w) / n;
  const groupW = stacked ? slot * 0.62 : slot * (k > 1 ? 0.78 : 0.62);
  const barW = stacked ? groupW : Math.max(1.5, groupW / k - (k > 1 ? 2 : 0));
  const r = Math.min(ctx.t.charts.barRadius, barW / 2);
  const nodes: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const c0 = (horizontal ? plot.y : plot.x) + slot * i + (slot - groupW) / 2;
    if (stacked) {
      let acc = 0;
      for (let s = 0; s < k; s++) {
        const v = Number.isFinite(sd.values[s][i]) ? Math.max(0, sd.values[s][i]) : 0;
        if (v <= 0) continue;
        const a = pos(acc);
        const b = pos(acc + v);
        const top = s === k - 1 || sd.values.slice(s + 1).every((row) => !(row[i] > 0));
        const color = ctx.c.series[s % ctx.c.series.length];
        const gap = ctx.t.shape.borderWidth >= 2 ? 0 : 0.8;
        const corners = horizontal ? [0, top ? r : 0, top ? r : 0, 0] : [top ? r : 0, top ? r : 0, 0, 0];
        nodes.push(
          horizontal ? (
            <Rect key={`${i}-${s}`} x={plot.x + a} y={c0} width={Math.max(0, b - a - gap)} height={barW} cornerRadius={corners} fill={color} listening={false} />
          ) : (
            <Rect key={`${i}-${s}`} x={c0} y={plot.y + plot.h - b} width={barW} height={Math.max(0, b - a - gap)} cornerRadius={corners} fill={color} listening={false} />
          ),
        );
        acc += v;
      }
    } else {
      for (let s = 0; s < k; s++) {
        const v = sd.values[s][i];
        if (!Number.isFinite(v)) continue;
        const color = ctx.c.series[s % ctx.c.series.length];
        const off = s * (barW + (k > 1 ? 2 : 0));
        const from = Math.min(zero, pos(v));
        const len = Math.abs(pos(v) - zero);
        nodes.push(
          horizontal ? (
            <Rect key={`${i}-${s}`} x={plot.x + from} y={c0 + off} width={len} height={barW} cornerRadius={v >= 0 ? [0, r, r, 0] : [r, 0, 0, r]} fill={color} listening={false} />
          ) : (
            <Rect key={`${i}-${s}`} x={c0 + off} y={plot.y + plot.h - from - len} width={barW} height={len} cornerRadius={v >= 0 ? [r, r, 0, 0] : [0, 0, r, r]} fill={color} listening={false} />
          ),
        );
        if (k === 1 && !horizontal && barW >= 30 && plot.h >= 110) {
          nodes.push(<Txt key={`t${i}`} x={c0 + off - 10} y={plot.y + plot.h - from - len - size - 3} w={barW + 20} text={lab(v)} size={size} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} align="center" />);
        }
        if (k === 1 && horizontal && plot.w > 120 && barW >= 11) {
          nodes.push(<Txt key={`t${i}`} x={plot.x + from + len + 4} y={c0 + off + barW / 2 - size / 2} w={Math.max(24, plot.w - from - len - 4)} text={lab(v)} size={size} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} />);
        }
      }
    }
  }
  const cats = sd.cats.slice(0, n);
  const colors = ctx.c.series;
  return (
    <Group listening={false}>
      {horizontal ? <VGridLines ctx={ctx} plot={plot} /> : <YGrid ctx={ctx} plot={plot} scale={scale} label={lab} left={plot.x - box.x} />}
      {nodes}
      {horizontal && cats.map((c, i) => <Txt key={`c${i}`} x={box.x} y={plot.y + slot * i + slot / 2 - size / 2 - 1} w={catW - 6} text={c} size={size} color={ctx.c.muted} family={ctx.fam.body} align="right" />)}
      {!horizontal && plot.h > 30 && <XLabels ctx={ctx} plot={plot} labels={cats} mode="between" />}
      {hidden > 0 && <Txt x={box.x + box.w - 70} y={box.y} w={70} text={`+${hidden}`} size={size} color={ctx.c.muted} family={ctx.fam.number} align="right" />}
      {L.legend && <Legend ctx={ctx} box={L.legend} names={sd.names} colors={colors} />}
    </Group>
  );
}

function VGridLines({ ctx, plot }: { ctx: Ctx; plot: Box }) {
  if (ctx.props.showGrid === false || ctx.t.charts.gridLines === 'none') return null;
  return (
    <Group listening={false}>
      {[0, 1, 2, 3, 4].map((i) => <Rect key={i} x={plot.x + (plot.w * i) / 4 - 0.5} y={plot.y} width={1} height={plot.h} fill={ctx.c.grid} listening={false} />)}
    </Group>
  );
}

// -------------------------------------------------------------------------------------- líneas y áreas
export function LineData({ ctx, box, view, area = false }: P & { area?: boolean }) {
  const sd = seriesOf(view);
  if (!sd || sd.cats.length === 0) return <NoData ctx={ctx} box={box} />;
  const k = sd.names.length;
  const lab = (v: number) => view.compact(sd.fmtCol, v);
  const [lo, hi] = extent(sd.values);
  const scale = niceScale(lo, hi, 5, area || lo / (hi || 1) < 0.55);
  const legend = k > 1 && wantLegend(ctx, k);
  const L = layoutPlot(ctx, box, { yLabels: true, xLabels: true, legend, yLabelText: yLabelWidth(scale, lab) });
  const sizeX = labelSize(ctx);
  const widest = Math.max(...sd.cats.map((c) => c.length), 1) * sizeX * 0.56;
  const edge = Math.min(L.plot.w * 0.2, widest / 2 + 2); // la primera y la última etiqueta se centran en su punto
  const plot = { ...L.plot, x: L.plot.x + Math.max(0, edge - 6), w: Math.max(8, L.plot.w - edge - Math.max(0, edge - 6)) };
  const n = sd.cats.length;
  const span = scale.max - scale.min || 1;
  const xAt = (i: number) => (n === 1 ? plot.x + plot.w / 2 : plot.x + (plot.w * i) / (n - 1));
  const yAt = (v: number) => plot.y + plot.h * (1 - (v - scale.min) / span);
  const idx = sampleIndexes(n, Math.max(2, Math.floor(plot.w / 2.5)));
  const curve = ctx.t.charts.curve;
  const lw = ctx.t.charts.lineWidth;
  const clampY: [number, number] = [plot.y, plot.y + plot.h];
  const dots = n <= 16 && curve !== 'step' && plot.w / n > 14;
  const pts = (row: number[]): Pt[] => idx.filter((i) => Number.isFinite(row[i])).map((i) => [xAt(i), yAt(row[i])]);
  const order = Array.from({ length: k }, (_, i) => i);
  const labelStep = Math.max(1, Math.ceil((widest + 10) / Math.max(8, n > 1 ? plot.w / (n - 1) : plot.w)));
  const xl: ReactNode[] = [];
  for (let i = n - 1; i >= 0; i -= labelStep) {
    xl.push(<Txt key={`x${i}`} x={xAt(i) - widest / 2 - 6} y={plot.y + plot.h + 4} w={widest + 12} text={sd.cats[i]} size={sizeX} color={ctx.c.muted} family={ctx.fam.body} align="center" />);
  }
  return (
    <Group listening={false}>
      <YGrid ctx={ctx} plot={plot} scale={scale} label={lab} left={L.plot.x - box.x} liftFirst />
      {area && [...order].reverse().map((s) => <PathArea key={`a${s}`} pts={pts(sd.values[s])} curve={curve} color={ctx.c.series[s % ctx.c.series.length]} base={yAt(Math.max(0, scale.min))} top={plot.y} opacity={ctx.t.charts.areaOpacity * (k > 1 ? 1.1 : 1.6)} clampY={clampY} />)}
      {order.map((s) => <PathLine key={`l${s}`} pts={pts(sd.values[s])} curve={curve} color={ctx.c.series[s % ctx.c.series.length]} width={lw} clampY={clampY} />)}
      {(dots || n === 1) && order.map((s) => pts(sd.values[s]).map((p, i) => <Dot key={`d${s}-${i}`} x={p[0]} y={p[1]} r={Math.max(2.2, lw * 1.1)} fill={ctx.c.surface} stroke={ctx.c.series[s % ctx.c.series.length]} sw={Math.max(1.2, lw * 0.7)} />))}
      {plot.h > 30 && xl}
      {L.legend && <Legend ctx={ctx} box={L.legend} names={sd.names} colors={ctx.c.series} />}
    </Group>
  );
}

// ------------------------------------------------------------------------------------------ dispersión
export function ScatterData({ ctx, box, view }: P) {
  if (view.nMeas < 1 || view.rows.length === 0) return <NoData ctx={ctx} box={box} />;
  const m0 = view.nDim;
  const two = view.nMeas >= 2;
  const xs = view.rows.map((r, i) => (two ? (typeof r[m0] === 'number' ? (r[m0] as number) : NaN) : i));
  const ys = view.rows.map((r) => (typeof r[two ? m0 + 1 : m0] === 'number' ? (r[two ? m0 + 1 : m0] as number) : NaN));
  const sy = niceScale(...extent([ys]), 5, true);
  const sx = niceScale(...extent([xs]), 5, false);
  const ylab = (v: number) => view.compact(two ? m0 + 1 : m0, v);
  const xlab = (v: number) => (two ? view.compact(m0, v) : String(Math.round(v)));
  const L = layoutPlot(ctx, box, { yLabels: true, xLabels: true, legend: false, yLabelText: yLabelWidth(sy, ylab) });
  const plot = L.plot;
  const r = clamp(Math.min(plot.w, plot.h) / 45, 2, 5.5);
  const bordered = ctx.t.shape.borderWidth >= 2;
  const idx = sampleIndexes(xs.length, 400);
  const color = ctx.c.series[0];
  const xl = sx.ticks.map((t, i) => ({ t, i }));
  return (
    <Group listening={false}>
      <YGrid ctx={ctx} plot={plot} scale={sy} label={ylab} left={plot.x - box.x} />
      {idx.filter((i) => Number.isFinite(xs[i]) && Number.isFinite(ys[i])).map((i) => (
        <Circle key={i} x={plot.x + 6 + ((xs[i] - sx.min) / (sx.max - sx.min || 1)) * (plot.w - 12)} y={plot.y + plot.h * (1 - (ys[i] - sy.min) / (sy.max - sy.min || 1))} radius={r} fill={color} opacity={0.82} stroke={bordered ? ctx.c.text : undefined} strokeWidth={bordered ? 1 : 0} listening={false} />
      ))}
      {plot.h > 30 && <XLabels ctx={ctx} plot={plot} labels={xl.map((x) => xlab(x.t))} mode="at" />}
    </Group>
  );
}

// ------------------------------------------------------------------------------------------ pastel y dona
function slicesOf(ctx: Ctx, sd: SeriesData, max = 7): { name: string; v: number }[] {
  const all = sd.cats.map((c, i) => ({ name: c, v: sd.values[0]?.[i] })).filter((x) => Number.isFinite(x.v) && x.v > 0) as { name: string; v: number }[];
  if (all.length <= max) return all;
  const top = all.slice(0, max - 1);
  return [...top, { name: ctx.tr('data.render.others'), v: all.slice(max - 1).reduce((s, x) => s + x.v, 0) }];
}

export function PieData({ ctx, box, view, donut = false }: P & { donut?: boolean }) {
  const sd = seriesOf(view);
  const sl = sd ? slicesOf(ctx, sd) : [];
  if (!sd || sl.length === 0) return <NoData ctx={ctx} box={box} />;
  const total = sl.reduce((s, x) => s + x.v, 0);
  const names = sl.map((x) => x.name);
  const wide = box.w >= box.h * 1.35 && box.w >= 200;
  const sv = bool(ctx.props, 'showLegend');
  const show = sv === undefined ? wide : sv && box.w >= 120;
  const lw = show ? Math.min(box.w * 0.46, lgW(ctx, names.map((n, i) => `${n} ${Math.round((sl[i].v / total) * 100)}%`))) : 0;
  const chart: Box = { x: box.x, y: box.y, w: box.w - (show ? lw + 8 : 0), h: box.h };
  const r = Math.max(4, Math.min(chart.w, chart.h) / 2 - 3);
  const cx = chart.x + chart.w / 2;
  const cy = chart.y + chart.h / 2;
  const bordered = ctx.t.shape.borderWidth >= 2;
  const gapColor = bordered ? ctx.c.border : ctx.c.surface;
  const thick = r * clamp(ctx.t.charts.donutThickness, 0.12, 0.6);
  const size = labelSize(ctx);
  const nodes: ReactNode[] = [];
  let a = -90;
  sl.forEach((s, i) => {
    const frac = s.v / total;
    const sweep = frac * 360;
    const color = ctx.c.series[i % ctx.c.series.length];
    if (donut) {
      const gap = sl.length > 1 && sweep > 6 ? 1.2 : 0;
      nodes.push(<Ring key={i} cx={cx} cy={cy} r={r} thick={thick} from={a + gap / 2} to={a + sweep - gap / 2} color={color} />);
    } else {
      nodes.push(<Wedge key={i} x={cx} y={cy} radius={r} angle={sweep} rotation={a} fill={color} stroke={gapColor} strokeWidth={bordered ? ctx.t.shape.borderWidth : 1.5} listening={false} />);
      if (r > 46 && frac > 0.09) {
        const mid = ((a + sweep / 2) * Math.PI) / 180;
        nodes.push(<Txt key={`t${i}`} x={cx + Math.cos(mid) * r * 0.62 - 20} y={cy + Math.sin(mid) * r * 0.62 - 7} w={40} text={`${Math.round(frac * 100)}%`} size={size} color={readableOn(color)} family={ctx.fam.number} weight={ctx.nw} align="center" />);
      }
    }
    a += sweep;
  });
  const inner = r - thick;
  const rowH = Math.max(size + 8, 16);
  const rows = Math.min(sl.length, Math.max(1, Math.floor(box.h / rowH)));
  const y0 = box.y + (box.h - rows * rowH) / 2;
  return (
    <Group listening={false}>
      {nodes}
      {donut && inner > 22 && (
        <>
          <Txt x={cx - inner} y={cy - inner * 0.42} w={inner * 2} h={inner * 0.6} valign="middle" align="center" text={view.compact(sd.fmtCol, total)} size={clamp(inner * 0.46, 10, ctx.t.typography.kpiSize)} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} />
          {inner > 34 && <Txt x={cx - inner} y={cy + inner * 0.18} w={inner * 2} text={sd.names[0] ?? ''} size={size} color={ctx.c.muted} family={ctx.fam.body} align="center" />}
        </>
      )}
      {show && sl.slice(0, rows).map((s, i) => (
        <Legend key={i} ctx={ctx} box={{ x: box.x + box.w - lw, y: y0 + i * rowH, w: lw, h: rowH }} names={[`${s.name} ${Math.round((s.v / total) * 100)}%`]} colors={[ctx.c.series[i % ctx.c.series.length]]} round />
      ))}
    </Group>
  );
}

// ------------------------------------------------------------------------------------------------ embudo
export function FunnelData({ ctx, box, view }: P) {
  const sd = seriesOf(view);
  const stages = sd ? sd.cats.map((c, i) => ({ c, v: sd.values[0]?.[i] })).filter((x) => Number.isFinite(x.v) && x.v >= 0).slice(0, 8) as { c: string; v: number }[] : [];
  if (!sd || stages.length === 0) return <NoData ctx={ctx} box={box} />;
  const n = stages.length;
  const gap = ctx.t.shape.borderWidth >= 2 ? 4 : 3;
  const stageH = Math.max(6, (box.h - gap * (n - 1)) / n);
  const max = Math.max(...stages.map((s) => s.v), 1e-9);
  const widths = stages.map((s) => 0.3 + 0.7 * (s.v / max));
  const size = labelSize(ctx);
  const cx = box.x + box.w / 2;
  const bordered = ctx.t.shape.borderWidth >= 2;
  const nodes: ReactNode[] = [];
  stages.forEach((s, i) => {
    const top = widths[i] * box.w;
    const bottom = (widths[i + 1] ?? widths[i] * 0.82) * box.w;
    const y = box.y + i * (stageH + gap);
    const fill = ctx.c.series.length > 1 && ctx.t.family === 'suave' ? ctx.c.series[i % ctx.c.series.length] : mix(ctx.c.primary, ctx.c.surface, (i / n) * 0.55);
    nodes.push(<Line key={i} points={[cx - top / 2, y, cx + top / 2, y, cx + bottom / 2, y + stageH, cx - bottom / 2, y + stageH]} closed fill={fill} stroke={bordered ? ctx.c.border : undefined} strokeWidth={bordered ? ctx.t.shape.borderWidth : 0} lineJoin="round" listening={false} />);
    if (stageH >= size + 2) nodes.push(<Txt key={`t${i}`} x={cx - bottom / 2 + 4} y={y} w={Math.max(10, bottom - 8)} h={stageH} valign="middle" align="center" text={`${s.c}  ${view.compact(sd.fmtCol, s.v)}`} size={size} weight={ctx.hw} color={readableOn(fill)} family={ctx.fam.body} />);
  });
  return <Group listening={false}>{nodes}</Group>;
}

// ------------------------------------------------------------------------------------------ mapa de calor
export function HeatData({ ctx, box, view }: P) {
  if (view.nMeas < 1 || view.rows.length === 0) return <NoData ctx={ctx} box={box} />;
  const m0 = view.nDim;
  const two = view.nDim >= 2;
  const rowKeys: string[] = [];
  const colKeys: string[] = [];
  const rowRaw = new Map<string, unknown>();
  const colRaw = new Map<string, unknown>();
  const cell = new Map<string, number>();
  for (const r of view.rows) {
    const rk = two ? view.fmt(0, r[0]) : view.nDim === 1 ? view.fmt(0, r[0]) : r.length ? view.cols[0].name : '';
    const ck = two ? view.fmt(1, r[1]) : '';
    if (!rowKeys.includes(rk)) {
      rowKeys.push(rk);
      rowRaw.set(rk, r[0]);
    }
    if (!colKeys.includes(ck)) {
      colKeys.push(ck);
      colRaw.set(ck, r[1]);
    }
    const v = r[m0];
    if (typeof v === 'number') cell.set(rk + '\u0001' + ck, (cell.get(rk + '\u0001' + ck) ?? 0) + v);
  }
  // periodos (2025-01, 2025-Q3, 2025-W07, fechas ISO): en orden cronológico, no en el orden en que aparecen
  const chrono = (keys: string[], raw: Map<string, unknown>) => {
    if (keys.length > 1 && keys.every((k) => typeof raw.get(k) === 'string' && /^\d{4}(-|$)/.test(raw.get(k) as string))) keys.sort((a, b) => ((raw.get(a) as string) < (raw.get(b) as string) ? -1 : 1));
  };
  if (two) {
    chrono(colKeys, colRaw);
    chrono(rowKeys, rowRaw);
  }
  const size = labelSize(ctx);
  const showTop = two && box.h >= 90;
  const showLeft = box.w >= 130;
  const left = showLeft ? Math.min(box.w * 0.28, Math.max(...rowKeys.map((c) => c.length)) * size * 0.58 + 8) : 0;
  const top = showTop ? size + 6 : 0;
  const gap = ctx.t.shape.borderWidth >= 2 ? 3 : 2;
  const gx = box.x + left;
  const gy = box.y + top;
  const gw = box.w - left;
  const gh = box.h - top;
  const nRows = Math.max(1, Math.min(rowKeys.length, Math.floor((gh + gap) / 7)));
  const nCols = Math.max(1, Math.min(colKeys.length, Math.floor((gw + gap) / 7)));
  const cw = (gw - gap * (nCols - 1)) / nCols;
  const ch = (gh - gap * (nRows - 1)) / nRows;
  const vals = [...cell.values()];
  const lo = Math.min(...vals, 0);
  const hi = Math.max(...vals, 1e-9);
  const base = mix(ctx.c.surface, ctx.c.primary, 0.1);
  const r = ctx.t.shape.radius > 6 ? Math.min(4, cw / 3, ch / 3) : 0;
  const nodes: ReactNode[] = [];
  for (let j = 0; j < nRows; j++)
    for (let i = 0; i < nCols; i++) {
      const v = cell.get(rowKeys[j] + '\u0001' + colKeys[i]);
      const t = v === undefined ? 0 : Math.pow((v - lo) / (hi - lo || 1), 0.9);
      nodes.push(<RRect key={`${j}-${i}`} x={gx + i * (cw + gap)} y={gy + j * (ch + gap)} w={Math.max(1, cw)} h={Math.max(1, ch)} r={r} fill={v === undefined ? ctx.c.track : mix(base, ctx.c.primary, t)} />);
    }
  const labels: ReactNode[] = [];
  if (showTop) for (let i = 0; i < nCols; i++) if (cw >= size * 2.2 || i % 2 === 0) labels.push(<Txt key={`c${i}`} x={gx + i * (cw + gap) - 6} y={box.y} w={cw + 12} text={colKeys[i]} size={size} color={ctx.c.muted} family={ctx.fam.body} align="center" />);
  if (showLeft) for (let j = 0; j < nRows; j++) if (ch >= size + 1) labels.push(<Txt key={`r${j}`} x={box.x} y={gy + j * (ch + gap)} w={left - 6} h={ch} valign="middle" text={rowKeys[j]} size={size} color={ctx.c.muted} family={ctx.fam.body} align="right" />);
  return <Group listening={false}>{nodes}{labels}</Group>;
}

// ---------------------------------------------------------------------------------------------- spark
export function SparkData({ ctx, box, view, color, dot = true, fill = true }: P & { color: string; dot?: boolean; fill?: boolean }) {
  const sd = seriesOf(view);
  if (box.w < 16 || box.h < 8) return null;
  if (!sd || sd.cats.length < 1) return null;
  const row = sd.values[0];
  const [lo, hi] = extent([row]);
  const n = row.length;
  const idx = sampleIndexes(n, Math.max(4, Math.floor(box.w / 2.5))).filter((i) => Number.isFinite(row[i]));
  if (idx.length === 0) return null;
  const inset = 2;
  const span = hi - lo || 1;
  const pts: Pt[] = idx.map((i) => [box.x + (n === 1 ? box.w / 2 : (box.w * i) / (n - 1)), box.y + inset + (box.h - inset * 2) * (1 - (row[i] - lo) / span)]);
  const clampY: [number, number] = [box.y, box.y + box.h];
  const curve = ctx.t.charts.curve;
  const last = pts[pts.length - 1];
  return (
    <Group listening={false}>
      {fill && <PathArea pts={pts} curve={curve} color={color} base={box.y + box.h} top={box.y} opacity={Math.max(0.12, ctx.t.charts.areaOpacity)} clampY={clampY} />}
      <PathLine pts={pts} curve={curve} color={color} width={Math.max(1.4, Math.min(ctx.t.charts.lineWidth, 3))} clampY={clampY} />
      {dot && <Dot x={last[0]} y={last[1]} r={Math.max(2.4, ctx.t.charts.lineWidth)} fill={color} />}
    </Group>
  );
}

// ---------------------------------------------------------------------------- velocímetro y completitud
export function GaugeData({ ctx, box, view }: P) {
  const pr = progressOf(view);
  if (!pr) return <NoData ctx={ctx} box={box} />;
  const col = view.nDim;
  const props = { ...ctx.props, progress: pr.p * 100, value: view.fmt(col, pr.value), maxLabel: view.compact(col, pr.max) };
  return <GaugeChart ctx={{ ...ctx, props }} box={box} />;
}

export function ProgressData({ ctx, box, view }: P) {
  const pr = progressOf(view);
  if (!pr) return <NoData ctx={ctx} box={box} />;
  return <ProgressChart ctx={{ ...ctx, props: { ...ctx.props, progress: pr.p * 100 } }} box={box} />;
}

// ----------------------------------------------------------------------------------------------- KPI
export function KpiData({ ctx, box, view }: P) {
  const row = view.rows[0];
  const col = view.nDim; // primera medida
  if (!row || view.nMeas < 1) return <NoData ctx={ctx} box={box} />;
  const text = view.fmt(col, row[col]);
  // con valores reales/de ejemplo no se dibuja la minigráfica ni la variación de adorno (sería inventar una tendencia)
  return <Kpi ctx={{ ...ctx, props: { ...ctx.props, value: text, sparkline: false, delta: '' } }} box={box} />;
}

// --------------------------------------------------------------------------------------------- tabla
export function TableData({ ctx, box, view }: P) {
  if (view.cols.length === 0) return <NoData ctx={ctx} box={box} />;
  const size = labelSize(ctx) + 1;
  const compact = ctx.t.layout.density === 'compact';
  const rowH = size + (compact ? 7 : 11);
  const headH = size + (compact ? 9 : 13);
  const fit = Math.max(0, Math.floor((box.h - headH) / rowH));
  const total = view.total;
  const showMore = total > fit && fit >= 2;
  const nRows = Math.min(view.rows.length, showMore ? fit - 1 : fit);
  const more = total - nRows;
  // columnas que caben: al menos 56 px cada una
  const maxCols = Math.max(1, Math.floor(box.w / 56));
  const nCols = Math.min(view.cols.length, maxCols);
  const cellPad = 8;
  // anchos según el contenido (con tope), repartidos al ancho de la tabla
  const want = Array.from({ length: nCols }, (_, i) => {
    const sample = [view.cols[i].name, ...view.rows.slice(0, 30).map((r) => view.fmt(i, r[i]))];
    return clamp(Math.max(...sample.map((s) => s.length)) * size * 0.56 + cellPad * 2, 56, box.w * 0.6);
  });
  const sum = want.reduce((a, b) => a + b, 0);
  const colW = want.map((w) => (w * box.w) / sum);
  const colX: number[] = [];
  colW.reduce((acc, w, i) => ((colX[i] = acc), acc + w), box.x);
  const upper = ctx.t.typography.uppercaseLabels;
  const nodes: ReactNode[] = [];
  nodes.push(<Rect key="head" x={box.x - ctx.pad} y={box.y} width={box.w + ctx.pad * 2} height={headH} fill={ctx.c.surfaceAlt} listening={false} />);
  for (let i = 0; i < nCols; i++) {
    const left = view.cols[i].isDim || view.cols[i].isDate;
    const x0 = colX[i] + cellPad - (i === 0 ? ctx.pad - 2 : 0);
    nodes.push(<Txt key={`h${i}`} x={x0} y={box.y} w={colW[i] - cellPad * 2 + (i === 0 ? ctx.pad - 2 : 0)} h={headH} valign="middle" align={left ? 'left' : 'right'} text={view.cols[i].name} size={size - 1} weight={ctx.hw} color={ctx.c.muted} family={ctx.fam.heading} upper={upper} ls={upper ? ctx.t.typography.letterSpacing * 0.5 : 0} />);
  }
  for (let j = 0; j < nRows; j++) {
    const y = box.y + headH + j * rowH;
    const r = view.rows[j];
    nodes.push(<HLine key={`l${j}`} x1={box.x - ctx.pad} x2={box.x + box.w + ctx.pad} y={y} color={ctx.c.grid} />);
    for (let i = 0; i < nCols; i++) {
      const c = view.cols[i];
      const v = r[i];
      const textual = c.isDim || c.isDate || typeof v !== 'number';
      const neg = typeof v === 'number' && v < 0;
      nodes.push(
        <Txt key={`${j}-${i}`} x={colX[i] + cellPad - (i === 0 ? ctx.pad - 2 : 0)} y={y} w={colW[i] - cellPad * 2 + (i === 0 ? ctx.pad - 2 : 0)} h={rowH} valign="middle" align={textual ? 'left' : 'right'} text={view.fmt(i, v)} size={size} weight={i === 0 ? 500 : 400} color={neg ? ctx.c.neg : i === 0 || c.isDim ? ctx.c.text : ctx.c.text} family={textual ? ctx.fam.body : ctx.fam.number} />,
      );
    }
  }
  if (showMore && more > 0) {
    nodes.push(<Txt key="more" x={box.x} y={box.y + headH + nRows * rowH} w={box.w} h={rowH} valign="middle" align="left" text={ctx.tr('data.render.moreRows').replace('{n}', String(more))} size={size - 1} color={ctx.c.muted} family={ctx.fam.body} />);
  }
  return <Group listening={false}>{nodes}</Group>;
}

// ------------------------------------------------------------------------------------------- filtros
/** Valores distintos de la primera dimensión (en el orden en que vienen). */
export function distinctOptions(view: DataView, max = 50): string[] {
  const out: string[] = [];
  if (view.nDim < 1) return out;
  for (const r of view.rows) {
    const s = view.fmt(0, r[0]);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export function DropdownData({ ctx, view }: { ctx: Ctx; view: DataView }) {
  const opts = distinctOptions(view);
  const { w, h } = ctx;
  const face = str(ctx.props, 'value', '') || ctx.tr('styles.sample.all');
  const faceH = Math.min(h, Math.max(ctx.base * 3.6, 46));
  const size = ctx.base + 1;
  const rowH = size + 10;
  const listRows = Math.min(opts.length, Math.max(0, Math.floor((h - faceH - 8) / rowH)));
  const pad = Math.min(ctx.t.layout.padding, w * 0.1);
  return (
    <Group listening={false}>
      <Group listening={false}>
        <FilterDropdown ctx={{ ...ctx, h: faceH, props: { ...ctx.props, value: face } }} />
      </Group>
      {opts.length > 0 && w >= 120 && faceH >= 40 && <Txt x={w - pad - 70} y={0} w={54} h={faceH} valign="middle" align="right" text={`${opts.length}`} size={labelSize(ctx)} color={ctx.c.muted} family={ctx.fam.number} />}
      {listRows > 0 && (
        <Group listening={false}>
          <HLine x1={pad} x2={w - pad} y={faceH} color={ctx.c.grid} />
          {opts.slice(0, listRows).map((o, i) => (
            <Group key={i} listening={false}>
              <Circle x={pad + 5} y={faceH + 6 + i * rowH + rowH / 2} radius={3.2} stroke={ctx.c.muted} strokeWidth={1.2} listening={false} />
              <Txt x={pad + 16} y={faceH + 6 + i * rowH} w={w - pad * 2 - 16} h={rowH} valign="middle" text={o} size={size} color={ctx.c.text} family={ctx.fam.body} />
            </Group>
          ))}
        </Group>
      )}
    </Group>
  );
}

/** Rango de fechas (primera y última) de la primera dimensión. */
export function dateRangeText(view: DataView): string {
  if (view.nDim < 1 || view.rows.length === 0) return '';
  const vals = view.rows.map((r) => r[0]).filter((x): x is string => typeof x === 'string' && x !== '').sort();
  if (vals.length === 0) return '';
  const a = view.fmt(0, vals[0]);
  const b = view.fmt(0, vals[vals.length - 1]);
  return a === b ? a : `${a} – ${b}`;
}

