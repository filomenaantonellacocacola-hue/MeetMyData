// CONTRATO CENTRAL del documento (plano de dashboard). DUEÑO: Lead.
// Astra y Mez lo leen; cualquier cambio se pide al Lead (se anota en PLAN.md).
// Unidades: píxeles del lienzo (no de pantalla). Origen arriba-izquierda.

import type { StyleTokens } from './style';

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
  /** (v2) Qué datos muestra este elemento. Solo descripción: la app nunca se conecta a datos. */
  data?: DataBinding;
  /** (v2) Al hacer clic en este elemento del dashboard se va a esta página (botón, tarjeta, logo). */
  linkPageId?: string;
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
  /** (v2) Solo 'tabs' y 'sidebar': página a la que lleva cada opción de props.items (mismo orden;
   *  '' = sin enlace). Si props.items está vacío y hay enlaces, las opciones son los nombres de esas páginas. */
  itemPageIds?: string[];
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

// ---------------------------------------------------------------------------------------------
// v2: páginas (subpestañas del dashboard), datos descritos y estilos propios incrustados.
// ---------------------------------------------------------------------------------------------

/** Una página (subpestaña) del dashboard. Todas comparten lienzo, cuadrícula y estilo. */
export interface DashPage {
  id: string;
  /** Texto de la pestaña: "Resumen", "Ventas por región". */
  name: string;
  /** Propósito de la página (va al .md). */
  note: string;
  /** Orden = orden de capas (el último queda arriba). */
  elements: DashElement[];
}

/** Tipo de dato de una columna. Junto con `format` le dice a la IA cómo mostrar el valor. */
export type DataFieldType =
  | 'number' | 'integer' | 'currency' | 'percent'
  | 'date' | 'datetime' | 'time'
  | 'text' | 'category' | 'boolean' | 'id' | 'geo';

export const DATA_FIELD_TYPES: DataFieldType[] = [
  'number', 'integer', 'currency', 'percent', 'date', 'datetime', 'time', 'text', 'category', 'boolean', 'id', 'geo',
];

export interface DataField {
  /** Nombre EXACTO de la columna en la fuente (lo que usará el código). */
  name: string;
  /** Nombre para mostrar en el dashboard, si difiere. */
  label?: string;
  type: DataFieldType;
  /** Patrón de presentación: "$#,##0.00", "0.0%", "dd/mm/yyyy", "#,##0". */
  format?: string;
  /** Unidad o moneda: "MXN", "USD", "kg", "piezas". */
  unit?: string;
  description?: string;
  /** Valor de EJEMPLO inventado, ya con su formato ("$12,480.50"). Nunca un dato real del usuario. */
  example?: string;
}

export type DataSourceKind = 'csv' | 'excel' | 'json' | 'sql' | 'sheets' | 'api' | 'other';

export const DATA_SOURCE_KINDS: DataSourceKind[] = ['csv', 'excel', 'json', 'sql', 'sheets', 'api', 'other'];

/** Fuente de datos descrita por el usuario (o por la skill). Sin contraseñas, llaves ni datos reales. */
export interface DataSource {
  id: string;
  /** "ventas_2026.xlsx", "tabla ventas (PostgreSQL)". */
  name: string;
  kind: DataSourceKind;
  /** Cómo se conecta, en texto libre (sin contraseñas ni llaves): "PostgreSQL, esquema public, tabla ventas". */
  connection: string;
  /** Qué representa cada fila: "una fila por venta". */
  grain?: string;
  /** Cada cuánto se actualiza: "diario 7:00", "en vivo". */
  refresh?: string;
  /** Número aproximado de filas. */
  rows?: number;
  /** Dónde está el archivo para que la skill lo vuelva a leer (ruta o nombre). Sin credenciales. */
  location?: string;
  fields: DataField[];
  note: string;
}

export type Aggregation = 'sum' | 'avg' | 'count' | 'count-distinct' | 'min' | 'max' | 'median' | 'first' | 'last' | 'none';

export const AGGREGATIONS: Aggregation[] = ['sum', 'avg', 'count', 'count-distinct', 'min', 'max', 'median', 'first', 'last', 'none'];

export interface DataMeasure {
  /** Nombre de la columna (DataField.name). */
  field: string;
  agg: Aggregation;
  /** Nombre visible de la medida: "Ventas totales". */
  label?: string;
  /** Formato si difiere del de la columna. */
  format?: string;
}

export type TimeGrain = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** Qué datos muestra un elemento. Lo lee la IA que construye el HTML. */
export interface DataBinding {
  /** DataSource.id */
  sourceId: string;
  /** Lo que se mide: valor del KPI, eje Y, tamaño de la porción. */
  measures: DataMeasure[];
  /** Por qué se agrupa: eje X, categorías, filas de la tabla (nombres de columna). */
  dimensions: string[];
  /** Agrupación de fechas si una dimensión es fecha. */
  timeGrain?: TimeGrain;
  /** Cálculo en texto: "sum(ventas) / sum(meta)", "variación vs. mes anterior". */
  calc?: string;
  /** Filtros en texto: "año = 2026; región ≠ Norte". */
  filters?: string;
  /** Orden en texto: "ventas desc". */
  sort?: string;
  /** Top N. */
  limit?: number;
  note?: string;
  /** Resultado REAL ya calculado sobre los datos del usuario (lo llena la skill vía MCP, o se
   *  pega a mano). Los moldes lo dibujan y el .md lo pasa a la IA como datos iniciales.
   *  columns = dimensiones y luego medidas (mismo orden que la consulta); máx. ~200 filas. */
  snapshot?: DataSnapshot;
}

export interface DataSnapshot {
  columns: string[];
  rows: (string | number | null)[][];
  /** Filas totales antes de recortar (si se recortó a las primeras N). */
  totalRows?: number;
  computedAt: string; // ISO
  /** true = valores FALSOS aleatorios con el mismo formato y escala que los reales. Es lo que
   *  lleva siempre el .mmd que genera la skill (los reales solo van en el HTML local del usuario). */
  synthetic?: boolean;
  /** true = el enlace de datos cambió en la app y estos valores ya no corresponden; la skill
   *  (rebuild_dashboard) los recalcula y el snapshot nuevo ya no lo trae. */
  stale?: boolean;
}

export interface MMDDocument {
  app: 'meet-my-data';
  version: 2;
  name: string; // nombre del dashboard
  description: string; // propósito / audiencia (va al .md)
  lang: Lang; // idioma del plano exportado
  canvas: { preset: CanvasPreset; width: number; height: number };
  grid: GridSettings;
  style: StyleSelection;
  /** Páginas (subpestañas). Siempre al menos una. El orden es el de las pestañas. */
  pages: DashPage[];
  /** Fuentes de datos descritas (puede estar vacío). */
  dataSources: DataSource[];
  /** Estilos propios (no del catálogo) que usa `style`: viajan dentro del proyecto para que
   *  se vea igual en otra PC. Solo los que se usan. */
  embeddedStyles: StyleTokens[];
  /** Quién generó el archivo, p. ej. "meet-my-data-skill 1.0" (opcional, informativo). */
  generator?: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

export const DOC_VERSION = 2 as const;

/** Extensión del archivo de proyecto. */
export const PROJECT_EXT = 'mmd';

/** Archivo de estilo propio (lo genera la skill o se exporta desde "Mis estilos"). */
export const STYLE_EXT = 'mmstyle';

export interface MMDStyleFile {
  app: 'meet-my-data-style';
  version: 1;
  style: StyleTokens;
  /** De dónde salió: "captura de un dashboard de ventas", "guía .md de la marca". */
  source?: string;
  createdAt: string; // ISO
}

/** Carpeta compartida entre la app de escritorio y la skill (MCP):
 *  <MEETMYDATA_HOME o ~/Meet my data>/proyectos/*.mmd y /estilos/*.mmstyle */
export const WORKSPACE_DIRNAME = 'Meet my data';
export const WORKSPACE_PROJECTS = 'proyectos';
export const WORKSPACE_STYLES = 'estilos';
