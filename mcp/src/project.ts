// Lectura de un .mmd existente y de sus archivos hermanos (datos locales). Compartido por rebuild, set_element_data y build_html.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import type { DashElement, DashPage, DataSource, Lang, MMDDocument } from '../../src/types/document';
import { parseProject } from '../../src/export/project';
import { UserError } from './errors';
import { resolveUserPath } from './paths';
import { readText, type Env } from './env';
import { openSource, type DataSpec, type Source } from './binding';
import type { FilterSpec } from './data/query';

/** Archivo local junto al .mmd con lo que NO puede ir dentro de él (hojas y filtros con valores reales). */
export interface Sidecar {
  app: 'meet-my-data-datos';
  version: 1;
  note: string;
  sources: Record<string, { sheet?: string }>;
  elements: Record<string, { filters?: FilterSpec[]; spec?: string }>;
}

/** Huella del enlace de datos (medidas, dimensiones, agrupación, filtros, orden, tope) con el que se generó el snapshot falso.
 *  Si en el .mmd cambia y la huella guardada no, el snapshot ya no corresponde y rebuild_dashboard lo regenera.
 *  Es un hash: no revela valores. */
export function bindingFingerprint(b: NonNullable<DashElement['data']>): string {
  const canon = {
    s: b.sourceId,
    m: (b.measures ?? []).map((m) => [m.field, m.agg, m.label ?? '']),
    d: b.dimensions ?? [],
    g: b.timeGrain ?? '',
    f: (b.filters ?? '').trim(),
    o: (b.sort ?? '').trim(),
    l: b.limit ?? 0,
  };
  return createHash('sha1').update(JSON.stringify(canon)).digest('hex').slice(0, 16);
}

export const sidecarPath = (mmdAbs: string): string => mmdAbs.replace(/\.mmd$/i, '') + '.datos.json';

export function readSidecar(mmdAbs: string): Sidecar | null {
  try {
    const raw = JSON.parse(fs.readFileSync(sidecarPath(mmdAbs), 'utf8')) as Sidecar;
    return raw && raw.app === 'meet-my-data-datos' ? raw : null;
  } catch {
    return null;
  }
}

export const newSidecar = (): Sidecar => ({
  app: 'meet-my-data-datos',
  version: 1,
  note: 'Datos locales de Meet my data (filtros y hojas reales para recalcular). No lo compartas: puede contener valores reales. / Local data: may contain real values, do not share.',
  sources: {},
  elements: {},
});

export function loadMmd(env: Env, file: string, lang: Lang): { doc: MMDDocument; abs: string } {
  const { text, abs } = readText(file, env);
  const res = parseProject(text);
  if (!res.ok) throw new UserError(`El archivo «${abs}» no es un .mmd válido (${res.error.code}${res.error.detail ? `: ${res.error.detail}` : ''}). Guárdalo de nuevo desde Meet my data o vuelve a crearlo con create_dashboard.`, `File \"${abs}\" is not a valid .mmd (${res.error.code}${res.error.detail ? `: ${res.error.detail}` : ''}). Save it again from Meet my data or re-create it with create_dashboard.`, 'badProject');
  void lang;
  return { doc: res.doc, abs };
}

export function allElements(doc: MMDDocument): { page: DashPage; el: DashElement }[] {
  return doc.pages.flatMap((page) => page.elements.map((el) => ({ page, el })));
}

/** Dónde está el archivo de datos de una fuente (relativo a la carpeta de trabajo o a la del .mmd). */
export function dataPathOf(env: Env, ds: DataSource, mmdDir: string): string {
  if (!ds.location) throw new UserError(`La fuente «${ds.id}» no tiene \"location\" (ruta del archivo de datos): no se puede recalcular. Vuelve a crear el dashboard con create_dashboard indicando la ruta en "sources".`, `Source \"${ds.id}\" has no \"location\" (data file path): cannot recompute. Re-create the dashboard with create_dashboard giving the path in "sources".`, 'noLocation');
  const cands = [resolveUserPath(ds.location, env.cwd), resolveUserPath(ds.location, mmdDir)];
  return cands.find((c) => fs.existsSync(c)) ?? cands[0];
}

export function sourceFromDoc(env: Env, ds: DataSource, side: Sidecar | null, mmdDir: string, cache: Map<string, Source>, lang: Lang = 'es'): Source {
  const hit = cache.get(ds.id);
  if (hit) return hit;
  const found = dataPathOf(env, ds, mmdDir);
  const sheet = side?.sources?.[ds.id]?.sheet ?? /(?:hoja «|sheet \")([^»\"]+)/.exec(ds.connection)?.[1];
  const src = openSource({ id: ds.id, path: found, sheet, name: ds.name, note: ds.note }, env.cwd, lang);
  src.path = ds.location!;
  cache.set(ds.id, src);
  return src;
}

export const specFromBinding = (b: NonNullable<DashElement['data']>): DataSpec => ({
  sourceId: b.sourceId,
  measures: b.measures,
  dimensions: b.dimensions,
  timeGrain: b.timeGrain,
  calc: b.calc,
  filters: undefined,
  sort: b.sort,
  limit: b.limit,
  note: b.note,
});
