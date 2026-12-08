// CONTRATO CENTRAL del documento (plano de dashboard). DUEÑO: Lead.
// Astra y Mez lo leen; cualquier cambio se pide al Lead (se anota en PLAN.md).
// Unidades: píxeles del lienzo (no de pantalla). Origen arriba-izquierda.

export type Lang = 'es' | 'en';

/** Tipos de elemento del lienzo. */
export type ElementKind =
  | 'rect' // rectángulo / tarjeta libre
  | 'ellipse' // círculo / elipse
  | 'line' // línea recta
  | 'arrow' // flecha
  | 'text' // texto libre
  | 'image' // imagen importada (logo, foto)
  | 'freehand' // trazo de lápiz (Fase 2; el tipo existe desde Fase 1)
  | 'component'; // molde de componente de dashboard (KPI, gráfica, tabla...)

/** Moldes de componentes de dashboard disponibles. */
export type ComponentType =
  | 'kpi' // tarjeta de indicador: título, valor, variación
  | 'chart-bar'
  | 'chart-column-stacked'
  | 'chart-line'
  | 'chart-area'
  | 'chart-scatter'
  | 'chart-pie'
  | 'chart-donut'
  | 'chart-gauge' // velocímetro
  | 'chart-progress' // completitud (anillo o barra de avance)
  | 'chart-funnel'
  | 'chart-heatmap'
  | 'chart-map' // mapa coroplético (silueta genérica)
  | 'sparkline'
  | 'table'
  | 'filter-dropdown'
  | 'filter-date'
  | 'tabs'
  | 'header' // barra de título del dashboard
  | 'sidebar' // menú lateral de navegación
  | 'legend'
  | 'button'
  | 'search'
  | 'card'; // contenedor vacío con título

export const COMPONENT_TYPES: ComponentType[] = [
  'kpi', 'chart-bar', 'chart-column-stacked', 'chart-line', 'chart-area', 'chart-scatter',
  'chart-pie', 'chart-donut', 'chart-gauge', 'chart-progress', 'chart-funnel', 'chart-heatmap',
  'chart-map', 'sparkline', 'table', 'filter-dropdown', 'filter-date', 'tabs', 'header',
  'sidebar', 'legend', 'button', 'search', 'card',
];

/** Ajustes visuales por elemento que sobrescriben al estilo global. Todo opcional. */
export interface ElementStyleOverride {
  fill?: string; // color de relleno (hex)
  stroke?: string; // color de borde
  strokeWidth?: number;
  textColor?: string;
  cornerRadius?: number;
  opacity?: number; // 0..1
  fontSize?: number;
  fontWeight?: number;
  /** Color principal de la serie / acento para gráficas y KPIs. */
  accent?: string;
}

export interface BaseElement {
  id: string;
  kind: ElementKind;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // grados
  /** Texto visible principal (título del KPI, texto de la figura, etc.). */
  label: string;
  /** Nota del usuario para la IA / desarrollador. Va al .md. */
  note: string;
  style: ElementStyleOverride;
  locked?: boolean;
  hidden?: boolean;
  /** Id del grupo si el elemento está agrupado (agrupar ≠ fusionar). */
  groupId?: string;
}

export interface ShapeElement extends BaseElement {
  kind: 'rect' | 'ellipse';
}

export interface LineElement extends BaseElement {
  kind: 'line' | 'arrow';
  /** Puntos relativos a (x, y): [x1, y1, x2, y2, ...]. */
  points: number[];
}

export interface TextElement extends BaseElement {
  kind: 'text';
  align: 'left' | 'center' | 'right';
}

export interface ImageElement extends BaseElement {
  kind: 'image';
  /** data URL (data:image/jpeg;base64,...). Se guarda dentro del proyecto. */
  src: string;
  fileName: string; // nombre original, p. ej. "logo.jpg"
}

export interface FreehandElement extends BaseElement {
  kind: 'freehand';
  /** Trazo de lápiz: puntos relativos a (x, y). Para figuras fusionadas, el primer anillo de `rings`. */
  points: number[];
  closed: boolean;
  /** Si el trazo se reconoció como figura (Fase 2). */
  recognizedAs?: 'rect' | 'ellipse' | 'line' | 'triangle' | null;
  /** Figura fusionada (Fase 2): anillos cerrados relativos a (x, y), relleno par-impar
   *  (el primero es el contorno exterior; los que quedan dentro son huecos; puede haber varias islas). */
  rings?: number[][];
  /** Tipos de las figuras que se fusionaron, para describirla en el .md (p. ej. ['rect','ellipse']). */
  mergedFrom?: ElementKind[];
}

/** Propiedades editables de un molde. Claves comunes:
 *  title, value, unit, delta (texto "+12%"), deltaDirection ('up'|'down'|'flat'),
 *  series (n.º de series), points (n.º de puntos), rows, columns, items (lista separada por comas),
 *  progress (0..100), orientation ('vertical'|'horizontal'), showLegend (bool), showGrid (bool).
 */
export type ComponentProps = Record<string, string | number | boolean>;

export interface ComponentElement extends BaseElement {
  kind: 'component';
  componentType: ComponentType;
  props: ComponentProps;
}

export type DashElement =
  | ShapeElement
  | LineElement
  | TextElement
  | ImageElement
  | FreehandElement
  | ComponentElement;

export type CanvasPreset = 'desktop-hd' | 'desktop' | 'laptop' | 'tablet' | 'mobile' | 'custom';

export const CANVAS_PRESETS: Record<Exclude<CanvasPreset, 'custom'>, { width: number; height: number }> = {
  'desktop-hd': { width: 1920, height: 1080 },
  desktop: { width: 1440, height: 900 },
  laptop: { width: 1366, height: 768 },
  tablet: { width: 1024, height: 768 },
  mobile: { width: 390, height: 844 },
};

export interface GridSettings {
  columns: number; // 12 por defecto
  gutter: number; // separación entre columnas (px)
  margin: number; // margen exterior (px)
  snap: boolean; // imán a la cuadrícula
  show: boolean;
}

/** Estilo elegido. Fase 1: solo baseStyleId. Fase 2: mix toma partes de otros estilos. */
export interface StyleSelection {
  baseStyleId: string;
  mix?: Partial<Record<'palette' | 'typography' | 'shape' | 'charts' | 'layout', string>>;
}

export interface MMDDocument {
  app: 'meet-my-data';
  version: 1;
  name: string; // nombre del dashboard
  description: string; // propósito / audiencia (va al .md)
  lang: Lang; // idioma del plano exportado
  canvas: { preset: CanvasPreset; width: number; height: number };
  grid: GridSettings;
  style: StyleSelection;
  /** Orden = orden de capas (el último queda arriba). */
  elements: DashElement[];
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

/** Extensión del archivo de proyecto. */
export const PROJECT_EXT = 'mmd';
