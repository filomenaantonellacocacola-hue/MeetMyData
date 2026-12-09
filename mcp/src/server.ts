// Servidor MCP de Meet my data (stdio). Las 12 herramientas del contrato (notas/contrato-mcp.md).
// Corre con Node >= 18 y sin la app instalada. Todo el código de la app que reusa se empaqueta (mcp/build.mjs).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { AGGREGATIONS } from '../../src/types/document';
import { UserError } from './errors';
import { makeEnv, type Env } from './env';
import { listComponents } from './components';
import { loadTable } from './data/load';
import { resolveUserPath } from './paths';
import { profileTable } from './data/profile';
import { runQuery, type QuerySpec } from './data/query';
import { createDashboard, rebuildDashboard, setElementData, validateProject, type DashboardSpec } from './dashboard';
import type { DataSpec } from './binding';
import { buildHtml } from './html/build';
import { createStyleTool, getStyleTool, installStyleTool, listStylesTool } from './styles';

export const SERVER_NAME = 'meet-my-data';
export const SERVER_VERSION = '1.0.0';
export const QUERY_MAX_ROWS = 1000;

const lang = z.enum(['es', 'en']).optional().describe("Idioma de los textos y errores: 'es' (por omisión) o 'en'.");
const agg = z.enum(['sum', 'avg', 'count', 'count-distinct', 'min', 'max', 'median', 'first', 'last', 'none']);
// (la lista debe coincidir con AGGREGATIONS de src/types/document.ts; una prueba lo verifica)
export const AGG_NAMES: readonly string[] = AGGREGATIONS;
const measure = z.object({
  field: z.string().describe('Nombre EXACTO de la columna (o "*" con agg "count" para contar filas).'),
  agg: agg.describe('sum | avg | count | count-distinct | min | max | median | first | last | none'),
  label: z.string().optional().describe('Nombre visible de la medida, p. ej. "Ventas totales".'),
  format: z.string().optional(),
});
const filter = z.object({
  field: z.string(),
  op: z.enum(['=', '!=', '>', '>=', '<', '<=', 'in', 'between', 'contains']),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))]).describe('"in" lleva una lista; "between" lleva [desde, hasta]. Las fechas como AAAA-MM-DD.'),
});
const sortSpec = z.object({ by: z.string(), dir: z.enum(['asc', 'desc']).optional() });
const timeGrain = z.enum(['day', 'week', 'month', 'quarter', 'year']);
const dataSpec = z.object({
  sourceId: z.string().describe('Id de una fuente declarada en "sources".'),
  measures: z.array(measure).default([]).describe('Qué se mide. Puede omitirse (o ir vacía) en filtros, búsquedas y elementos que solo agrupan por dimensiones.'),
  dimensions: z.array(z.string()).optional().describe('Columnas por las que se agrupa (eje X, categorías, filas de la tabla).'),
  timeGrain: timeGrain.optional(),
  calc: z.string().optional().describe('Cálculo en texto para quien construye el HTML, p. ej. "vs. año anterior". Sin valores reales.'),
  filters: z.union([z.string(), z.array(filter)]).optional().describe('Preferible: lista de filtros estructurados (se aplican a los datos). Un texto solo se documenta, no se aplica.'),
  sort: z.union([z.string(), z.array(sortSpec)]).optional(),
  limit: z.number().int().positive().optional().describe('Top N.'),
  note: z.string().optional(),
});
const elementSpec = z.object({
  type: z.string().describe('Un ComponentType (kpi, chart-line, chart-bar, table…; ver list_components) o text | rect | image.'),
  title: z.string().optional().describe('Título del elemento. Usa texto GENÉRICO: el .mmd no debe llevar datos reales (nada de nombres de clientes ni cifras).'),
  width: z.number().int().min(1).max(12).optional().describe('Columnas de la cuadrícula (1–12). Por omisión según el tipo.'),
  height: z.union([z.enum(['S', 'M', 'L', 'XL']), z.number()]).optional(),
  data: dataSpec.optional(),
  props: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  note: z.string().optional().describe('Nota para quien construye el HTML (qué resaltar, cómo se comporta).'),
  src: z.string().optional().describe('Solo para type "image": ruta de la imagen.'),
  x: z.number().optional(),
  y: z.number().optional(),
  w: z.number().optional(),
  h: z.number().optional(),
  linkPage: z.string().optional().describe('Nombre de la página a la que lleva al hacer clic.'),
});
const dashboardSpec = z.object({
  name: z.string().describe('Nombre del dashboard; también da el nombre de los archivos.'),
  description: z.string().optional().describe('Para quién es y qué decisión apoya.'),
  lang,
  style: z.object({ baseStyleId: z.string(), mix: z.record(z.string(), z.string()).optional() }).optional().describe('Estilo del catálogo o propio (list_styles). mix: {palette|typography|shape|charts|layout: idDeOtroEstilo}.'),
  styleFile: z.string().optional().describe('Ruta de un .mmstyle propio (alternativa a "style").'),
  canvas: z.enum(['desktop-hd', 'desktop', 'laptop', 'tablet', 'mobile']).optional(),
  nav: z.enum(['tabs', 'sidebar', 'none']).optional().describe('Navegación entre páginas (solo con 2+ páginas).'),
  header: z.boolean().optional().describe('Encabezado con el nombre del dashboard.'),
  logo: z.string().optional().describe('Ruta de un logo png/jpg para el encabezado.'),
  sources: z.array(z.object({ id: z.string(), path: z.string(), sheet: z.string().optional(), name: z.string().optional(), note: z.string().optional() })).optional(),
  pages: z.array(z.object({ name: z.string(), note: z.string().optional(), elements: z.array(elementSpec) })).min(1),
  outDir: z.string().optional().describe('Carpeta de salida (dentro de la carpeta de trabajo). Por omisión meet-my-data/<slug>/.'),
});

type Json = unknown;
const text = (v: Json) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v, null, 2) }] });
const fail = (msg: string) => ({ isError: true, content: [{ type: 'text' as const, text: msg }] });

function guarded<A extends { lang?: 'es' | 'en' }>(fn: (a: A) => Json): (a: A) => Promise<ReturnType<typeof text> | ReturnType<typeof fail>> {
  return async (a: A) => {
    try {
      return text(fn(a));
    } catch (e) {
      const l = a?.lang ?? 'es';
      if (e instanceof UserError) return fail(e.text(l));
      const msg = e instanceof Error ? e.message : String(e);
      const code = (e as NodeJS.ErrnoException)?.code;
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
        return fail(l === 'en' ? `Cannot access a file (${code}): ${msg}. Close the file if it is open in Excel or another program, or check its permissions, and try again.` : `No puedo acceder a un archivo (${code}): ${msg}. Ciérralo si lo tienes abierto en Excel u otro programa, o revisa sus permisos, y vuelve a intentar.`);
      }
      if (code === 'ENOENT') return fail(l === 'en' ? `File or folder not found: ${msg}. Check the path.` : `No encuentro un archivo o carpeta: ${msg}. Revisa la ruta.`);
      return fail(l === 'en' ? `Unexpected error: ${msg}. Try again; if it repeats, report this message.` : `Error inesperado: ${msg}. Vuelve a intentar; si se repite, avisa con este mensaje.`);
    }
  };
}

export function buildServer(env: Env = makeEnv()): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool(
    'list_styles',
    {
      title: 'Listar estilos',
      description:
        'Lista los estilos visuales disponibles: los del catálogo (28) y los propios (.mmstyle en meet-my-data/estilos y en la carpeta compartida). Úsala ANTES de create_dashboard para elegir un estilo por familia, modo (light/dark) o uso (ventas, finanzas, rh…). Devuelve id, nombre, familia, modo, usos, descripción y colores principales. Ejemplo: { "mode": "dark", "use": "finanzas" }.',
      inputSchema: { lang, family: z.string().optional(), mode: z.enum(['light', 'dark']).optional(), use: z.string().optional() },
    },
    guarded((a: { lang?: 'es' | 'en'; family?: string; mode?: 'light' | 'dark'; use?: string }) => listStylesTool(env, a)),
  );

  server.registerTool(
    'get_style',
    {
      title: 'Ver un estilo',
      description: 'Devuelve los tokens COMPLETOS de un estilo (paleta, tipografía, formas, gráficas). Úsala para ver exactamente cómo se verá o como base para create_style. Ejemplo: { "id": "saas-limpio" }.',
      inputSchema: { id: z.string(), lang },
    },
    guarded((a: { id: string; lang?: 'es' | 'en' }) => getStyleTool(env, a)),
  );

  server.registerTool(
    'list_components',
    {
      title: 'Listar moldes de componentes',
      description:
        'Lista los moldes que se pueden poner en el dashboard (kpi, chart-line, chart-bar, table, tabs…): nombre, tamaño por omisión, qué datos piden (medidas, dimensiones, si aceptan timeGrain), props que entienden y cuándo usarlos. Úsala para decidir qué elemento corresponde a cada pregunta del negocio. Ejemplo: { "lang": "es" }.',
      inputSchema: { lang },
    },
    guarded((a: { lang?: 'es' | 'en' }) => listComponents(a.lang ?? 'es')),
  );

  server.registerTool(
    'profile_data',
    {
      title: 'Perfilar datos',
      description:
        'Lee un archivo de datos REAL (CSV/TSV, XLSX, JSON) y devuelve su perfil: filas, columnas con tipo y formato (moneda, %, fechas dd/mm vs mm/dd, miles), nulos, distintos, mínimo/máximo/promedio/suma, valores más frecuentes, tendencia mensual de hasta 3 medidas y una muestra de 5 filas. Es lo PRIMERO que se hace con los datos del usuario: sirve para diseñar a la medida. Si el Excel trae varias hojas devuelve sheetsInfo (filas y columnas de cada una) y notes (qué hoja se leyó; si había títulos arriba, en qué fila están los encabezados): léelos y confirma con el usuario si algo no cuadra. Una columna que se llama como un importe (monto, precio, total, costo…) con 2 decimales trae suggestedType "currency" y suggestedUnit (type no cambia). Rutas: absolutas o relativas, con espacios y acentos, con / o \. Ejemplo: { "path": "datos/ventas 2026.xlsx", "sheet": "Ventas" }. Los valores reales solo se ven aquí y en query_data; nunca van al .mmd.',
      inputSchema: { path: z.string().describe('Ruta absoluta o relativa a la carpeta de trabajo.'), sheet: z.string().optional().describe('Solo XLSX: nombre de la hoja (por omisión la primera).'), maxRows: z.number().int().positive().optional().describe('Analizar solo las primeras N filas.'), lang },
    },
    guarded((a: { path: string; sheet?: string; maxRows?: number; lang?: 'es' | 'en' }) => {
      const table = loadTable(a.path, { sheet: a.sheet, maxRows: a.maxRows, cwd: env.cwd });
      return profileTable(table, resolveUserPath(a.path, env.cwd), a.lang ?? 'es');
    }),
  );

  server.registerTool(
    'query_data',
    {
      title: 'Consultar datos',
      description:
        'Calcula una agregación EXACTA sobre los datos reales (mismo motor que usa create_dashboard): medidas (sum, avg, count, count-distinct, min, max, median, first, last, none), dimensiones, agrupación de fechas (timeGrain), filtros, orden y top N. Úsala para ENTENDER los datos y descubrir hallazgos antes de diseñar. Ejemplo: { "path": "ventas.csv", "measures": [{"field":"importe","agg":"sum","label":"Ventas"}], "dimensions": ["región"], "sort": [{"by":"Ventas","dir":"desc"}], "limit": 5 }. Devuelve { columns, rows, totalRows } (máx. 1000 filas).',
      inputSchema: {
        path: z.string(),
        sheet: z.string().optional(),
        measures: z.array(measure).default([]).describe('Qué se mide. Puede omitirse si solo quieres agrupar por dimensiones (p. ej. valores distintos).'),
        dimensions: z.array(z.string()).optional(),
        timeGrain: timeGrain.optional().describe('Agrupa las dimensiones de fecha: day, week, month, quarter, year.'),
        filters: z.array(filter).optional(),
        sort: z.array(sortSpec).optional().describe('by = nombre de dimensión o label/field de medida.'),
        limit: z.number().int().positive().optional(),
        lang,
      },
    },
    guarded((a: { path: string; sheet?: string; measures: QuerySpec['measures']; dimensions?: string[]; timeGrain?: QuerySpec['timeGrain']; filters?: QuerySpec['filters']; sort?: QuerySpec['sort']; limit?: number; lang?: 'es' | 'en' }) => {
      const table = loadTable(a.path, { sheet: a.sheet, cwd: env.cwd });
      const res = runQuery(table, { measures: a.measures, dimensions: a.dimensions, timeGrain: a.timeGrain, filters: a.filters, sort: a.sort, limit: a.limit });
      return { columns: res.columns, rows: res.rows.slice(0, QUERY_MAX_ROWS), totalRows: res.totalRows };
    }),
  );

  server.registerTool(
    'create_dashboard',
    {
      title: 'Crear dashboard',
      description:
        'Crea el plano del dashboard como archivo .mmd (se abre en Meet my data para editarlo). Acomoda los elementos solo en la cuadrícula (KPIs arriba), agrega encabezado y navegación si se piden, y enlaza cada elemento con sus datos. REGLA DE PRIVACIDAD: el .mmd lleva SOLO datos FALSOS (mismo formato y escala, nunca los valores reales; categorías genéricas como "Región A"); los datos REALES vuelven en la respuesta (realData, por id de elemento) y TAMBIÉN se escribe el dashboard final <slug>.html con los datos reales (htmlPath): es el entregable para el usuario (un solo archivo, abre con doble clic, sin internet, con filtros, páginas y tooltips). Por eso los títulos, notas y props que escribas deben ser genéricos (sin nombres ni cifras reales; los hallazgos van solo en tu respuesta al usuario). Ejemplo mínimo: { "name": "Ventas 2026", "sources": [{"id":"v","path":"ventas.csv"}], "nav": "tabs", "pages": [{"name":"Resumen","elements":[{"type":"kpi","title":"Ventas del año","width":3,"data":{"sourceId":"v","measures":[{"field":"importe","agg":"sum"}]}},{"type":"chart-line","title":"Ventas por mes","width":9,"data":{"sourceId":"v","measures":[{"field":"importe","agg":"sum"}],"dimensions":["fecha"],"timeGrain":"month"}}]}] }. Escribe solo el .mmd (y una copia en la carpeta compartida si existe).',
      inputSchema: dashboardSpec.shape,
    },
    guarded((a: DashboardSpec) => createDashboard(env, a)),
  );

  server.registerTool(
    'rebuild_dashboard',
    {
      title: 'Recalcular datos reales de un .mmd editado',
      description:
        'Lee un .mmd que el usuario editó en la app y vuelve a calcular los datos REALES de cada elemento con su fuente (DataSource.location) y su enlace de datos. Úsala cuando el usuario mueva, agregue o cambie elementos y te devuelva el .mmd. Devuelve realData (por id de elemento), missingData (elementos de datos SIN "data": pregunta al usuario o usa set_element_data), changed, refreshed (elementos cuyo dato falso se regeneró) y warnings. Regenera en el .mmd el dato falso de los elementos nuevos, de los marcados stale por la app y de los que cambiaron de medida, dimensión, agrupación, filtro, orden o tope (el .mmd nunca queda con un dato falso que no corresponda al enlace) y vuelve a escribir el dashboard final <slug>.html con los datos reales (htmlPath). Ejemplo: { "mmdPath": "meet-my-data/ventas-2026/ventas-2026.mmd" }.',
      inputSchema: { mmdPath: z.string(), outDir: z.string().optional(), lang },
    },
    guarded((a: { mmdPath: string; outDir?: string; lang?: 'es' | 'en' }) => rebuildDashboard(env, a)),
  );

  server.registerTool(
    'build_html',
    {
      title: 'Generar el dashboard final (HTML con datos reales)',
      description:
        'Escribe el dashboard TERMINADO como un solo archivo <slug>.html junto al .mmd: recalcula los datos REALES (mismo motor que rebuild_dashboard) y dibuja todo fiel al plano y al estilo: páginas con menú funcional (#hash), KPIs con formato, gráficas (barras, líneas, áreas, dona, mapa de calor, embudo…), tablas que se ordenan, filtros de lista y de fecha que recalculan en el navegador, tooltips y pie discreto. Abre con doble clic en cualquier navegador SIN internet; se adapta al celular. Contiene datos reales: queda SOLO en la carpeta de trabajo, nunca en la compartida. create_dashboard y rebuild_dashboard ya lo llaman al terminar: usa esta herramienta para volver a generarlo (p. ej. si cambió el archivo de datos) o para elegir otra ruta de salida. Devuelve { htmlPath, pages, elements, missingData, warnings, bytes, filtersLive, fonts }. Ejemplo: { "mmdPath": "meet-my-data/ventas-2026/ventas-2026.mmd" }.',
      inputSchema: { mmdPath: z.string(), outPath: z.string().optional().describe('Ruta del .html (por omisión, junto al .mmd). Debe estar dentro de la carpeta de trabajo.'), lang },
    },
    guarded((a: { mmdPath: string; outPath?: string; lang?: 'es' | 'en' }) => buildHtml(env, a)),
  );

  server.registerTool(
    'set_element_data',
    {
      title: 'Asignar datos a un elemento',
      description:
        'Enlaza (o cambia) los datos de UN elemento de un .mmd existente: recalcula y escribe su dato falso en el .mmd y devuelve el REAL. Úsala para los elementos que aparecen en missingData de rebuild_dashboard o para corregir un enlace. La fuente (sourceId) debe existir ya en el proyecto. Ejemplo: { "mmdPath": "…/ventas.mmd", "elementId": "bar-3", "data": {"sourceId":"v","measures":[{"field":"importe","agg":"sum"}],"dimensions":["región"]} }.',
      inputSchema: { mmdPath: z.string(), elementId: z.string(), data: dataSpec, lang },
    },
    guarded((a: { mmdPath: string; elementId: string; data: DataSpec; lang?: 'es' | 'en' }) => setElementData(env, a)),
  );

  server.registerTool(
    'create_style',
    {
      title: 'Crear un estilo propio',
      description:
        'Guarda un estilo visual propio (.mmstyle) a partir de tokens (colores, tipografía, formas) que dedujiste de una captura o de una guía de marca. La validación es TOLERANTE: acepta colores rgb()/nombres, corrige el contraste del texto, cambia fuentes por las empaquetadas y completa lo que falte, avisando de cada cambio; solo falla si faltan los colores esenciales (palette.background, surface, text, primary). Usa get_style de un estilo parecido como plantilla. Se guarda en meet-my-data/estilos/ (y en la carpeta compartida si existe). Ejemplo: { "tokens": {"id":"marca-acme","name":{"es":"Acme","en":"Acme"},"mode":"light","palette":{…}}, "source":"captura del dashboard de ventas" }.',
      inputSchema: { tokens: z.record(z.string(), z.unknown()).describe('StyleTokens (puede venir incompleto o con formatos sueltos).'), source: z.string().optional().describe('De dónde salió: "captura de…", "guía de marca".'), lang },
    },
    guarded((a: { tokens: unknown; source?: string; lang?: 'es' | 'en' }) => createStyleTool(env, a)),
  );

  server.registerTool(
    'install_style',
    {
      title: 'Instalar un .mmstyle',
      description: 'Toma un archivo .mmstyle que el usuario ya tiene, lo valida (tolerante) y lo copia a meet-my-data/estilos/ (y a la carpeta compartida si existe) para poder usarlo en create_dashboard. Ejemplo: { "path": "Descargas/mi-marca.mmstyle" }.',
      inputSchema: { path: z.string(), lang },
    },
    guarded((a: { path: string; lang?: 'es' | 'en' }) => installStyleTool(env, a)),
  );

  server.registerTool(
    'validate_project',
    {
      title: 'Validar un .mmd',
      description: 'Revisa un .mmd: formato válido (parseProject) y además que las fuentes y campos de cada elemento existan, que los enlaces entre páginas apunten a páginas reales, que no haya elementos fuera del lienzo ni datos reales dentro. Devuelve { ok, errors, warnings }. Úsala antes de entregar el .mmd al usuario. Ejemplo: { "path": "meet-my-data/ventas-2026/ventas-2026.mmd" }.',
      inputSchema: { path: z.string(), lang },
    },
    guarded((a: { path: string; lang?: 'es' | 'en' }) => validateProject(env, a)),
  );

  return server;
}

export async function runStdio(): Promise<void> {
  const server = buildServer();
  await server.connect(new StdioServerTransport());
}

// Al ejecutarse como programa (no dentro de las pruebas) arranca por stdio.
if (!process.env.VITEST && !process.env.MMD_MCP_NO_AUTOSTART) {
  runStdio().catch((e) => {
    process.stderr.write(`meet-my-data-mcp: ${e instanceof Error ? e.stack : String(e)}\n`);
    process.exit(1);
  });
}
