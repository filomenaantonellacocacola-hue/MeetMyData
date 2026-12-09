// T18 · exploración: un dashboard de ventas con TODOS los moldes de datos, filtros y 3 páginas, en varios estilos.
// (La usa también tests/mcp.html.test.ts como especificación de prueba.)
import type { DashboardSpec } from '../../mcp/src/dashboard';

const sum = (f: string, extra: object = {}) => ({ sourceId: 'v', measures: [{ field: f, agg: 'sum' as const }], ...extra });

export function fullSpec(styleId: string, name: string): DashboardSpec {
  return {
    name,
    description: 'Seguimiento comercial',
    style: { baseStyleId: styleId },
    nav: 'tabs',
    header: true,
    sources: [{ id: 'v', path: 'datos/ventas.csv', name: 'Ventas' }],
    pages: [
      {
        name: 'Resumen',
        elements: [
          { type: 'filter-dropdown', title: 'Región', width: 3, height: 'S', data: { sourceId: 'v', measures: [], dimensions: ['región'] } },
          { type: 'filter-date', title: 'Periodo', width: 4, height: 'S', data: { sourceId: 'v', measures: [], dimensions: ['fecha'] } },
          { type: 'search', title: 'Buscar', width: 3, height: 'S' },
          { type: 'kpi', title: 'Ventas del periodo', width: 3, data: { ...sum('importe'), calc: 'variación vs. mes anterior' } },
          { type: 'kpi', title: 'Unidades', width: 3, data: sum('unidades') },
          { type: 'kpi', title: 'Clientes activos', width: 3, data: { sourceId: 'v', measures: [{ field: 'cliente', agg: 'count-distinct' }] } },
          { type: 'kpi', title: 'Descuento promedio', width: 3, data: { sourceId: 'v', measures: [{ field: 'descuento', agg: 'avg' }] } },
          { type: 'chart-area', title: 'Ventas por mes', width: 8, data: sum('importe', { dimensions: ['fecha'], timeGrain: 'month' }) },
          { type: 'chart-donut', title: 'Ventas por canal', width: 4, data: sum('importe', { dimensions: ['canal'] }) },
          { type: 'chart-bar', title: 'Ventas por región', width: 6, data: sum('importe', { dimensions: ['región'] }) },
          { type: 'chart-column-stacked', title: 'Trimestre y canal', width: 6, data: sum('importe', { dimensions: ['fecha', 'canal'], timeGrain: 'quarter' }) },
        ],
      },
      {
        name: 'Análisis',
        elements: [
          { type: 'chart-line', title: 'Unidades y descuento por mes', width: 6, data: { sourceId: 'v', measures: [{ field: 'unidades', agg: 'sum' }, { field: 'descuento', agg: 'avg' }], dimensions: ['fecha'], timeGrain: 'month' } },
          { type: 'chart-heatmap', title: 'Trimestre × canal', width: 6, data: sum('importe', { dimensions: ['canal', 'fecha'], timeGrain: 'quarter' }) },
          { type: 'chart-funnel', title: 'Embudo por producto', width: 4, data: sum('importe', { dimensions: ['producto'], limit: 5 }) },
          { type: 'chart-pie', title: 'Peso por canal', width: 4, data: sum('unidades', { dimensions: ['canal'] }) },
          { type: 'chart-map', title: 'Regiones', width: 4, data: sum('importe', { dimensions: ['región'] }) },
          { type: 'chart-gauge', title: 'Descuento medio', width: 4, data: { sourceId: 'v', measures: [{ field: 'descuento', agg: 'avg' }] } },
          { type: 'chart-progress', title: 'Avance de unidades', width: 4, data: { sourceId: 'v', measures: [{ field: 'unidades', agg: 'sum' }, { field: 'unidades', agg: 'max' }] } },
          { type: 'chart-scatter', title: 'Unidades vs importe por producto', width: 4, data: { sourceId: 'v', measures: [{ field: 'unidades', agg: 'sum' }, { field: 'importe', agg: 'sum' }], dimensions: ['producto'] } },
          { type: 'sparkline', title: 'Tendencia', width: 3, data: sum('importe', { dimensions: ['fecha'], timeGrain: 'month' }) },
          { type: 'chart-bar', title: 'Horizontal por producto', width: 5, props: { orientation: 'horizontal' }, data: sum('importe', { dimensions: ['producto'], limit: 8 }) },
          { type: 'legend', title: 'Leyenda', width: 3, data: sum('importe', { dimensions: ['canal'] }) },
          { type: 'chart-bar', title: 'Sin datos enlazados', width: 4 },
          { type: 'text', title: 'Nota: el canal digital crece más rápido que las tiendas', width: 6 },
        ],
      },
      {
        name: 'Detalle',
        elements: [
          { type: 'table', title: 'Detalle por producto y canal', width: 12, height: 'L', data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum', label: 'Ventas' }, { field: 'unidades', agg: 'sum', label: 'Unidades' }, { field: 'descuento', agg: 'avg', label: 'Descuento' }], dimensions: ['producto', 'canal'], sort: [{ by: 'Ventas', dir: 'desc' }], limit: 40 } },
        ],
      },
    ],
  };
}
