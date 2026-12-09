import { describe, it, expect } from 'vitest';
import {
  applyNumberPattern, buildNumberPattern, compactNumber, defaultNumberPattern, effectivePattern, formatDate, formatNumber, formatPeriod,
  formatTemporal, formatValue, parseIsoDate, parseNumberPattern,
} from '../src/export/format';

describe('patrones numéricos', () => {
  it('moneda: $#,##0.00', () => {
    expect(formatNumber(12480.5, '$#,##0.00')).toBe('$12,480.50');
    expect(formatNumber(0, '$#,##0.00')).toBe('$0.00');
    expect(formatNumber(-1234567.891, '$#,##0.00')).toBe('-$1,234,567.89');
    expect(formatNumber(267909488.31, '$#,##0.00')).toBe('$267,909,488.31');
  });
  it('coma decimal y punto de miles: #.##0,00', () => {
    expect(formatNumber(1234567.891, '#.##0,00')).toBe('1.234.567,89');
    expect(formatNumber(5, '#.##0,00')).toBe('5,00');
    expect(formatNumber(2111, '#.##0')).toBe('2.111');
  });
  it('enteros, sin miles, decimales', () => {
    expect(formatNumber(1234.5, '#,##0')).toBe('1,235');
    expect(formatNumber(1234.4, '#,##0')).toBe('1,234');
    expect(formatNumber(1234, '0')).toBe('1234');
    expect(formatNumber(3.14159, '0.0')).toBe('3.1');
    expect(formatNumber(3.14159, '0,00')).toBe('3,14');
    expect(formatNumber(1234.5, '#,##0.00')).toBe('1,234.50');
  });
  it('porcentajes: el valor es una fracción', () => {
    expect(formatNumber(0.153, '0.0%')).toBe('15.3%');
    expect(formatNumber(0.5, '0%')).toBe('50%');
    expect(formatNumber(1.2, '0.00%')).toBe('120.00%');
    expect(formatNumber(-0.05, '0.0%')).toBe('-5.0%');
  });
  it('prefijos y sufijos: euro, unidad, espacios', () => {
    expect(formatNumber(1234.5, '€#,##0.00')).toBe('€1,234.50');
    expect(formatNumber(1234.5, '#,##0.00 MXN')).toBe('1,234.50 MXN');
    expect(formatNumber(1234.5, '$ #,##0')).toBe('$ 1,235');
  });
  it('nulos, NaN e infinito dan texto vacío', () => {
    for (const v of [null, undefined, NaN, Infinity]) expect(formatNumber(v as number, '$#,##0.00')).toBe('');
  });
  it('-0 y redondeos a cero no llevan signo', () => {
    expect(formatNumber(-0.001, '0.00')).toBe('0.00');
    expect(formatNumber(-0, '#,##0')).toBe('0');
  });
  it('parseNumberPattern interpreta separadores', () => {
    expect(parseNumberPattern('$#,##0.00')).toMatchObject({ prefix: '$', thousands: ',', decimal: '.', decimals: 2, pct: false });
    expect(parseNumberPattern('#.##0,00')).toMatchObject({ thousands: '.', decimal: ',', decimals: 2 });
    expect(parseNumberPattern('#,##0')).toMatchObject({ thousands: ',', decimals: 0 });
    expect(parseNumberPattern('#.##0')).toMatchObject({ thousands: '.', decimals: 0 });
    expect(parseNumberPattern('0.0%')).toMatchObject({ thousands: '', decimal: '.', decimals: 1, pct: true, suffix: '%' });
    expect(parseNumberPattern('0,000')).toMatchObject({ decimal: ',', decimals: 3 });
    expect(parseNumberPattern('#.###.##0')).toMatchObject({ thousands: '.' });
    expect(parseNumberPattern('abc')).toBeNull();
  });
  it('buildNumberPattern ↔ parse (ida y vuelta)', () => {
    for (const p of ['$#,##0.00', '#.##0,00', '0.0%', '#,##0', '€#,##0.00']) {
      expect(buildNumberPattern(parseNumberPattern(p)!)).toBe(p);
    }
  });
  it('sin patrón: usa el tipo de la columna', () => {
    expect(formatNumber(1234.5, undefined, { type: 'currency', unit: 'MXN' })).toBe('$1,234.50');
    expect(formatNumber(1234.5, undefined, { type: 'currency', unit: 'EUR' })).toBe('€1,234.50');
    expect(formatNumber(1234.5, undefined, { type: 'currency', unit: 'CHF' })).toBe('$1,234.50 CHF');
    expect(formatNumber(0.256, undefined, { type: 'percent' })).toBe('25.6%');
    expect(formatNumber(2140, undefined, { type: 'integer' })).toBe('2,140');
    expect(formatNumber(12, undefined, { type: 'number', unit: 'kg' })).toBe('12.00 kg');
    expect(defaultNumberPattern('id').thousands).toBe('');
  });
  it('applyNumberPattern con decimales muchos no truena', () => {
    expect(applyNumberPattern(1 / 3, { prefix: '', suffix: '', thousands: '', decimal: '.', decimals: 25, pct: false })).toMatch(/^0\.3333/);
  });
});

describe('compactNumber (ejes y etiquetas chicas)', () => {
  it('K, M, B con el prefijo del patrón', () => {
    expect(compactNumber(48871923.32, '$#,##0.00')).toBe('$48.9M');
    expect(compactNumber(2000000, '$#,##0.00')).toBe('$2M');
    expect(compactNumber(1500, '#,##0')).toBe('1.5K');
    expect(compactNumber(2_500_000_000, '#,##0')).toBe('2.5B');
    expect(compactNumber(950, '#,##0')).toBe('950');
    expect(compactNumber(0, '$#,##0.00')).toBe('$0');
    expect(compactNumber(-48871923, '$#,##0.00')).toBe('-$48.9M');
  });
  it('coma decimal y porcentajes', () => {
    expect(compactNumber(48871923, '#.##0,00')).toBe('48,9M');
    expect(compactNumber(0.153, '0.0%')).toBe('15.3%');
    expect(compactNumber(0.5, '0%')).toBe('50%');
    expect(compactNumber(12.34, '0.00')).toBe('12.34');
    expect(compactNumber(12, '0.00')).toBe('12');
  });
  it('nulos', () => {
    expect(compactNumber(null)).toBe('');
    expect(compactNumber(NaN, '0')).toBe('');
  });
});

describe('fechas', () => {
  it('dd/mm/yyyy, yyyy-mm-dd, mm/dd/yyyy', () => {
    expect(formatDate('2026-03-05', 'dd/mm/yyyy')).toBe('05/03/2026');
    expect(formatDate('2026-03-05', 'yyyy-mm-dd')).toBe('2026-03-05');
    expect(formatDate('2026-03-05', 'mm/dd/yyyy')).toBe('03/05/2026');
    expect(formatDate('2026-03-05', 'd/m/yy')).toBe('5/3/26');
  });
  it('meses con nombre en el idioma del documento', () => {
    expect(formatDate('2026-03-05', 'dd mmm yyyy', 'es')).toBe('05 mar 2026');
    expect(formatDate('2026-03-05', 'dd mmm yyyy', 'en')).toBe('05 Mar 2026');
    expect(formatDate('2026-12-25', 'd "de" mmmm', 'es')).toBe('25 de diciembre');
    expect(formatDate('2026-12-25', 'mmmm d, yyyy', 'en')).toBe('December 25, 2026');
  });
  it('hora: mm después de hh son minutos', () => {
    expect(formatDate('2026-03-05T14:07:09', 'dd/mm/yyyy hh:mm')).toBe('05/03/2026 14:07');
    expect(formatDate('2026-03-05T14:07:09', 'hh:mm:ss')).toBe('14:07:09');
    expect(formatDate('2026-03-05T14:07:09', 'h:mm AM/PM')).toBe('2:07 PM');
    expect(formatDate('2026-03-05 09:05', 'hh:mm')).toBe('09:05');
  });
  it('sin patrón: dd/mm/yyyy en español y mm/dd/yyyy en inglés', () => {
    expect(formatDate('2026-03-05', undefined, 'es')).toBe('05/03/2026');
    expect(formatDate('2026-03-05', undefined, 'en')).toBe('03/05/2026');
  });
  it('entradas raras no truenan', () => {
    expect(formatDate('', 'dd/mm/yyyy')).toBe('');
    expect(formatDate(null, 'dd/mm/yyyy')).toBe('');
    expect(formatDate('no es fecha', 'dd/mm/yyyy')).toBe('no es fecha');
    expect(parseIsoDate('2026-13-40')).toBeNull();
  });
  it('periodos agrupados por el MCP', () => {
    expect(formatPeriod('2025-07', 'es')).toBe('jul 2025');
    expect(formatPeriod('2025-07', 'en')).toBe('Jul 2025');
    expect(formatPeriod('2025-Q3', 'es')).toBe('T3 2025');
    expect(formatPeriod('2025-Q3', 'en')).toBe('Q3 2025');
    expect(formatPeriod('2025-W07', 'es')).toBe('S7 2025');
    expect(formatPeriod('2025', 'es')).toBeNull();
    expect(formatPeriod('abc', 'es')).toBeNull();
  });
  it('formatTemporal: con agrupación usa el periodo; sin ella la fecha con su patrón', () => {
    expect(formatTemporal('2025-07', 'dd/mm/yyyy', 'es', 'month')).toBe('jul 2025');
    expect(formatTemporal('2025', undefined, 'es', 'year')).toBe('2025');
    expect(formatTemporal('2025-07-14', 'dd/mm/yyyy', 'es', 'day')).toBe('14/07/2025');
    expect(formatTemporal('2025-07-14', 'dd/mm/yyyy', 'es')).toBe('14/07/2025');
    expect(formatTemporal('2025-07', undefined, 'en')).toBe('Jul 2025');
  });
});

describe('formatValue: según la columna de la fuente', () => {
  const importe = { type: 'currency' as const, format: '$#,##0.00', unit: 'MXN' };
  const monto = { type: 'number' as const, format: '#.##0,00' };
  it('moneda y número con coma decimal', () => {
    expect(formatValue(18402117.4, importe, { lang: 'es' })).toBe('$18,402,117.40');
    expect(formatValue(267909488.31, monto, { lang: 'es' })).toBe('267.909.488,31');
  });
  it('conteo de una columna con decimales sale entero y conserva los separadores de la columna', () => {
    expect(formatValue(2111, monto, { agg: 'count' })).toBe('2.111');
    expect(formatValue(2111, importe, { agg: 'count-distinct' })).toBe('2,111');
    expect(effectivePattern(monto, { agg: 'count' }).pattern).toBe('#.##0');
  });
  it('promedio de enteros trae decimales; formato propio de la medida manda', () => {
    expect(formatValue(12.5, { type: 'integer', format: '#,##0' }, { agg: 'avg' })).toBe('12.50');
    expect(formatValue(0.153, importe, { format: '0.0%' })).toBe('15.3%');
  });
  it('porcentaje sin patrón, fechas, categorías, booleanos y nulos', () => {
    expect(formatValue(0.153, { type: 'percent' })).toBe('15.3%');
    expect(formatValue('2025-07-14', { type: 'date', format: 'dd/mm/yyyy' })).toBe('14/07/2025');
    expect(formatValue('2025-07', { type: 'date', format: 'dd/mm/yyyy' }, { grain: 'month', lang: 'en' })).toBe('Jul 2025');
    expect(formatValue('Región A', { type: 'category' })).toBe('Región A');
    expect(formatValue(true, undefined, { lang: 'es' })).toBe('Sí');
    expect(formatValue(false, undefined, { lang: 'en' })).toBe('No');
    expect(formatValue('true', { type: 'boolean' }, { lang: 'en' })).toBe('Yes');
    expect(formatValue(null, importe)).toBe('');
    expect(formatValue(undefined, undefined)).toBe('');
  });
  it('columna desconocida: número con formato por omisión y texto tal cual', () => {
    expect(formatValue(1234.5, undefined)).toBe('1,234.50');
    expect(formatValue('hola', undefined)).toBe('hola');
  });
});
