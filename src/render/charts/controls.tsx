// Moldes de control y navegación: encabezado, menú lateral, pestañas, filtros, leyenda, botón y buscador.
import type { ReactNode } from 'react';
import { Circle, Group, Line, Rect } from 'react-konva';
import { alpha, readableOn } from '../color';
import { num, str, type Ctx } from '../theme';
import { Dot, HLine, RRect, Txt } from '../prims';
import { Legend, labelSize, textW } from './axes';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function SearchIcon({ x, y, s, color }: { x: number; y: number; s: number; color: string }) {
  const r = s * 0.36;
  return (
    <Group listening={false}>
      <Circle x={x + r + 0.5} y={y + r + 0.5} radius={r} stroke={color} strokeWidth={Math.max(1.4, s * 0.12)} listening={false} />
      <Line points={[x + r * 1.75, y + r * 1.75, x + s - 1, y + s - 1]} stroke={color} strokeWidth={Math.max(1.4, s * 0.12)} lineCap="round" listening={false} />
    </Group>
  );
}

function Chevron({ x, y, s, color }: { x: number; y: number; s: number; color: string }) {
  return <Line points={[x - s, y - s / 2, x, y + s / 2, x + s, y - s / 2]} stroke={color} strokeWidth={1.6} lineCap="round" lineJoin="round" listening={false} />;
}

function CalendarIcon({ x, y, s, color }: { x: number; y: number; s: number; color: string }) {
  const sw = Math.max(1.2, s * 0.1);
  return (
    <Group listening={false}>
      <Rect x={x} y={y + s * 0.12} width={s} height={s * 0.88} cornerRadius={2} stroke={color} strokeWidth={sw} listening={false} />
      <Line points={[x, y + s * 0.4, x + s, y + s * 0.4]} stroke={color} strokeWidth={sw} listening={false} />
      <Line points={[x + s * 0.28, y, x + s * 0.28, y + s * 0.24]} stroke={color} strokeWidth={sw} lineCap="round" listening={false} />
      <Line points={[x + s * 0.72, y, x + s * 0.72, y + s * 0.24]} stroke={color} strokeWidth={sw} lineCap="round" listening={false} />
    </Group>
  );
}

/** Opción activa de Pestañas / Menú lateral: props.active (índice, desde 0); sin ella, la primera. */
export function activeOf(ctx: Ctx, count: number): number {
  const a = Math.round(num(ctx.props, 'active', 0));
  return a >= 0 && a < count ? a : 0;
}

// ---------------------------------------------------------------- encabezado
export function HeaderBar({ ctx }: { ctx: Ctx }) {
  const { w, h } = ctx;
  const pad = Math.min(ctx.t.layout.padding + 4, h * 0.4, w * 0.1);
  const logo = clamp(h * 0.46, 14, 34);
  const showLogo = h >= 36 && w >= 160;
  const title = ctx.el.label;
  const size = clamp(h * 0.34, ctx.base + 1, 26);
  const tx = pad + (showLogo ? logo + 10 : 0);
  const rightItems: ReactNode[] = [];
  let rx = w - pad;
  if (w >= 360 && h >= 34) {
    const av = clamp(h * 0.5, 16, 34);
    rx -= av;
    rightItems.push(<Circle key="av" x={rx + av / 2} y={h / 2} radius={av / 2} fill={ctx.c.accent} listening={false} />);
    rightItems.push(<Txt key="avt" x={rx} y={h / 2 - av / 2} w={av} h={av} valign="middle" align="center" text="MD" size={Math.max(8, av * 0.34)} weight={700} color={readableOn(ctx.c.accent)} family={ctx.fam.heading} />);
    rx -= 14;
  }
  if (w >= 640 && h >= 34) {
    const sw = Math.min(220, w * 0.25);
    const sh = clamp(h * 0.52, 20, 34);
    rx -= sw;
    rightItems.push(<RRect key="s" x={rx} y={(h - sh) / 2} w={sw} h={sh} r={ctx.t.shape.radius >= 10 ? sh / 2 : Math.min(ctx.t.shape.radius, 6)} fill={ctx.c.surfaceAlt} stroke={ctx.c.border} sw={ctx.t.shape.borderWidth >= 2 ? 1.5 : 0} />);
    rightItems.push(<SearchIcon key="si" x={rx + 10} y={h / 2 - 6} s={12} color={ctx.c.muted} />);
    rightItems.push(<Txt key="st" x={rx + 28} y={(h - sh) / 2} w={sw - 36} h={sh} valign="middle" text={ctx.tr('styles.sample.search')} size={ctx.base} color={ctx.c.muted} family={ctx.fam.body} />);
    rx -= 14;
  }
  return (
    <Group listening={false}>
      {showLogo && <RRect x={pad} y={(h - logo) / 2} w={logo} h={logo} r={Math.min(ctx.t.shape.radius, logo / 3)} fill={ctx.c.primary} />}
      <Txt x={tx} y={0} w={Math.max(10, rx - tx)} h={h} valign="middle" text={title} size={size} weight={ctx.hw} color={ctx.c.text} family={ctx.fam.heading} upper={ctx.t.typography.uppercaseLabels} ls={ctx.t.typography.letterSpacing * 0.6} />
      {rightItems}
    </Group>
  );
}

// ---------------------------------------------------------------- menú lateral
export function SidebarMenu({ ctx }: { ctx: Ctx }) {
  const { w, h } = ctx;
  const pad = ctx.pad + 2;
  const items = ctx.list('items', 'styles.sample.menu').slice(0, 14);
  const size = ctx.base + 1;
  const rowH = clamp(size * 2.5, 24, 40);
  const brand = h >= 150 && ctx.el.label;
  const brandH = brand ? 40 : 0;
  const nodes: ReactNode[] = [];
  const maxRows = Math.max(0, Math.floor((h - pad * 2 - brandH - (h > 320 ? 48 : 0)) / rowH));
  const compact = w < 90;
  items.slice(0, maxRows).forEach((it, i) => {
    const y = pad + brandH + i * rowH;
    const active = i === activeOf(ctx, items.length);
    const color = active ? ctx.c.primary : ctx.c.muted;
    nodes.push(
      active ? <RRect key={`b${i}`} x={pad - 4} y={y} w={w - pad * 2 + 8} h={rowH - 4} r={Math.min(ctx.t.shape.radius, 10)} fill={alpha(ctx.c.primary, ctx.t.mode === 'dark' ? 0.2 : 0.12)} stroke={ctx.c.primary} sw={ctx.t.shape.borderWidth >= 2 ? 1.5 : 0} /> : null,
      <RRect key={`i${i}`} x={pad + 4} y={y + (rowH - 4) / 2 - 5} w={10} h={10} r={ctx.t.shape.radius >= 6 ? 3 : 0} fill={active ? color : undefined} stroke={color} sw={1.5} />,
    );
    if (!compact) nodes.push(<Txt key={`t${i}`} x={pad + 24} y={y} w={w - pad * 2 - 24} h={rowH - 4} valign="middle" text={it} size={size} weight={active ? ctx.hw : 500} color={active ? ctx.c.primary : ctx.c.text} family={ctx.fam.body} />);
  });
  return (
    <Group listening={false}>
      {brand && (
        <>
          <RRect x={pad} y={pad} w={26} h={26} r={Math.min(ctx.t.shape.radius, 8)} fill={ctx.c.primary} />
          {!compact && <Txt x={pad + 36} y={pad} w={w - pad * 2 - 36} h={26} valign="middle" text={ctx.el.label} size={size + 1} weight={ctx.hw} color={ctx.c.text} family={ctx.fam.heading} upper={ctx.t.typography.uppercaseLabels} ls={ctx.t.typography.letterSpacing * 0.6} />}
        </>
      )}
      {nodes}
      {h > 320 && (
        <>
          <HLine x1={pad} x2={w - pad} y={h - pad - 38} color={ctx.c.grid} />
          <Circle x={pad + 14} y={h - pad - 12} radius={13} fill={ctx.c.accent} listening={false} />
          {!compact && <Txt x={pad + 36} y={h - pad - 24} w={w - pad * 2 - 36} h={24} valign="middle" text={ctx.tr('styles.sample.profile')} size={size} color={ctx.c.muted} family={ctx.fam.body} />}
        </>
      )}
    </Group>
  );
}

// ---------------------------------------------------------------- pestañas
export function TabsBar({ ctx }: { ctx: Ctx }) {
  const { w, h } = ctx;
  const items = ctx.list('items', 'styles.sample.tabs').slice(0, 8);
  const size = ctx.base + 1;
  const mono = /mono/i.test(ctx.fam.body);
  const pill = ctx.t.shape.radius >= 12;
  const gap = pill ? 4 : 16;
  const padX = pill ? 12 : 4;
  const nodes: ReactNode[] = [];
  const upper = ctx.t.typography.uppercaseLabels;
  let x = ctx.pad;
  const ph = clamp(h - 12, 18, 34);
  items.forEach((it, i) => {
    const isActive = i === activeOf(ctx, items.length);
    // la opción activa va en negritas: ocupa más que las demás (si no, «Resumen» se cortaba como «Resum…»)
    const tw = textW(upper ? it.toUpperCase() : it, size, mono) * ((upper ? 1.22 : 1.08) + (isActive ? 0.1 : 0)) + (upper ? it.length * ctx.t.typography.letterSpacing * 0.6 : 0);
    const iw = tw + padX * 2;
    if (x + Math.min(iw, 40) > w - ctx.pad) return;
    const room = Math.min(iw, w - ctx.pad - x);
    const active = i === activeOf(ctx, items.length);
    if (pill) {
      if (active) nodes.push(<RRect key={`p${i}`} x={x} y={(h - ph) / 2} w={room} h={ph} r={ph / 2} fill={ctx.c.primary} />);
      nodes.push(<Txt key={`t${i}`} x={x} y={(h - ph) / 2} w={room} h={ph} valign="middle" align="center" text={it} size={size} weight={active ? ctx.hw : 500} color={active ? readableOn(ctx.c.primary) : ctx.c.muted} family={ctx.fam.body} upper={upper} ls={ctx.t.typography.letterSpacing * 0.6} />);
    } else {
      nodes.push(<Txt key={`t${i}`} x={x} y={0} w={room} h={h - 3} valign="middle" align="center" text={it} size={size} weight={active ? ctx.hw : 500} color={active ? ctx.c.text : ctx.c.muted} family={ctx.fam.body} upper={upper} ls={ctx.t.typography.letterSpacing * 0.6} />);
      if (active) nodes.push(<Rect key={`u${i}`} x={x} y={h - Math.max(3, ctx.t.shape.borderWidth + 1) - 1} width={room} height={Math.max(3, ctx.t.shape.borderWidth + 1)} fill={ctx.c.primary} listening={false} />);
    }
    x += room + gap;
  });
  return <Group listening={false}>{nodes}</Group>;
}

// ---------------------------------------------------------------- filtros
export function FilterDropdown({ ctx }: { ctx: Ctx }) {
  const { w, h } = ctx;
  const pad = Math.min(ctx.t.layout.padding, w * 0.1);
  const value = str(ctx.props, 'value', ctx.tr('styles.sample.all'));
  const twoLines = h >= 46 && ctx.el.label;
  const ls = labelSize(ctx);
  const up = ctx.t.typography.uppercaseLabels;
  return (
    <Group listening={false}>
      {twoLines ? (
        <>
          <Txt x={pad} y={h / 2 - ls - 5} w={w - pad * 2 - 16} h={ls + 3} text={ctx.el.label} size={ls} color={ctx.c.muted} family={ctx.fam.body} upper={up} ls={ctx.t.typography.letterSpacing * 0.5} valign="bottom" />
          <Txt x={pad} y={h / 2 - 1} w={w - pad * 2 - 16} h={ctx.base + 6} text={value} size={ctx.base + 1} weight={ctx.hw} color={ctx.c.text} family={ctx.fam.body} valign="top" />
        </>
      ) : (
        <Txt x={pad} y={0} w={w - pad * 2 - 16} h={h} valign="middle" text={ctx.el.label || value} size={ctx.base + 1} weight={500} color={ctx.c.text} family={ctx.fam.body} />
      )}
      {w >= 70 && <Chevron x={w - pad - 6} y={h / 2} s={4.5} color={ctx.c.muted} />}
    </Group>
  );
}

export function FilterDate({ ctx }: { ctx: Ctx }) {
  const { w, h } = ctx;
  const pad = Math.min(ctx.t.layout.padding, w * 0.1);
  const value = str(ctx.props, 'value', ctx.tr('styles.sample.dateRange'));
  const icon = clamp(h * 0.34, 12, 18);
  const showIcon = w >= 90;
  const tx = pad + (showIcon ? icon + 8 : 0);
  return (
    <Group listening={false}>
      {showIcon && <CalendarIcon x={pad} y={h / 2 - icon / 2} s={icon} color={ctx.c.primary} />}
      <Txt x={tx} y={0} w={w - tx - pad - 14} h={h} valign="middle" text={value} size={ctx.base + 1} weight={500} color={ctx.c.text} family={ctx.fam.body} />
      {w >= 150 && <Chevron x={w - pad - 6} y={h / 2} s={4.5} color={ctx.c.muted} />}
    </Group>
  );
}

// ---------------------------------------------------------------- leyenda
export function LegendBox({ ctx }: { ctx: Ctx }) {
  const { w, h } = ctx;
  const names = ctx.list('items', 'styles.sample.series').slice(0, 8);
  const size = ctx.base;
  const horizontal = ctx.props.orientation === 'horizontal' || (w > h * 3 && ctx.props.orientation !== 'vertical');
  if (horizontal) return <Legend ctx={ctx} box={{ x: ctx.pad, y: 0, w: w - ctx.pad * 2, h }} names={names} colors={ctx.c.series} round={ctx.t.shape.radius >= 8} />;
  const rowH = size + 10;
  const rows = Math.min(names.length, Math.max(1, Math.floor((h - ctx.pad) / rowH)));
  const y0 = Math.max(ctx.pad / 2, (h - rows * rowH) / 2);
  return (
    <Group listening={false}>
      {names.slice(0, rows).map((n, i) => (
        <Group key={i} listening={false}>
          <Dot x={ctx.pad + 5} y={y0 + i * rowH + rowH / 2} r={5} fill={ctx.c.series[i % ctx.c.series.length]} />
          <Txt x={ctx.pad + 16} y={y0 + i * rowH} w={w - ctx.pad * 2 - 16} h={rowH} valign="middle" text={n} size={size} color={ctx.c.text} family={ctx.fam.body} />
        </Group>
      ))}
    </Group>
  );
}

// ---------------------------------------------------------------- botón y buscador
export function ButtonLabel({ ctx }: { ctx: Ctx }) {
  const up = ctx.t.typography.uppercaseLabels;
  return <Txt x={6} y={0} w={ctx.w - 12} h={ctx.h} valign="middle" align="center" text={ctx.el.label} size={ctx.base + 1} weight={ctx.hw} color={readableOn(ctx.c.primary)} family={ctx.fam.heading} upper={up} ls={ctx.t.typography.letterSpacing} />;
}

export function SearchBox({ ctx }: { ctx: Ctx }) {
  const { w, h } = ctx;
  const pad = Math.min(ctx.t.layout.padding, w * 0.12);
  const icon = clamp(h * 0.36, 11, 16);
  const text = str(ctx.props, 'placeholder', ctx.el.label || ctx.tr('styles.sample.search'));
  return (
    <Group listening={false}>
      <SearchIcon x={pad} y={h / 2 - icon / 2} s={icon} color={ctx.c.muted} />
      <Txt x={pad + icon + 8} y={0} w={w - pad * 2 - icon - 8} h={h} valign="middle" text={text} size={ctx.base + 1} color={ctx.c.muted} family={ctx.fam.body} />
    </Group>
  );
}
