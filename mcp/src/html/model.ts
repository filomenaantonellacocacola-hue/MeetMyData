// T18 · Modelo serializable del HTML final. Lo arma Node (build.ts) y lo dibuja el MISMO código en Node (pre-render
// estático) y en el navegador (filtros, ordenar, cambio de tamaño). Todo puro: sin fs, sin DOM.
import type { ComponentProps, DashElement, ElementStyleOverride, Lang, TimeGrain } from '../../../src/types/document';
import type { StyleTokens } from '../../../src/types/style';
import type { FilterSpec, MeasureSpec, SortSpec } from '../data/query';
import type { Cell, ColumnMeta } from '../data/types';

export interface ColFmt {
  role: 'dim' | 'measure';
  meta: ColumnMeta;
  grain?: TimeGrain;
}

export interface Bind {
  sourceId: string;
  measures: MeasureSpec[];
  dimensions: string[];
  timeGrain?: TimeGrain;
  sort: SortSpec[];
  limit?: number;
  /** Filtros fijos del elemento (con valores REALES; solo viven en el HTML local). */
  filters: FilterSpec[];
  calc?: string;
  /** Columna de fecha de la fuente (para minigráfica y variación del KPI). */
  dateCol?: string;
  /** Si `calc` pide comparar contra el periodo anterior: con qué periodo. */
  compare?: TimeGrain;
}

export interface Result {
  columns: string[];
  rows: Cell[][];
  totalRows: number;
}

export interface Delta {
  text: string;
  dir: 'up' | 'down' | 'flat';
  /** "vs. mes anterior" */
  label: string;
  /** Detalle para el tooltip: "jun 2026: 1,200 · may 2026: 1,100". */
  tip: string;
}

export interface Control {
  type: 'select' | 'range';
  sourceId: string;
  field: string;
  key: string;
  options?: string[];
  min?: string;
  max?: string;
}

export interface ElModel {
  id: string;
  kind: DashElement['kind'];
  /** componentType si es molde; si no, el kind. */
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  label: string;
  note: string;
  props: ComponentProps;
  style: ElementStyleOverride;
  align?: 'left' | 'center' | 'right';
  src?: string;
  points?: number[];
  closed?: boolean;
  /** Página a la que lleva al hacer clic. */
  link?: string;
  itemPageIds?: string[];
  bind?: Bind;
  fmts?: ColFmt[];
  result?: Result;
  spark?: [string, number][];
  delta?: Delta | null;
  err?: string;
  ctl?: Control;
  /** Orden de lectura (para apilar en pantallas angostas). */
  ord?: number;
}

export interface PageModel {
  id: string;
  name: string;
  note: string;
  /** Alto útil (hasta el último elemento + margen). */
  h: number;
  els: ElModel[];
}

export interface EncodedSource {
  id: string;
  columns: ColumnMeta[];
  /** Diccionario por columna (null = valores tal cual). */
  dict: (string[] | null)[];
  rows: (string | number | boolean | null)[][];
}

export interface HtmlModel {
  v: 1;
  name: string;
  description: string;
  lang: Lang;
  canvas: { w: number; h: number };
  grid: { columns: number; gutter: number; margin: number };
  tokens: StyleTokens;
  pages: PageModel[];
  /** Filas incrustadas para que los filtros recalculen en el navegador; null = filtros solo visuales. */
  sources: Record<string, EncodedSource> | null;
  /** AAAA-MM-DD */
  dataDate: string;
}
