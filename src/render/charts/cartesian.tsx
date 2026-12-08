// Gráficas cartesianas: barras, columnas apiladas, líneas, áreas, dispersión y minigráfica.
import type { ReactNode } from 'react';
import { Circle, Group, Rect } from 'react-konva';
import { barSeries, walkSeries } from '../seed';
import { num, short, type Box, type Ctx } from '../theme';
import { Dot, PathArea, PathLine, Txt, type Pt } from '../prims';
import { Grid, Legend, XLabels, labelSize, layoutPlot, wantLegend } from './axes';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function seriesNames(ctx: Ctx, k: number): string[] {
  const base = ctx.list('seriesNames', 'styles.sample.series');
  return Array.from({ length: k }, (_, i) => base[i] ?? `S${i + 1}`);
}

function catLabels(ctx: Ctx, n: number, fallback: 'styles.sample.months' | 'styles.sample.cats'): string[] {
  const base = ctx.list('items', fallback);
  return Array.from({ length: n }, (_, i) => base[i % base.length]);
}

// ---------------------------------------------------------------- barras / columnas
export function BarChart({ ctx, box, stacked = false }: { ctx: Ctx; box: Box; stacked?: boolean }) {
  const horizontal = !stacked && ctx.props.orientation === 'horizontal';
  const k = clamp(Math.round(num(ctx.props, 'series', stacked ? 3 : 1)), 1, 5);
  const legend = wantLegend(ctx, k);
  const size = labelSize(ctx);
  const rawN = clamp(Math.round(num(ctx.props, 'points', 6)), 2, 40);
  const L = layoutPlot(ctx, box, { yLabels: !horizontal, xLabels: !horizontal, legend });
  let plot = L.plot;
  const cats = catLabels(ctx, rawN, horizontal ? 'styles.sample.cats' : 'styles.sample.months');
  let catW = 0;
  if (horizontal) {
    catW = Math.min(plot.w * 0.32, Math.max(...cats.map((c) => c.length)) * size * 0.58 + 8);
    plot = { ...plot, x: plot.x + catW, w: plot.w - catW, h: plot.h };
  }
  const n = Math.max(2, Math.min(rawN, Math.floor((horizontal ? plot.h : plot.w) / 7)));
  const rng = ctx.rng('bars');
  const data = barSeries(rng, n, k);
  const names = seriesNames(ctx, k);
  const nodes: ReactNode[] = [];
  const rBase = ctx.t.charts.barRadius;
  const slot = (horizontal ? plot.h : plot.w) / n;
  const groupW = stacked ? slot * 0.62 : slot * (k > 1 ? 0.78 : 0.62);
  const barW = stacked ? groupW : Math.max(2, groupW / k - (k > 1 ? 2 : 0));
  const r = Math.min(rBase, barW / 2);
  const len = horizontal ? plot.w : plot.h;

  for (let i = 0; i < n; i++) {
    const c0 = (horizontal ? plot.y : plot.x) + slot * i + (slot - groupW) / 2;
    if (stacked) {
      const tot = data.reduce((s, row) => s + row[i], 0);
      const scale = (0.45 + 0.5 * (data[0][(i * 7) % n])) / tot;
      let acc = 0;
      for (let s = 0; s < k; s++) {
        const v = data[s][i] * scale;
        const top = s === k - 1;
        const seg = v * len;
        const color = ctx.c.series[s % ctx.c.series.length];
        const corners = horizontal ? [0, top ? r : 0, top ? r : 0, 0] : [top ? r : 0, top ? r : 0, 0, 0];
        const gap = ctx.t.shape.borderWidth >= 2 ? 0 : 0.8;
        nodes.push(
          horizontal ? (
            <Rect key={`${i}-${s}`} x={plot.x + acc * len} y={c0} width={Math.max(0, seg - gap)} height={barW} cornerRadius={corners} fill={color} listening={false} />
          ) : (
            <Rect key={`${i}-${s}`} x={c0} y={plot.y + plot.h - (acc + v) * len} width={barW} height={Math.max(0, seg - gap)} cornerRadius={corners} fill={color} listening={false} />
          ),
        );
        acc += v;
      }
    } else {
      for (let s = 0; s < k; s++) {
        const v = data[s][i];
        const color = ctx.c.series[s % ctx.c.series.length];
        const off = s * (barW + (k > 1 ? 2 : 0));
        nodes.push(
          horizontal ? (
            <Rect key={`${i}-${s}`} x={plot.x} y={c0 + off} width={v * len} height={barW} cornerRadius={[0, r, r, 0]} fill={color} listening={false} />
          ) : (
            <Rect key={`${i}-${s}`} x={c0 + off} y={plot.y + plot.h - v * len} width={barW} height={v * len} cornerRadius={[r, r, 0, 0]} fill={color} listening={false} />
          ),
        );
        if (k === 1 && !horizontal && barW >= 24 && plot.h >= 110) {
          nodes.push(<Txt key={`t${i}`} x={c0 + off - 8} y={plot.y + plot.h - v * len - size - 3} w={barW + 16} text={short(v * 100)} size={size} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} align="center" />);
        }
        if (k === 1 && horizontal && plot.w > 100 && barW >= 11) {
          nodes.push(<Txt key={`t${i}`} x={plot.x + v * len + 4} y={c0 + off + barW / 2 - size / 2} w={32} text={short(v * 100)} size={size} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} />);
        }
      }
    }
  }

  const horizLabels = horizontal
    ? cats.slice(0, n).map((c, i) => (
        <Txt key={`c${i}`} x={box.x} y={plot.y + slot * i + slot / 2 - size / 2 - 1} w={catW - 6} text={c} size={size} color={ctx.c.muted} family={ctx.fam.body} align="right" />
      ))
    : null;

  return (
    <Group listening={false}>
      {horizontal ? <HGrid ctx={ctx} plot={plot} /> : <Grid ctx={ctx} plot={plot} yLabels={plot.w > 80} />}
      {nodes}
      {horizLabels}
      {!horizontal && plot.h > 30 && <XLabels ctx={ctx} plot={plot} labels={cats.slice(0, n)} mode="between" />}
      {L.legend && <Legend ctx={ctx} box={L.legend} names={names} colors={ctx.c.series} />}
    </Group>
  );
}

/** Rejilla vertical para barras horizontales. */
function HGrid({ ctx, plot }: { ctx: Ctx; plot: Box }) {
  const mode = ctx.t.charts.gridLines;
  if (mode === 'none' || ctx.props.showGrid === false) return null;
  const nodes: ReactNode[] = [];
  for (let i = 0; i <= 4; i++) {
    const x = plot.x + (plot.w * i) / 4;
    nodes.push(<Rect key={i} x={x - 0.5} y={plot.y} width={1} height={plot.h} fill={ctx.c.grid} listening={false} />);
  }
  return <Group listening={false}>{nodes}</Group>;
}

// ---------------------------------------------------------------- líneas y áreas
export function LineChart({ ctx, box, area = false }: { ctx: Ctx; box: Box; area?: boolean }) {
  const k = clamp(Math.round(num(ctx.props, 'series', 2)), 1, 5);
  const legend = wantLegend(ctx, k);
  const L = layoutPlot(ctx, box, { yLabels: true, xLabels: true, legend });
  const plot = L.plot;
  const n = clamp(Math.round(num(ctx.props, 'points', 12)), 3, Math.max(3, Math.floor(plot.w / 8)));
  const data = walkSeries(ctx.rng('line'), n, k);
  const cats = catLabels(ctx, n, 'styles.sample.months');
  const lw = ctx.t.charts.lineWidth;
  const curve = ctx.t.charts.curve;
  const names = seriesNames(ctx, k);
  const toPts = (row: number[]): Pt[] => row.map((v, i) => [plot.x + (plot.w * i) / (n - 1), plot.y + plot.h * (1 - v)]);
  const clampY: [number, number] = [plot.y, plot.y + plot.h];
  const order = Array.from({ length: k }, (_, i) => i);
  const dots = n <= 16 && curve !== 'step' && plot.w / n > 14;
  return (
    <Group listening={false}>
      <Grid ctx={ctx} plot={plot} yLabels={plot.w > 80} vCount={n > 12 ? 7 : n} />
      {area && [...order].reverse().map((s) => (
        <PathArea key={`a${s}`} pts={toPts(data[s])} curve={curve} color={ctx.c.series[s % ctx.c.series.length]} base={plot.y + plot.h} top={plot.y} opacity={ctx.t.charts.areaOpacity * (k > 1 ? 1.1 : 1.6)} clampY={clampY} />
      ))}
      {order.map((s) => (
        <PathLine key={`l${s}`} pts={toPts(data[s])} curve={curve} color={ctx.c.series[s % ctx.c.series.length]} width={lw} clampY={clampY} />
      ))}
      {dots &&
        order.map((s) =>
          toPts(data[s]).map((p, i) => <Dot key={`d${s}-${i}`} x={p[0]} y={p[1]} r={Math.max(2.2, lw * 1.1)} fill={ctx.c.surface} stroke={ctx.c.series[s % ctx.c.series.length]} sw={Math.max(1.2, lw * 0.7)} />),
        )}
      {plot.h > 30 && <XLabels ctx={ctx} plot={plot} labels={cats} mode="at" />}
      {L.legend && <Legend ctx={ctx} box={L.legend} names={names} colors={ctx.c.series} />}
    </Group>
  );
}

// ---------------------------------------------------------------- dispersión
export function ScatterChart({ ctx, box }: { ctx: Ctx; box: Box }) {
  const k = clamp(Math.round(num(ctx.props, 'series', 2)), 1, 4);
  const legend = wantLegend(ctx, k);
  const L = layoutPlot(ctx, box, { yLabels: true, xLabels: true, legend });
  const plot = L.plot;
  const perSeries = clamp(Math.round(num(ctx.props, 'points', 30)), 3, 120);
  const rng = ctx.rng('scatter');
  const r = clamp(Math.min(plot.w, plot.h) / 45, 2.2, 5.5);
  const dots: ReactNode[] = [];
  const names = seriesNames(ctx, k);
  const bordered = ctx.t.shape.borderWidth >= 2;
  for (let s = 0; s < k; s++) {
    const color = ctx.c.series[s % ctx.c.series.length];
    const slope = 0.45 + rng() * 0.4;
    const base = 0.05 + s * 0.12;
    for (let i = 0; i < perSeries; i++) {
      const x = rng();
      const y = clamp(base + slope * x + (rng() - 0.5) * 0.34, 0.04, 0.97);
      dots.push(<Circle key={`${s}-${i}`} x={plot.x + 6 + x * (plot.w - 12)} y={plot.y + plot.h - y * plot.h} radius={r} fill={color} opacity={0.82} stroke={bordered ? ctx.c.text : undefined} strokeWidth={bordered ? 1 : 0} listening={false} />);
    }
  }
  const xl = Array.from({ length: 6 }, (_, i) => short(i * 20));
  return (
    <Group listening={false}>
      <Grid ctx={ctx} plot={{ ...plot }} yLabels={plot.w > 80} vCount={ctx.t.charts.gridLines === 'both' ? 6 : 0} />
      {dots}
      {plot.h > 30 && <XLabels ctx={ctx} plot={plot} labels={xl} mode="at" />}
      {L.legend && <Legend ctx={ctx} box={L.legend} names={names} colors={ctx.c.series} round />}
    </Group>
  );
}

// ---------------------------------------------------------------- minigráfica
export function Spark({ ctx, box, color, salt = 'spark', fill = true, dot = true }: { ctx: Ctx; box: Box; color: string; salt?: string; fill?: boolean; dot?: boolean }) {
  if (box.w < 16 || box.h < 8) return null;
  const n = clamp(Math.round(num(ctx.props, 'points', 18)), 4, Math.max(4, Math.floor(box.w / 3)));
  const row = walkSeries(ctx.rng(salt), n, 1)[0];
  const inset = 2;
  const pts: Pt[] = row.map((v, i) => [box.x + (box.w * i) / (n - 1), box.y + inset + (box.h - inset * 2) * (1 - v)]);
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
