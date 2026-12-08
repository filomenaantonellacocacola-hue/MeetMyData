// Dibujo de los moldes de componentes (KPI, gráficas, tablas...) con el estilo activo. DUEÑO: Mez.
// CONTRATO: <ComponentView element tokens lang /> devuelve un <Group> de react-konva dibujado
// en coordenadas locales (0..element.width, 0..element.height), sin posición ni rotación
// propias (Astra las pone en el Group padre) y con listening={false}.
// Se redibuja bien a cualquier tamaño: todo el contenido se recorta a la tarjeta.
import { useEffect } from 'react';
import { Group, Rect } from 'react-konva';
import type { ComponentElement, ComponentType, Lang } from '../types/document';
import type { StyleTokens } from '../types/style';
import { ensureStyleFonts, useFontVersion } from '../styles/fonts';
import { buildCtx, type Box, type Ctx } from './theme';
import { Clip, Txt } from './prims';
import { BarChart, LineChart, ScatterChart, Spark } from './charts/cartesian';
import { GaugeChart, PieChart, ProgressChart } from './charts/round';
import { FunnelChart, HeatmapChart, MapChart, TableChart } from './charts/blocks';
import { Kpi } from './charts/kpi';
import { ButtonLabel, FilterDate, FilterDropdown, HeaderBar, LegendBox, SearchBox, SidebarMenu, TabsBar } from './charts/controls';

export interface ComponentViewProps {
  element: ComponentElement;
  tokens: StyleTokens;
  lang: Lang;
}

/** Tipos que dibujan su propio contenido a todo el tamaño (sin título arriba). */
const SELF_LAID_OUT: ComponentType[] = ['header', 'sidebar', 'tabs', 'filter-dropdown', 'filter-date', 'legend', 'button', 'search'];

function Body({ ctx, box }: { ctx: Ctx; box: Box }) {
  switch (ctx.el.componentType) {
    case 'kpi':
      return <Kpi ctx={ctx} box={box} />;
    case 'chart-bar':
      return <BarChart ctx={ctx} box={box} />;
    case 'chart-column-stacked':
      return <BarChart ctx={ctx} box={box} stacked />;
    case 'chart-line':
      return <LineChart ctx={ctx} box={box} />;
    case 'chart-area':
      return <LineChart ctx={ctx} box={box} area />;
    case 'chart-scatter':
      return <ScatterChart ctx={ctx} box={box} />;
    case 'chart-pie':
      return <PieChart ctx={ctx} box={box} />;
    case 'chart-donut':
      return <PieChart ctx={ctx} box={box} donut />;
    case 'chart-gauge':
      return <GaugeChart ctx={ctx} box={box} />;
    case 'chart-progress':
      return <ProgressChart ctx={ctx} box={box} />;
    case 'chart-funnel':
      return <FunnelChart ctx={ctx} box={box} />;
    case 'chart-heatmap':
      return <HeatmapChart ctx={ctx} box={box} />;
    case 'chart-map':
      return <MapChart ctx={ctx} box={box} />;
    case 'sparkline':
      return <Spark ctx={ctx} box={box} color={ctx.c.primary} />;
    case 'table':
      return <TableChart ctx={ctx} box={box} />;
    case 'card':
      return null;
    default:
      return null;
  }
}

function SelfLaidOut({ ctx }: { ctx: Ctx }) {
  switch (ctx.el.componentType) {
    case 'header':
      return <HeaderBar ctx={ctx} />;
    case 'sidebar':
      return <SidebarMenu ctx={ctx} />;
    case 'tabs':
      return <TabsBar ctx={ctx} />;
    case 'filter-dropdown':
      return <FilterDropdown ctx={ctx} />;
    case 'filter-date':
      return <FilterDate ctx={ctx} />;
    case 'legend':
      return <LegendBox ctx={ctx} />;
    case 'button':
      return <ButtonLabel ctx={ctx} />;
    case 'search':
      return <SearchBox ctx={ctx} />;
    default:
      return null;
  }
}

export function ComponentView({ element, tokens, lang }: ComponentViewProps) {
  // Cuando una fuente termina de cargar, cambia la versión y todo el molde se vuelve a crear
  // (Konva mide el texto al crearlo; si no, se quedaría con la fuente de respaldo).
  const fontVersion = useFontVersion();
  useEffect(() => {
    void ensureStyleFonts(tokens);
  }, [tokens]);

  const ctx = buildCtx(element, tokens, lang);
  const { w, h, card, c } = ctx;
  const type = element.componentType;
  const self = SELF_LAID_OUT.includes(type);
  const isButton = type === 'button';

  const shadow = card.shadow;
  const fill = isButton ? c.primary : card.fill;
  const radius = isButton ? Math.min(card.radius, h / 2) : card.radius;
  const bw = card.strokeWidth;
  const stroke = isButton && bw === 0 ? undefined : card.stroke;

  // Título y zona de contenido
  const showTitle = !self && !!element.label && h >= 58 && w >= 70;
  const titleH = showTitle ? ctx.base + 10 : 0;
  const up = tokens.typography.uppercaseLabels;
  const body: Box = { x: ctx.pad, y: ctx.pad + titleH, w: w - ctx.pad * 2, h: h - ctx.pad * 2 - titleH };
  const tiny = w < 36 || h < 22;

  return (
    <Group key={fontVersion} listening={false} opacity={card.opacity}>
      <Rect
        width={w}
        height={h}
        cornerRadius={Math.max(0, Math.min(radius, w / 2, h / 2))}
        fill={fill}
        stroke={bw > 0 ? stroke : undefined}
        strokeWidth={bw}
        shadowEnabled={!!shadow}
        shadowColor={shadow?.color}
        shadowBlur={shadow?.blur}
        shadowOffsetX={shadow?.offsetX}
        shadowOffsetY={shadow?.offsetY}
        shadowOpacity={shadow?.opacity}
        shadowForStrokeEnabled={false}
        listening={false}
      />
      {!tiny && (
        <Clip box={{ x: 0, y: 0, w, h }} r={radius}>
          {showTitle && (
            <Txt
              x={ctx.pad}
              y={ctx.pad - 1}
              w={w - ctx.pad * 2}
              text={element.label}
              size={type === 'kpi' ? ctx.base : ctx.base + 1}
              weight={ctx.hw}
              color={type === 'kpi' ? c.muted : c.text}
              family={ctx.fam.heading}
              upper={up}
              ls={tokens.typography.letterSpacing}
            />
          )}
          {self ? <SelfLaidOut ctx={ctx} /> : body.w > 12 && body.h > 10 && <Body ctx={ctx} box={body} />}
        </Clip>
      )}
    </Group>
  );
}
