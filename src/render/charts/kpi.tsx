// Molde de KPI: título, valor grande, variación con color y mini sparkline opcional.
import { Group } from 'react-konva';
import { alpha } from '../color';
import { bool, str, type Box, type Ctx } from '../theme';
import { Arrow, RRect, Txt } from '../prims';
import { Spark } from './cartesian';
import { labelSize, textW } from './axes';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function DeltaChip({ ctx, x, y, text, dir, maxW }: { ctx: Ctx; x: number; y: number; text: string; dir: 'up' | 'down' | 'flat'; maxW: number }) {
  const size = labelSize(ctx) + 1;
  const color = dir === 'up' ? ctx.c.pos : dir === 'down' ? ctx.c.neg : ctx.c.muted;
  const mono = /mono/i.test(ctx.fam.number);
  const tw = Math.min(textW(text, size, mono) + 2, maxW - size - 8);
  const chip = ctx.t.shape.radius >= 10 || ctx.t.shape.cardStyle === 'filled' || ctx.t.shape.cardStyle === 'glass';
  const h = size + 8;
  const arrowS = size * 0.75;
  const inner = chip ? 8 : 0;
  const total = inner + arrowS + 4 + tw + inner;
  return (
    <Group listening={false}>
      {chip && <RRect x={x} y={y} w={total} h={h} r={ctx.t.shape.radius >= 10 ? h / 2 : 3} fill={alpha(color, ctx.t.mode === 'dark' ? 0.2 : 0.14)} />}
      <Arrow x={x + inner} y={y + (h - arrowS) / 2} s={arrowS} dir={dir} color={color} />
      <Txt x={x + inner + arrowS + 4} y={y} w={tw + 4} h={h} valign="middle" text={text} size={size} weight={ctx.nw >= 700 ? 600 : ctx.nw} color={color} family={ctx.fam.number} />
    </Group>
  );
}

export function Kpi({ ctx, box }: { ctx: Ctx; box: Box }) {
  const value = str(ctx.props, 'value', '1,234');
  const delta = str(ctx.props, 'delta', '');
  const dirRaw = str(ctx.props, 'deltaDirection', 'up');
  const dir: 'up' | 'down' | 'flat' = dirRaw === 'down' ? 'down' : dirRaw === 'flat' ? 'flat' : 'up';
  const spark = bool(ctx.props, 'sparkline') ?? (ctx.w >= 220 && ctx.h >= 100);
  const kpi = ctx.t.typography.kpiSize;
  const small = box.h < 62;
  const sparkW = spark && !small && box.w >= 150 ? box.w * 0.4 : 0;
  const avail = box.w - (sparkW ? sparkW + 8 : 0);

  if (small) {
    // Formato horizontal: valor a la izquierda, variación a la derecha
    const vs = clamp(Math.min(kpi, box.h * 0.8, avail / Math.max(3, value.length * 0.6 + 0.5)), 11, kpi);
    const dw = delta ? Math.min(box.w * 0.4, textW(delta, labelSize(ctx) + 1) + 30) : 0;
    return (
      <Group listening={false}>
        <Txt x={box.x} y={box.y} w={box.w - dw - 4} h={box.h} valign="middle" text={value} size={vs} weight={ctx.nw} color={ctx.c.text} family={ctx.fam.number} />
        {delta && dw > 24 && <DeltaChip ctx={ctx} x={box.x + box.w - dw} y={box.y + (box.h - (labelSize(ctx) + 9)) / 2} text={delta} dir={dir} maxW={dw} />}
      </Group>
    );
  }
  const lines = delta ? 1 : 0;
  const chipH = labelSize(ctx) + 9;
  const vs = clamp(Math.min(kpi, (box.h - lines * (chipH + 6)) * 0.85, avail / Math.max(3, value.length * 0.58 + 0.4)), 12, kpi);
  const blockH = vs * 1.12 + lines * (chipH + 6);
  const top = box.y + Math.max(0, (box.h - blockH) / 2);
  return (
    <Group listening={false}>
      <Txt x={box.x} y={top} w={avail} h={vs * 1.12} valign="middle" text={value} size={vs} weight={ctx.nw} color={ctx.c.text} family={ctx.fam.number} />
      {delta && <DeltaChip ctx={ctx} x={box.x} y={top + vs * 1.12 + 6} text={delta} dir={dir} maxW={avail} />}
      {sparkW > 0 && <Spark ctx={ctx} box={{ x: box.x + box.w - sparkW, y: box.y + box.h * 0.28, w: sparkW, h: Math.min(box.h * 0.55, 56) }} color={dir === 'down' ? ctx.c.neg : ctx.c.primary} />}
    </Group>
  );
}
