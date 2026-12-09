// Gráficas circulares: pastel, dona, velocímetro y completitud (anillo o barra).
import type { ReactNode } from 'react';
import { Group, Wedge } from 'react-konva';
import { readableOn } from '../color';
import { shares } from '../seed';
import { bool, num, str, type Box, type Ctx } from '../theme';
import { RRect, Ring, Txt } from '../prims';
import { Legend, labelSize } from './axes';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function sliceNames(ctx: Ctx): string[] {
  const l = ctx.list('items', 'styles.sample.cats');
  return l.slice(0, 6);
}

/** Reparte el espacio entre el gráfico (cuadrado a la izquierda) y la leyenda vertical (derecha). */
function splitLegend(ctx: Ctx, box: Box, names: string[]): { chart: Box; legend: Box | null } {
  const v = bool(ctx.props, 'showLegend');
  const wide = box.w >= box.h * 1.35 && box.w >= 200;
  const show = v === undefined ? wide : v && box.w >= 120;
  if (!show) return { chart: box, legend: null };
  const lw = Math.min(box.w * 0.42, Math.max(...names.map((n) => n.length)) * labelSize(ctx) * 0.58 + 30);
  return { chart: { x: box.x, y: box.y, w: box.w - lw - 8, h: box.h }, legend: { x: box.x + box.w - lw, y: box.y, w: lw, h: box.h } };
}

function VLegend({ ctx, box, names, colors }: { ctx: Ctx; box: Box; names: string[]; colors: string[] }) {
  const size = labelSize(ctx);
  const rowH = Math.max(size + 8, 16);
  const rows = Math.min(names.length, Math.max(1, Math.floor(box.h / rowH)));
  const y0 = box.y + (box.h - rows * rowH) / 2;
  return (
    <Group listening={false}>
      {names.slice(0, rows).map((n, i) => (
        <Legend key={i} ctx={ctx} box={{ x: box.x, y: y0 + i * rowH, w: box.w, h: rowH }} names={[n]} colors={[colors[i % colors.length]]} round />
      ))}
    </Group>
  );
}

// ---------------------------------------------------------------- pastel
export function PieChart({ ctx, box, donut = false }: { ctx: Ctx; box: Box; donut?: boolean }) {
  const names = sliceNames(ctx);
  const n = clamp(names.length, 2, 6);
  const { chart, legend } = splitLegend(ctx, box, names);
  const r = Math.max(4, Math.min(chart.w, chart.h) / 2 - 3);
  const cx = chart.x + chart.w / 2;
  const cy = chart.y + chart.h / 2;
  const sh = shares(ctx.rng(donut ? 'donut' : 'pie'), n);
  const bordered = ctx.t.shape.borderWidth >= 2;
  const gapColor = bordered ? ctx.c.border : ctx.c.surface;
  const nodes: ReactNode[] = [];
  let a = -90;
  const thick = r * clamp(ctx.t.charts.donutThickness, 0.12, 0.6);
  for (let i = 0; i < n; i++) {
    const sweep = sh[i] * 360;
    const color = ctx.c.series[i % ctx.c.series.length];
    if (donut) {
      const gap = n > 1 && sweep > 6 ? 1.2 : 0;
      nodes.push(<Ring key={i} cx={cx} cy={cy} r={r} thick={thick} from={a + gap / 2} to={a + sweep - gap / 2} color={color} />);
    } else {
      nodes.push(<Wedge key={i} x={cx} y={cy} radius={r} angle={sweep} rotation={a} fill={color} stroke={gapColor} strokeWidth={bordered ? ctx.t.shape.borderWidth : 1.5} listening={false} />);
      if (r > 46 && sh[i] > 0.09) {
        const mid = ((a + sweep / 2) * Math.PI) / 180;
        const lx = cx + Math.cos(mid) * r * 0.62;
        const ly = cy + Math.sin(mid) * r * 0.62;
        nodes.push(<Txt key={`t${i}`} x={lx - 20} y={ly - 7} w={40} text={`${Math.round(sh[i] * 100)}%`} size={labelSize(ctx)} color={readableOn(color)} family={ctx.fam.number} weight={ctx.nw} align="center" />);
      }
    }
    a += sweep;
  }
  const inner = r - thick;
  return (
    <Group listening={false}>
      {nodes}
      {donut && inner > 22 && (
        <>
          <Txt x={cx - inner} y={cy - inner * 0.42} w={inner * 2} h={inner * 0.6} valign="middle" align="center" text={str(ctx.props, 'value', '1,284')} size={clamp(inner * 0.5, 10, ctx.t.typography.kpiSize)} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} />
          {inner > 34 && <Txt x={cx - inner} y={cy + inner * 0.18} w={inner * 2} text={ctx.tr('styles.sample.total')} size={labelSize(ctx)} color={ctx.c.muted} family={ctx.fam.body} align="center" />}
        </>
      )}
      {legend && <VLegend ctx={ctx} box={legend} names={names.slice(0, n)} colors={ctx.c.series} />}
    </Group>
  );
}

// ---------------------------------------------------------------- velocímetro
export function GaugeChart({ ctx, box }: { ctx: Ctx; box: Box }) {
  const p = clamp(num(ctx.props, 'progress', 72), 0, 100) / 100;
  const size = labelSize(ctx);
  const labelH = size + 6;
  const r = Math.max(8, Math.min(box.w / 2 - 4, box.h - labelH - 6));
  const cx = box.x + box.w / 2;
  const cy = box.y + (box.h - labelH + r) / 2;
  const thick = clamp(r * clamp(ctx.t.charts.donutThickness, 0.18, 0.5), 6, 40);
  const cap = ctx.t.shape.radius > 3 ? 'round' : 'butt';
  const valueText = str(ctx.props, 'value', `${Math.round(p * 100)}%`);
  return (
    <Group listening={false}>
      <Ring cx={cx} cy={cy} r={r} thick={thick} from={180} to={360} color={ctx.c.track} cap={cap} />
      <Ring cx={cx} cy={cy} r={r} thick={thick} from={180} to={180 + 180 * p} color={ctx.c.primary} cap={cap} />
      <Txt x={cx - r * 0.7} y={cy - r * 0.5} w={r * 1.4} h={r * 0.5} valign="middle" align="center" text={valueText} size={clamp(r * 0.42, 10, ctx.t.typography.kpiSize)} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} />
      {box.h > 60 && (
        <>
          <Txt x={cx - r + thick / 2 - 20} y={cy + 4} w={40} text="0" size={size} color={ctx.c.muted} family={ctx.fam.number} align="center" />
          <Txt x={cx + r - thick / 2 - 20} y={cy + 4} w={40} text={str(ctx.props, 'maxLabel', '100')} size={size} color={ctx.c.muted} family={ctx.fam.number} align="center" />
        </>
      )}
    </Group>
  );
}

// ---------------------------------------------------------------- completitud
export function ProgressChart({ ctx, box }: { ctx: Ctx; box: Box }) {
  const p = clamp(num(ctx.props, 'progress', 72), 0, 100);
  const text = `${Math.round(p)}%`;
  const size = labelSize(ctx);
  if (ctx.props.orientation === 'horizontal') {
    const bh = clamp(box.h * 0.22, 8, 26);
    const y = box.y + (box.h - bh) / 2 + size * 0.5;
    const r = ctx.t.shape.radius > 3 ? bh / 2 : 0;
    return (
      <Group listening={false}>
        <Txt x={box.x} y={y - size * 2.4} w={box.w} text={text} size={clamp(box.h * 0.3, 11, ctx.t.typography.kpiSize)} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} />
        <RRect x={box.x} y={y} w={box.w} h={bh} r={r} fill={ctx.c.track} />
        <RRect x={box.x} y={y} w={Math.max(bh * 0.6, (box.w * p) / 100)} h={bh} r={r} fill={ctx.c.primary} />
      </Group>
    );
  }
  const wide = box.w > box.h * 1.9 && box.h > 50;
  const ringBox: Box = wide ? { x: box.x, y: box.y, w: box.h, h: box.h } : box;
  const r = Math.max(6, Math.min(ringBox.w, ringBox.h) / 2 - 3);
  const cx = ringBox.x + ringBox.w / 2;
  const cy = ringBox.y + ringBox.h / 2;
  const thick = clamp(r * ctx.t.charts.donutThickness * 0.55, 5, 28);
  const cap = ctx.t.shape.radius > 3 ? 'round' : 'butt';
  const inner = r - thick;
  return (
    <Group listening={false}>
      <Ring cx={cx} cy={cy} r={r} thick={thick} from={0} to={359.99} color={ctx.c.track} />
      <Ring cx={cx} cy={cy} r={r} thick={thick} from={-90} to={-90 + 3.6 * p} color={ctx.c.primary} cap={cap} />
      {!wide && inner > 14 && <Txt x={cx - inner} y={cy - inner} w={inner * 2} h={inner * 2} valign="middle" align="center" text={text} size={clamp(inner * 0.62, 10, ctx.t.typography.kpiSize + 6)} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} />}
      {wide && (
        <>
          <Txt x={ringBox.x + ringBox.w + 14} y={cy - ctx.t.typography.kpiSize * 0.8} w={box.w - ringBox.w - 14} text={text} size={ctx.t.typography.kpiSize} color={ctx.c.text} family={ctx.fam.number} weight={ctx.nw} />
          <Txt x={ringBox.x + ringBox.w + 14} y={cy + ctx.t.typography.kpiSize * 0.35} w={box.w - ringBox.w - 14} text={ctx.tr('styles.sample.completed')} size={size} color={ctx.c.muted} family={ctx.fam.body} />
        </>
      )}
    </Group>
  );
}
