// Ejes, rejilla y leyenda compartidos por las gráficas cartesianas.
import type { ReactNode } from 'react';
import { Circle, Group, Rect } from 'react-konva';
import { bool, short, type Box, type Ctx } from '../theme';
import { HLine, Txt, VLine } from '../prims';

export const labelSize = (ctx: Ctx) => Math.max(8, Math.round(ctx.base - 2));

/** ¿Se dibuja la rejilla? Depende del estilo (charts.gridLines) y de la prop showGrid. */
export function gridMode(ctx: Ctx): 'none' | 'horizontal' | 'both' {
  if (bool(ctx.props, 'showGrid') === false) return 'none';
  return ctx.t.charts.gridLines;
}

/** Decide si lleva leyenda: showLegend manda; si no está, solo cuando hay varias series y cabe. */
export function wantLegend(ctx: Ctx, count: number): boolean {
  const v = bool(ctx.props, 'showLegend');
  if (v === false) return false;
  if (v === true) return ctx.h >= 90 && ctx.w >= 120;
  return count > 1 && ctx.h >= 170 && ctx.w >= 200;
}

/** Texto estimado (px) de una cadena: las fuentes varían, usamos un promedio. */
export const textW = (s: string, size: number, mono = false) => s.length * size * (mono ? 0.6 : 0.55);

export function Legend({ ctx, box, names, colors, round }: { ctx: Ctx; box: Box; names: string[]; colors: string[]; round?: boolean }) {
  const size = labelSize(ctx);
  const sw = Math.max(7, Math.round(size * 0.8));
  const nodes: ReactNode[] = [];
  let x = box.x;
  const mono = /mono/i.test(ctx.fam.body);
  for (let i = 0; i < names.length; i++) {
    const tw = textW(names[i], size, mono);
    if (x + sw + 4 + Math.min(tw, 60) > box.x + box.w) break;
    const room = Math.min(tw + 2, box.x + box.w - x - sw - 4);
    nodes.push(
      <Group key={i} listening={false}>
        {round ? (
          <Circle x={x + sw / 2} y={box.y + box.h / 2} radius={sw / 2} fill={colors[i % colors.length]} listening={false} />
        ) : (
          <Rect x={x} y={box.y + box.h / 2 - sw / 2} width={sw} height={sw} cornerRadius={ctx.t.shape.radius > 6 ? 2 : 0} fill={colors[i % colors.length]} listening={false} />
        )}
        <Txt x={x + sw + 4} y={box.y} w={room} h={box.h} valign="middle" text={names[i]} size={size} color={ctx.c.muted} family={ctx.fam.body} />
      </Group>,
    );
    x += sw + 4 + tw + 14;
  }
  return <Group listening={false}>{nodes}</Group>;
}

export interface PlotLayout {
  plot: Box; // área donde se dibujan los datos
  legend: Box | null;
}

/** Reparte el espacio: leyenda abajo, etiquetas del eje Y a la izquierda y del eje X abajo. */
export function layoutPlot(ctx: Ctx, box: Box, opts: { yLabels: boolean; xLabels: boolean; legend: boolean; yLabelText?: string }): PlotLayout {
  const size = labelSize(ctx);
  const legendH = opts.legend ? size + 10 : 0;
  const xH = opts.xLabels ? size + 6 : 0;
  const yW = opts.yLabels ? Math.round(textW(opts.yLabelText ?? '100', size) + 8) : 0;
  const plot: Box = { x: box.x + yW, y: box.y + 3, w: Math.max(4, box.w - yW), h: Math.max(4, box.h - xH - legendH - 3) };
  return { plot, legend: opts.legend ? { x: box.x, y: box.y + box.h - legendH + 2, w: box.w, h: legendH - 2 } : null };
}

/** Rejilla horizontal (y) y/o vertical (x) + etiquetas del eje Y (0..max). */
export function Grid({ ctx, plot, ticks: wanted = 4, yLabels: wantY, vCount = 0, maxValue = 100 }: { ctx: Ctx; plot: Box; ticks?: number; yLabels: boolean; vCount?: number; maxValue?: number }) {
  const mode = gridMode(ctx);
  const size = labelSize(ctx);
  // con poca altura se usan menos divisiones para que las cifras del eje no se encimen
  const ticks = Math.max(1, Math.min(wanted, Math.floor(plot.h / (size + 8))));
  const yLabels = wantY && plot.h >= size * 2 + 6;
  const nodes: ReactNode[] = [];
  for (let i = 0; i <= ticks; i++) {
    const y = plot.y + plot.h - (plot.h * i) / ticks;
    if (mode !== 'none') nodes.push(<HLine key={`h${i}`} x1={plot.x} x2={plot.x + plot.w} y={y} color={ctx.c.grid} w={1} dash={i > 0 && ctx.t.family === 'terminal' ? [2, 3] : undefined} />);
    if (yLabels) nodes.push(<Txt key={`l${i}`} x={plot.x - 36 - 4} y={y - size / 2 - 1} w={36} text={short((maxValue * i) / ticks)} size={size} color={ctx.c.muted} family={ctx.fam.number} align="right" />);
  }
  if (mode === 'both' && vCount > 1) {
    for (let i = 0; i < vCount; i++) {
      const x = plot.x + (plot.w * i) / (vCount - 1);
      nodes.push(<VLine key={`v${i}`} x={x} y1={plot.y} y2={plot.y + plot.h} color={ctx.c.grid} w={1} />);
    }
  }
  return <Group listening={false}>{nodes}</Group>;
}

/** Etiquetas del eje X. `between` = centradas en cada casilla (barras); `at` = sobre cada punto (líneas). */
export function XLabels({ ctx, plot, labels, mode }: { ctx: Ctx; plot: Box; labels: string[]; mode: 'between' | 'at' }) {
  const size = labelSize(ctx);
  const n = labels.length;
  if (n === 0) return null;
  const slot = mode === 'between' ? plot.w / n : n > 1 ? plot.w / (n - 1) : plot.w;
  const longest = Math.max(...labels.map((l) => l.length));
  const step = Math.max(1, Math.ceil((longest * size * 0.6 + 6) / slot));
  const nodes: ReactNode[] = [];
  for (let i = 0; i < n; i += step) {
    const cx = mode === 'between' ? plot.x + slot * (i + 0.5) : plot.x + slot * i;
    const w = Math.max(slot * step, 24);
    const left = mode === 'at' && i === 0;
    nodes.push(<Txt key={i} x={left ? plot.x : cx - w / 2} y={plot.y + plot.h + 4} w={w} text={labels[i]} size={size} color={ctx.c.muted} family={ctx.fam.body} align={left ? 'left' : 'center'} />);
  }
  return <Group listening={false}>{nodes}</Group>;
}
