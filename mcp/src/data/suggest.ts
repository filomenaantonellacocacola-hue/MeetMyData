// Sugerencias de formato que no cambian el tipo detectado: una columna numérica con nombre de importe y 2 decimales
// ("Monto", "Precio unitario", "Ventas totales"…) probablemente es dinero aunque el archivo no traiga "$".
import type { ColumnMeta, Table } from './types';
import { formatPattern } from './types';

const MONEY_WORDS = new Set(['monto', 'montos', 'importe', 'importes', 'total', 'totales', 'precio', 'precios', 'costo', 'costos', 'coste', 'costes', 'venta', 'ventas', 'ingreso', 'ingresos', 'gasto', 'gastos', 'amount', 'amounts', 'price', 'prices', 'cost', 'costs', 'revenue', 'sales']);
/** Palabras que dicen que el número NO es dinero ("Total unidades", "Precio %"). */
const NOT_MONEY = new Set(['unidades', 'unidad', 'cantidad', 'piezas', 'pzas', 'qty', 'quantity', 'units', 'count', 'conteo', 'porcentaje', 'pct', 'percent', 'num', 'numero', 'folio', 'dias', 'horas', 'kg', 'litros', 'peso']);

const words = (name: string): string[] =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** ¿El nombre de la columna parece un importe? (sin acentos, sin importar mayúsculas) */
export function looksLikeMoney(name: string): boolean {
  if (/[%‰]/.test(name)) return false;
  const w = words(name);
  return w.some((x) => MONEY_WORDS.has(x)) && !w.some((x) => NOT_MONEY.has(x));
}

export interface CurrencySuggestion {
  suggestedType: 'currency';
  /** "MXN" si los datos traen "$" o el idioma es español; si no, sin unidad. */
  suggestedUnit?: string;
}

/** Sugerencia de moneda para la columna `ci` (solo si es numérica no entera con 2 decimales y nombre de importe). */
export function suggestCurrency(table: Table, ci: number, lang: 'es' | 'en' = 'es'): CurrencySuggestion | null {
  const c = table.columns[ci];
  if (!c || c.type !== 'number' || c.decimals !== 2 || !looksLikeMoney(c.name)) return null;
  const dollars = table.columns.some((x) => x.type === 'currency' && (x.currencySymbol ?? '$') === '$');
  return { suggestedType: 'currency', ...(lang === 'es' || dollars ? { suggestedUnit: 'MXN' } : {}) };
}

/** Aplica la sugerencia a las columnas (para create_dashboard, build_html y los formatos del .mmd).
 *  Devuelve una tabla NUEVA (las filas se comparten): la tabla original está en caché y profile_data debe seguir viéndola como llegó. */
export function applyCurrencySuggestions(src: Table, lang: 'es' | 'en' = 'es'): Table {
  const table: Table = { ...src, columns: src.columns.map((c) => ({ ...c })) };
  table.columns.forEach((c, i) => {
    const s = suggestCurrency(src, i, lang);
    if (!s) return;
    c.type = 'currency';
    c.suggestedCurrency = true;
    c.unit = s.suggestedUnit;
    c.currencySymbol = s.suggestedUnit ? '$' : '';
    c.format = formatPattern(c);
  });
  return table;
}

/** Deshace la sugerencia en una columna (la medida trae su propio formato y manda). */
export function undoCurrencySuggestion(c: ColumnMeta): ColumnMeta {
  if (!c.suggestedCurrency) return c;
  const { suggestedCurrency: _s, unit: _u, currencySymbol: _c, ...rest } = c;
  void _s;
  void _u;
  void _c;
  const out: ColumnMeta = { ...rest, type: 'number' };
  out.format = formatPattern(out);
  return out;
}
