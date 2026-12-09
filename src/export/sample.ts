// Documento de ejemplo con el "caso del usuario" (para pruebas y para generar ejemplo-plano.md):
// un cuadrado con texto "KPI", debajo una gráfica de dispersión, un círculo con texto
// "Gráfico de completitud", un logo JPG y notas en 2 elementos.
import type { DashElement, Lang, MMDDocument } from '../types/document';

/** JPEG de 1×1 px (suficiente para probar el flujo de imágenes). */
export const TINY_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

export function userCaseDoc(lang: Lang = 'es', logoSrc: string = TINY_JPEG): MMDDocument {
  const es = lang === 'es';
  const base = { rotation: 0, style: {} };
  const elements: DashElement[] = [
    {
      ...base,
      id: 'kpi1',
      kind: 'rect',
      x: 24,
      y: 24,
      width: 336,
      height: 132,
      label: 'KPI',
      note: es ? 'Es el indicador principal.\nMuestra las ventas totales del mes.' : 'This is the main indicator.\nShows the total sales of the month.',
    },
    {
      ...base,
      id: 'scatter1',
      kind: 'component',
      componentType: 'chart-scatter',
      x: 24,
      y: 172,
      width: 456,
      height: 300,
      label: es ? 'Gráfica de dispersión' : 'Scatter plot',
      note: '',
      props: { series: 2, points: 30, showLegend: true, showGrid: true },
    },
    {
      ...base,
      id: 'circle1',
      kind: 'ellipse',
      x: 496,
      y: 172,
      width: 300,
      height: 300,
      label: es ? 'Gráfico de completitud' : 'Completion chart',
      note: es ? 'Debe mostrar el 72 % de avance del proyecto.' : 'It must show the 72 % project progress.',
    },
    {
      ...base,
      id: 'logo1',
      kind: 'image',
      x: 1200,
      y: 24,
      width: 200,
      height: 80,
      label: 'Logo',
      note: '',
      src: logoSrc,
      fileName: 'logo.jpg',
    },
  ];
  return {
    app: 'meet-my-data',
    version: 2,
    name: es ? 'Ventas del mes' : 'Monthly sales',
    description: es ? 'Tablero para que la dirección vea el avance de ventas.' : 'Board for management to follow sales progress.',
    lang,
    canvas: { preset: 'desktop', width: 1440, height: 900 },
    grid: { columns: 12, gutter: 16, margin: 24, snap: true, show: true },
    style: { baseStyleId: 'saas-limpio' },
    pages: [{ id: 'p1', name: es ? 'Resumen' : 'Overview', note: '', elements }],
    dataSources: [],
    embeddedStyles: [],
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}
