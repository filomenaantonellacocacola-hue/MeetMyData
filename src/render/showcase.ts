// Plano de muestra con los 24 moldes (para pruebas visuales, capturas y el archivo de ejemplo).
import type { ComponentType, DashElement, Lang, MMDDocument } from '../types/document';
import { defaultComponent } from './defaults';

interface Slot {
  type: ComponentType;
  x: number;
  y: number;
  w?: number;
  h?: number;
  props?: Record<string, string | number | boolean>;
  label?: string;
}

const SLOTS: Slot[] = [
  { type: 'header', x: 24, y: 24, w: 1872, h: 64 },
  { type: 'sidebar', x: 24, y: 104, w: 200, h: 1840 },
  { type: 'filter-dropdown', x: 248, y: 104 },
  { type: 'filter-date', x: 484, y: 104 },
  { type: 'tabs', x: 760, y: 104 },
  { type: 'search', x: 1156, y: 104 },
  { type: 'button', x: 1472, y: 104 },
  { type: 'kpi', x: 248, y: 176 },
  { type: 'kpi', x: 600, y: 176, label: 'Churn', props: { value: '4.8%', delta: '-1.2%', deltaDirection: 'down', sparkline: true } },
  { type: 'sparkline', x: 952, y: 176 },
  { type: 'legend', x: 1188, y: 176 },
  { type: 'card', x: 1424, y: 176 },
  { type: 'chart-bar', x: 248, y: 324 },
  { type: 'chart-column-stacked', x: 720, y: 324 },
  { type: 'chart-scatter', x: 1192, y: 324 },
  { type: 'chart-line', x: 248, y: 640 },
  { type: 'chart-area', x: 954, y: 640 },
  { type: 'chart-pie', x: 248, y: 956 },
  { type: 'chart-donut', x: 600, y: 956 },
  { type: 'chart-funnel', x: 952, y: 956 },
  { type: 'chart-heatmap', x: 1424, y: 956 },
  { type: 'chart-gauge', x: 248, y: 1272 },
  { type: 'chart-progress', x: 600, y: 1272 },
  { type: 'chart-map', x: 952, y: 1272 },
  { type: 'table', x: 248, y: 1608 },
];

/** Documento de 1920×1960 con los 24 tipos de molde, listo para loadDocument(). */
export function buildShowcaseDoc(lang: Lang = 'es', styleId = 'saas-limpio'): MMDDocument {
  const elements: DashElement[] = SLOTS.map((s, i) => {
    const d = defaultComponent(s.type, lang);
    return {
      id: `m${String(i + 1).padStart(2, '0')}`,
      kind: 'component',
      componentType: s.type,
      x: s.x,
      y: s.y,
      width: s.w ?? d.width,
      height: s.h ?? d.height,
      rotation: 0,
      label: s.label ?? d.label,
      note: '',
      style: {},
      props: s.props ?? d.props,
    };
  });
  return {
    app: 'meet-my-data',
    version: 2,
    name: lang === 'es' ? 'Los 24 moldes' : 'The 24 molds',
    description: '',
    lang,
    canvas: { preset: 'custom', width: 1920, height: 1960 },
    grid: { columns: 12, gutter: 16, margin: 24, snap: true, show: false },
    style: { baseStyleId: styleId },
    pages: [{ id: 'p1', name: lang === 'es' ? 'Moldes' : 'Molds', note: '', elements }],
    dataSources: [],
    embeddedStyles: [],
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}
