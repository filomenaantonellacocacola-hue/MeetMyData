// Íconos (lucide) de cada tipo de elemento y de cada molde. DUEÑA: Astra.
import {
  Activity, CalendarDays, ChartArea, ChartBar, ChartColumnStacked, ChartLine, ChartPie, ChartScatter, Circle,
  Donut, Frame, Funnel, Gauge, Grid3x3, Image as ImageIcon, LayoutDashboard, LayoutPanelTop, List,
  ListFilter, LoaderCircle, Map as MapIcon, Minus, MousePointerClick, MoveUpRight, PanelLeft, PanelTop, Pencil,
  Search, Square, Table, TrendingUp, Type, type LucideIcon,
} from 'lucide-react';
import type { ComponentType, DashElement, ElementKind } from '../types/document';

export const COMPONENT_ICONS: Record<ComponentType, LucideIcon> = {
  kpi: TrendingUp,
  'chart-progress': LoaderCircle,
  'chart-gauge': Gauge,
  sparkline: Activity,
  'chart-bar': ChartBar,
  'chart-column-stacked': ChartColumnStacked,
  'chart-line': ChartLine,
  'chart-area': ChartArea,
  'chart-scatter': ChartScatter,
  'chart-pie': ChartPie,
  'chart-donut': Donut,
  'chart-funnel': Funnel,
  'chart-heatmap': Grid3x3,
  'chart-map': MapIcon,
  table: Table,
  legend: List,
  'filter-dropdown': ListFilter,
  'filter-date': CalendarDays,
  tabs: PanelTop,
  button: MousePointerClick,
  search: Search,
  header: LayoutPanelTop,
  sidebar: PanelLeft,
  card: Frame,
};

export const KIND_ICONS: Record<ElementKind, LucideIcon> = {
  rect: Square,
  ellipse: Circle,
  line: Minus,
  arrow: MoveUpRight,
  text: Type,
  image: ImageIcon,
  freehand: Pencil,
  component: LayoutDashboard,
};


export function iconFor(el: DashElement): LucideIcon {
  return el.kind === 'component' ? COMPONENT_ICONS[el.componentType] ?? LayoutDashboard : KIND_ICONS[el.kind];
}

/** Categorías de la biblioteca, en el orden en que se muestran. */
export const LIBRARY_CATEGORIES: { id: string; types: ComponentType[] }[] = [
  { id: 'indicators', types: ['kpi', 'chart-progress', 'chart-gauge', 'sparkline'] },
  { id: 'charts', types: ['chart-bar', 'chart-column-stacked', 'chart-line', 'chart-area', 'chart-scatter', 'chart-pie', 'chart-donut', 'chart-funnel', 'chart-heatmap', 'chart-map'] },
  { id: 'tables', types: ['table', 'legend'] },
  { id: 'controls', types: ['filter-dropdown', 'filter-date', 'tabs', 'button', 'search'] },
  { id: 'structure', types: ['header', 'sidebar', 'card'] },
];
