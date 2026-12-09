// Moldes de datos que no son ejes cartesianos ni círculos: embudo, mapa de calor, mapa y tabla.
import type { ReactNode } from 'react';
import { Group, Line, Rect } from 'react-konva';
import { mix, readableOn } from '../color';
import { descending, mulberry32, hashString, rngFor } from '../seed';
import { num, short, type Box, type Ctx } from '../theme';
import { HLine, RRect, Txt } from '../prims';
import { labelSize } from './axes';
import { levelsFromView, type DataView } from '../dataView';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- embudo
export function FunnelChart({ ctx, box }: { ctx: Ctx; box: Box }) {
  const names = ctx.list('items', 'styles.sample.funnel').slice(0, 7);
  const n = Math.max(2, names.length);
  const gap = ctx.t.shape.borderWidth >= 2 ? 4 : 3;
  const stageH = Math.max(6, (box.h - gap * (n - 1)) / n);
  const raw = descending(ctx.rng('funnel'), n);
  const widths = raw.map((v) => 0.3 + 0.7 * v);
  const size = labelSize(ctx);
  const nodes: ReactNode[] = [];
  const cx = box.x + box.w / 2;
  const bordered = ctx.t.shape.borderWidth >= 2;
  for (let i = 0; i < n; i++) {
    const top = widths[i] * box.w;
    const bottom = (widths[i + 1] ?? widths[i] * 0.82) * box.w;
    const y = box.y + i * (stageH + gap);
    const fill = ctx.c.series.length > 1 && ctx.t.family === 'suave' ? ctx.c.series[i % ctx.c.series.length] : mix(ctx.c.primary, ctx.c.surface, (i / n) * 0.55);
    nodes.push(
      <Line key={i} points={[cx - top / 2, y, cx + top / 2, y, cx + bottom / 2, y + stageH, cx - bottom / 2, y + stageH]} closed fill={fill} stroke={bordered ? ctx.c.border : undefined} strokeWidth={bordered ? ctx.t.shape.borderWidth : 0} lineJoin="round" listening={false} />,
    );
    if (stageH >= size + 2) {
      nodes.push(
        <Txt key={`t${i}`} x={cx - bottom / 2 + 4} y={y} w={Math.max(10, bottom - 8)} h={stageH} valign="middle" align="center" text={`${names[i] ?? ''}  ${short(raw[i] * 12400)}`} size={size} weight={ctx.hw} color={readableOn(fill)} family={ctx.fam.body} />,
      );
    }
  }
  return <Group listening={false}>{nodes}</Group>;
}

// ---------------------------------------------------------------- mapa de calor
export function HeatmapChart({ ctx, box }: { ctx: Ctx; box: Box }) {
  const cols = clamp(Math.round(num(ctx.props, 'columns', 7)), 2, 24);
  const rows = clamp(Math.round(num(ctx.props, 'rows', 5)), 1, 16);
  const size = labelSize(ctx);
  const days = ctx.list('items', 'styles.sample.days');
  const cats = ctx.list('rowNames', 'styles.sample.cats');
  const showTop = box.h >= 90;
  const showLeft = box.w >= 170;
  const left = showLeft ? Math.min(box.w * 0.25, Math.max(...cats.map((c) => c.length)) * size * 0.58 + 8) : 0;
  const top = showTop ? size + 6 : 0;
  const gx = box.x + left;
  const gy = box.y + top;
  const gw = box.w - left;
  const gh = box.h - top;
  const gap = ctx.t.shape.borderWidth >= 2 ? 3 : 2;
  const cw = (gw - gap * (cols - 1)) / cols;
  const ch = (gh - gap * (rows - 1)) / rows;
  const rng = ctx.rng('heat');
  const lo = mix(ctx.c.surface, ctx.c.primary, 0.1);
  const r = ctx.t.shape.radius > 6 ? Math.min(4, cw / 3, ch / 3) : 0;
  const nodes: ReactNode[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const v = rng();
      const t = Math.pow(v, 1.3);
      nodes.push(<RRect key={`${j}-${i}`} x={gx + i * (cw + gap)} y={gy + j * (ch + gap)} w={Math.max(1, cw)} h={Math.max(1, ch)} r={r} fill={mix(lo, ctx.c.primary, t)} />);
    }
  }
  const labels: ReactNode[] = [];
  if (showTop) for (let i = 0; i < cols; i++) if (cw >= size * 1.6 || i % 2 === 0) labels.push(<Txt key={`c${i}`} x={gx + i * (cw + gap) - 6} y={box.y} w={cw + 12} text={days[i % days.length]} size={size} color={ctx.c.muted} family={ctx.fam.body} align="center" />);
  if (showLeft) for (let j = 0; j < rows; j++) if (ch >= size + 1) labels.push(<Txt key={`r${j}`} x={box.x} y={gy + j * (ch + gap)} w={left - 6} h={ch} valign="middle" text={cats[j % cats.length]} size={size} color={ctx.c.muted} family={ctx.fam.body} align="right" />);
  return (
    <Group listening={false}>
      {nodes}
      {labels}
    </Group>
  );
}

// ---------------------------------------------------------------- mapa (silueta genérica de regiones)
interface Cell {
  pts: number[];
  level: number;
}

const regionCache = new Map<string, { cells: Cell[]; aspect: number }>();
function regionsFor(id: string): { cells: Cell[]; aspect: number } {
  let r = regionCache.get(id);
  if (!r) {
    r = buildRegions(id);
    if (regionCache.size > 200) regionCache.clear();
    regionCache.set(id, r);
  }
  return r;
}

function buildRegions(id: string): { cells: Cell[]; aspect: number } {
  const rng = rngFor(id, 'map');
  const COLS = 9;
  const ROWS = 6;
  // vértices con ruido: las casillas vecinas comparten esquinas y encajan sin huecos
  const vx: number[][] = [];
  const vy: number[][] = [];
  for (let j = 0; j <= ROWS; j++) {
    vx.push([]);
    vy.push([]);
    for (let i = 0; i <= COLS; i++) {
      const edge = i === 0 || j === 0 || i === COLS || j === ROWS;
      vx[j].push(i + (edge ? 0 : (rng() - 0.5) * 0.7));
      vy[j].push(j + (edge ? 0 : (rng() - 0.5) * 0.7));
    }
  }
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const amp = [0.14 + rng() * 0.08, 0.08 + rng() * 0.06, 0.05 + rng() * 0.05];
  const cells: Cell[] = [];
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const cx = (i + 0.5) / COLS - 0.5;
      const cy = (j + 0.5) / ROWS - 0.5;
      const ang = Math.atan2(cy * 1.5, cx);
      const rad = Math.hypot(cx, cy * 1.5) / 0.5;
      const lim = 0.98 + amp[0] * Math.sin(2 * ang + ph[0]) + amp[1] * Math.sin(3 * ang + ph[1]) + amp[2] * Math.sin(5 * ang + ph[2]);
      if (rad > lim) continue;
      cells.push({
        pts: [vx[j][i], vy[j][i], vx[j][i + 1], vy[j][i + 1], vx[j + 1][i + 1], vy[j + 1][i + 1], vx[j + 1][i], vy[j + 1][i]],
        level: Math.floor(rng() * 5),
      });
    }
  }
  return { cells, aspect: COLS / ROWS };
}

export function MapChart({ ctx, box, view }: { ctx: Ctx; box: Box; view?: DataView }) {
  const { cells, aspect } = regionsFor(ctx.el.id);
  const levels = view ? levelsFromView(view, cells.length) : null;
  const size = labelSize(ctx);
  const scaleBar = box.h >= 130 && box.w >= 150;
  const barH = scaleBar ? size + 8 : 0;
  const availH = box.h - barH;
  let mw = Math.min(box.w, availH * aspect);
  let mh = mw / aspect;
  if (mh > availH) {
    mh = availH;
    mw = mh * aspect;
  }
  const ox = box.x + (box.w - mw) / 2;
  const oy = box.y + (availH - mh) / 2;
  const sx = mw / 9;
  const sy = mh / 6;
  const lo = mix(ctx.c.surface, ctx.c.primary, 0.14);
  const colors = [0, 1, 2, 3, 4].map((i) => mix(lo, ctx.c.primary, i / 4));
  const bordered = ctx.t.shape.borderWidth >= 2;
  const barNodes: ReactNode[] = [];
  if (scaleBar) {
    const sw = 18;
    const bx = box.x + (box.w - (sw * 5 + 70)) / 2;
    const by = box.y + box.h - barH + 4;
    barNodes.push(<Txt key="lo" x={bx - 4} y={by - 1} w={30} text={ctx.tr('styles.sample.low')} size={size} color={ctx.c.muted} family={ctx.fam.body} />);
    colors.forEach((c, i) => barNodes.push(<Rect key={i} x={bx + 30 + i * sw} y={by} width={sw} height={size - 1} fill={c} listening={false} />));
    barNodes.push(<Txt key="hi" x={bx + 34 + sw * 5} y={by - 1} w={34} text={ctx.tr('styles.sample.high')} size={size} color={ctx.c.muted} family={ctx.fam.body} />);
  }
  return (
    <Group listening={false}>
      {cells.map((c, i) => (
        <Line key={i} points={c.pts.map((v, k) => (k % 2 === 0 ? ox + v * sx : oy + v * sy))} closed fill={colors[levels ? levels[i] : c.level]} stroke={bordered ? ctx.c.border : ctx.card.fill} strokeWidth={bordered ? 1.5 : 1.2} lineJoin="round" listening={false} />
      ))}
      {barNodes}
    </Group>
  );
}

// ---------------------------------------------------------------- tabla
export function TableChart({ ctx, box }: { ctx: Ctx; box: Box }) {
  const nCols = clamp(Math.round(num(ctx.props, 'columns', 4)), 1, 10);
  const nRowsWanted = clamp(Math.round(num(ctx.props, 'rows', 5)), 1, 40);
  const size = labelSize(ctx) + 1;
  const compact = ctx.t.layout.density === 'compact';
  const rowH = size + (compact ? 7 : 11);
  const headH = size + (compact ? 9 : 13);
  const fit = Math.max(0, Math.floor((box.h - headH) / rowH));
  const nRows = Math.min(nRowsWanted, fit);
  const heads = ctx.list('items', 'styles.sample.cols');
  const names = ctx.list('rowNames', 'styles.sample.names');
  const cats = ctx.list('catNames', 'styles.sample.cats');
  const rng = mulberry32(hashString(ctx.el.id + '|tbl'));
  // Anchos: primera columna más ancha
  const weights = Array.from({ length: nCols }, (_, i) => (i === 0 ? 1.7 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const colW = weights.map((w) => (box.w * w) / total);
  const colX: number[] = [];
  colW.reduce((acc, w, i) => ((colX[i] = acc), acc + w), box.x);
  const cellPad = 8;
  const upper = ctx.t.typography.uppercaseLabels;
  const nodes: ReactNode[] = [];
  nodes.push(<Rect key="head" x={box.x - ctx.pad} y={box.y} width={box.w + ctx.pad * 2} height={headH} fill={ctx.c.surfaceAlt} listening={false} />);
  for (let i = 0; i < nCols; i++) {
    nodes.push(
      <Txt key={`h${i}`} x={colX[i] + cellPad - (i === 0 ? ctx.pad - 2 : 0) } y={box.y} w={colW[i] - cellPad * 2 + (i === 0 ? ctx.pad - 2 : 0)} h={headH} valign="middle" align={i < 2 ? 'left' : 'right'} text={heads[i % heads.length]} size={size - 1} weight={ctx.hw} color={ctx.c.muted} family={ctx.fam.heading} upper={upper} ls={upper ? ctx.t.typography.letterSpacing * 0.5 : 0} />,
    );
  }
  for (let j = 0; j < nRows; j++) {
    const y = box.y + headH + j * rowH;
    nodes.push(<HLine key={`l${j}`} x1={box.x - ctx.pad} x2={box.x + box.w + ctx.pad} y={y} color={ctx.c.grid} />);
    for (let i = 0; i < nCols; i++) {
      let text: string;
      let color = ctx.c.text;
      let align: 'left' | 'right' = 'right';
      let weight = 400;
      let family = ctx.fam.number;
      if (i === 0) {
        text = names[j % names.length];
        align = 'left';
        family = ctx.fam.body;
        weight = 500;
      } else if (i === 1) {
        text = cats[(j + 2) % cats.length];
        align = 'left';
        family = ctx.fam.body;
        color = ctx.c.muted;
      } else if (i % 3 === 0) {
        const d = Math.round((rng() - 0.45) * 220) / 10;
        text = `${d > 0 ? '+' : ''}${d.toFixed(1)}%`;
        color = d >= 0 ? ctx.c.pos : ctx.c.neg;
      } else {
        text = `$${Math.round(2000 + rng() * 98000).toLocaleString('en-US')}`;
      }
      nodes.push(
        <Txt key={`${j}-${i}`} x={colX[i] + cellPad - (i === 0 ? ctx.pad - 2 : 0)} y={y} w={colW[i] - cellPad * 2 + (i === 0 ? ctx.pad - 2 : 0)} h={rowH} valign="middle" align={align} text={text} size={size} weight={weight} color={color} family={family} />,
      );
    }
  }
  return <Group listening={false}>{nodes}</Group>;
}
