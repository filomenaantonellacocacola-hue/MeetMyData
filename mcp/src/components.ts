// list_components: qué moldes existen, su tamaño, qué datos piden y qué props aceptan.
import { COMPONENT_TYPES, type ComponentType, type Lang } from '../../src/types/document';
import { defaultComponent } from '../../src/render/defaults';
import { translate } from '../../src/i18n';

export interface DataNeeds {
  measures: 'n' | '1' | '0';
  dimensions: '0' | '1' | '1-2' | 'n';
  timeGrainOk: boolean;
}

export const DATA_NEEDS: Record<ComponentType, DataNeeds> = {
  kpi: { measures: '1', dimensions: '0', timeGrainOk: false },
  'chart-bar': { measures: 'n', dimensions: '1-2', timeGrainOk: true },
  'chart-column-stacked': { measures: 'n', dimensions: '1-2', timeGrainOk: true },
  'chart-line': { measures: 'n', dimensions: '1', timeGrainOk: true },
  'chart-area': { measures: 'n', dimensions: '1', timeGrainOk: true },
  'chart-scatter': { measures: 'n', dimensions: '1', timeGrainOk: false },
  'chart-pie': { measures: '1', dimensions: '1', timeGrainOk: false },
  'chart-donut': { measures: '1', dimensions: '1', timeGrainOk: false },
  'chart-gauge': { measures: '1', dimensions: '0', timeGrainOk: false },
  'chart-progress': { measures: '1', dimensions: '0', timeGrainOk: false },
  'chart-funnel': { measures: '1', dimensions: '1', timeGrainOk: false },
  'chart-heatmap': { measures: '1', dimensions: '1-2', timeGrainOk: true },
  'chart-map': { measures: '1', dimensions: '1', timeGrainOk: false },
  sparkline: { measures: '1', dimensions: '1', timeGrainOk: true },
  table: { measures: 'n', dimensions: 'n', timeGrainOk: true },
  'filter-dropdown': { measures: '0', dimensions: '1', timeGrainOk: false },
  'filter-date': { measures: '0', dimensions: '1', timeGrainOk: true },
  tabs: { measures: '0', dimensions: '0', timeGrainOk: false },
  header: { measures: '0', dimensions: '0', timeGrainOk: false },
  sidebar: { measures: '0', dimensions: '0', timeGrainOk: false },
  legend: { measures: '0', dimensions: '0', timeGrainOk: false },
  button: { measures: '0', dimensions: '0', timeGrainOk: false },
  search: { measures: '0', dimensions: '0', timeGrainOk: false },
  card: { measures: '0', dimensions: '0', timeGrainOk: false },
};

/** Moldes que muestran datos (llevan `data`). */
export const DATA_TYPES: ComponentType[] = COMPONENT_TYPES.filter((t) => DATA_NEEDS[t].measures !== '0');

type Doc = { es: string; en: string };
const P = {
  value: { es: 'Texto del valor grande (ya con formato).', en: 'Big value text (already formatted).' },
  delta: { es: 'Variación, p. ej. "+8.4%".', en: 'Change, e.g. "+8.4%".' },
  deltaDirection: { es: "'up' | 'down' | 'flat'.", en: "'up' | 'down' | 'flat'." },
  sparkline: { es: 'true para mostrar mini-gráfica de tendencia.', en: 'true to show a trend sparkline.' },
  series: { es: 'Número de series.', en: 'Number of series.' },
  points: { es: 'Número de puntos / categorías.', en: 'Number of points / categories.' },
  orientation: { es: "'vertical' | 'horizontal'.", en: "'vertical' | 'horizontal'." },
  showLegend: { es: 'true/false: mostrar leyenda.', en: 'true/false: show legend.' },
  showGrid: { es: 'true/false: líneas de rejilla.', en: 'true/false: grid lines.' },
  items: { es: 'Opciones o categorías separadas por comas.', en: 'Comma-separated options or categories.' },
  progress: { es: 'Avance de 0 a 100.', en: 'Progress from 0 to 100.' },
  rows: { es: 'Número de filas.', en: 'Number of rows.' },
  columns: { es: 'Número de columnas.', en: 'Number of columns.' },
  active: { es: 'Índice (desde 0) de la opción activa.', en: 'Index (from 0) of the active option.' },
};
const pick = (...keys: (keyof typeof P)[]): Record<string, Doc> => Object.fromEntries(keys.map((k) => [k, P[k]]));

const PROPS: Partial<Record<ComponentType, Record<string, Doc>>> = {
  kpi: pick('value', 'delta', 'deltaDirection', 'sparkline'),
  'chart-bar': pick('series', 'points', 'orientation', 'showLegend', 'showGrid'),
  'chart-column-stacked': pick('series', 'points', 'orientation', 'showLegend', 'showGrid'),
  'chart-line': pick('series', 'points', 'showLegend', 'showGrid'),
  'chart-area': pick('series', 'points', 'showLegend', 'showGrid'),
  'chart-scatter': pick('series', 'points', 'showLegend', 'showGrid'),
  'chart-pie': pick('items', 'showLegend'),
  'chart-donut': pick('items', 'value', 'showLegend'),
  'chart-gauge': pick('value', 'progress'),
  'chart-progress': pick('progress'),
  'chart-funnel': pick('items'),
  'chart-heatmap': pick('rows', 'columns'),
  sparkline: pick('points', 'series'),
  table: pick('rows', 'columns'),
  'filter-dropdown': pick('value'),
  'filter-date': pick('value'),
  tabs: pick('items', 'active'),
  sidebar: pick('items', 'active'),
  legend: pick('items', 'orientation'),
};

export interface ComponentInfo {
  type: ComponentType;
  name: string;
  defaultSize: { w: number; h: number };
  data: DataNeeds;
  props: Record<string, string>;
  /** Cuándo usarlo (una línea). */
  use: string;
}

const USE: Record<ComponentType, Doc> = {
  kpi: { es: 'Un número clave (ventas totales, clientes) con variación.', en: 'One key number (total sales, customers) with change.' },
  'chart-bar': { es: 'Comparar categorías (ventas por región/producto).', en: 'Compare categories (sales by region/product).' },
  'chart-column-stacked': { es: 'Comparar categorías y ver su composición (2 dimensiones).', en: 'Compare categories and their composition (2 dimensions).' },
  'chart-line': { es: 'Evolución en el tiempo (ventas por mes).', en: 'Evolution over time (sales per month).' },
  'chart-area': { es: 'Evolución en el tiempo con énfasis en el volumen.', en: 'Evolution over time emphasizing volume.' },
  'chart-scatter': { es: 'Relación entre dos medidas.', en: 'Relationship between two measures.' },
  'chart-pie': { es: 'Partes de un todo (pocas categorías).', en: 'Parts of a whole (few categories).' },
  'chart-donut': { es: 'Partes de un todo con el total al centro.', en: 'Parts of a whole with the total in the middle.' },
  'chart-gauge': { es: 'Un valor contra una meta (velocímetro).', en: 'A value against a target (gauge).' },
  'chart-progress': { es: 'Avance hacia una meta (anillo o barra).', en: 'Progress toward a goal (ring or bar).' },
  'chart-funnel': { es: 'Etapas de un proceso que se van reduciendo.', en: 'Stages of a shrinking process.' },
  'chart-heatmap': { es: 'Intensidad en dos dimensiones (día × hora).', en: 'Intensity over two dimensions (day × hour).' },
  'chart-map': { es: 'Valores por estado o país (mapa genérico).', en: 'Values by state or country (generic map).' },
  sparkline: { es: 'Mini-tendencia sin ejes, para acompañar un número.', en: 'Axis-less mini trend to go with a number.' },
  table: { es: 'Detalle fila por fila.', en: 'Row-by-row detail.' },
  'filter-dropdown': { es: 'Filtro desplegable por una categoría.', en: 'Dropdown filter by a category.' },
  'filter-date': { es: 'Selector de rango de fechas.', en: 'Date-range picker.' },
  tabs: { es: 'Pestañas para cambiar de página.', en: 'Tabs to switch pages.' },
  header: { es: 'Encabezado con el nombre del dashboard.', en: 'Header with the dashboard name.' },
  sidebar: { es: 'Menú lateral de navegación.', en: 'Side navigation menu.' },
  legend: { es: 'Leyenda de colores compartida.', en: 'Shared color legend.' },
  button: { es: 'Botón (puede llevar a otra página).', en: 'Button (can go to another page).' },
  search: { es: 'Caja de búsqueda.', en: 'Search box.' },
  card: { es: 'Contenedor con título para agrupar elementos.', en: 'Titled container to group elements.' },
};

export function listComponents(lang: Lang = 'es'): ComponentInfo[] {
  return COMPONENT_TYPES.map((type) => {
    const d = defaultComponent(type, lang);
    return {
      type,
      name: translate(lang, `component.${type}`),
      defaultSize: { w: d.width, h: d.height },
      data: DATA_NEEDS[type],
      props: Object.fromEntries(Object.entries(PROPS[type] ?? {}).map(([k, v]) => [k, v[lang]])),
      use: USE[type][lang],
    };
  });
}
