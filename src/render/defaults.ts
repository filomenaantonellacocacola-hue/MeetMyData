// Valores iniciales de cada molde al insertarlo. DUEÑO: Mez.
// CONTRATO: defaultComponent(type, lang) -> { width, height, label, props }
// Tamaños pensados para un lienzo de 1440×900 con cuadrícula de 12 columnas
// (margen 24, separación 16): 3 columnas = 336 px, 4 = 453 px, 6 = 688 px, 12 = 1392 px.
import type { ComponentProps, ComponentType, Lang } from '../types/document';
import { translate } from '../i18n';

export interface ComponentDefaults {
  width: number;
  height: number;
  label: string;
  props: ComponentProps;
}

interface Spec {
  w: number;
  h: number;
  props: (lang: Lang) => ComponentProps;
}

const tr = (lang: Lang, key: string) => translate(lang, key);

const SPECS: Record<ComponentType, Spec> = {
  kpi: { w: 336, h: 132, props: () => ({ value: '$1.2M', delta: '+8.4%', deltaDirection: 'up', sparkline: true }) },
  'chart-bar': { w: 453, h: 300, props: () => ({ series: 1, points: 6, orientation: 'vertical', showLegend: false, showGrid: true }) },
  'chart-column-stacked': { w: 453, h: 300, props: () => ({ series: 3, points: 6, orientation: 'vertical', showLegend: true, showGrid: true }) },
  'chart-line': { w: 688, h: 300, props: () => ({ series: 2, points: 12, showLegend: true, showGrid: true }) },
  'chart-area': { w: 688, h: 300, props: () => ({ series: 2, points: 12, showLegend: true, showGrid: true }) },
  'chart-scatter': { w: 453, h: 300, props: () => ({ series: 2, points: 30, showLegend: true, showGrid: true }) },
  'chart-pie': { w: 336, h: 300, props: (l) => ({ items: tr(l, 'styles.sample.pie'), showLegend: true }) },
  'chart-donut': { w: 336, h: 300, props: (l) => ({ items: tr(l, 'styles.sample.pie'), value: '1,284', showLegend: true }) },
  'chart-gauge': { w: 336, h: 220, props: () => ({ value: '72%', progress: 72 }) },
  'chart-progress': { w: 336, h: 220, props: () => ({ progress: 72 }) },
  'chart-funnel': { w: 453, h: 300, props: (l) => ({ items: tr(l, 'styles.sample.funnel') }) },
  'chart-heatmap': { w: 453, h: 300, props: () => ({ rows: 5, columns: 7 }) },
  'chart-map': { w: 453, h: 320, props: () => ({}) },
  sparkline: { w: 220, h: 80, props: () => ({ points: 20, series: 1 }) },
  table: { w: 688, h: 236, props: () => ({ rows: 5, columns: 4 }) },
  'filter-dropdown': { w: 220, h: 56, props: (l) => ({ value: tr(l, 'styles.sample.all') }) },
  'filter-date': { w: 260, h: 56, props: (l) => ({ value: tr(l, 'styles.sample.dateRange') }) },
  tabs: { w: 380, h: 48, props: (l) => ({ items: tr(l, 'styles.sample.tabs') }) },
  header: { w: 1392, h: 64, props: () => ({}) },
  sidebar: { w: 220, h: 820, props: (l) => ({ items: tr(l, 'styles.sample.menu') }) },
  legend: { w: 220, h: 100, props: (l) => ({ items: tr(l, 'styles.sample.series'), orientation: 'vertical' }) },
  button: { w: 140, h: 44, props: () => ({}) },
  search: { w: 300, h: 44, props: () => ({}) },
  card: { w: 336, h: 200, props: () => ({}) },
};

export function defaultComponent(type: ComponentType, lang: Lang): ComponentDefaults {
  const spec = SPECS[type] ?? { w: 400, h: 260, props: () => ({}) };
  return {
    width: spec.w,
    height: spec.h,
    label: translate(lang, `component.${type}`),
    props: spec.props(lang),
  };
}
