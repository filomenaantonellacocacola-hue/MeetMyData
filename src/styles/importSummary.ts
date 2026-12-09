// Resumen en lenguaje llano de lo que se corrigió al importar un estilo (T14-7). Puro: cuenta los avisos por tipo de cosa
// que la persona entiende (colores, tipos de letra, medidas) y deja el detalle técnico para «Ver detalle».
import type { IssueCode, StyleIssue } from '../export/styleFile';
import type { Lang } from '../types/document';
import { translate } from '../i18n';

type Bucket = 'colors' | 'fonts' | 'numbers' | 'other';

const BUCKET: Partial<Record<IssueCode, Bucket>> = {
  colorsConverted: 'colors', colorInvalid: 'colors', contrastFixed: 'colors', contrastUnreachable: 'colors', mutedFixed: 'colors',
  seriesFilled: 'colors', seriesTrimmed: 'colors', seriesFixed: 'colors',
  fontMapped: 'fonts',
  clamped: 'numbers', badValue: 'numbers', enumFixed: 'numbers',
};
/** Avisos de "limpieza" del archivo (nombre, id, formato) que no cambian cómo se ve: no entran en el resumen. */
const HOUSEKEEPING = new Set<IssueCode>(['codeFence', 'notWrapped', 'wrongApp', 'newerVersion', 'nameFilled', 'nameDerived', 'descriptionFilled', 'descriptionDerived', 'truncated', 'idNormalized', 'idGenerated', 'idCollision']);

/** Cuántas cosas se ajustaron: un aviso de varios colores a la vez (colorsConverted) cuenta por todos ellos. */
function weight(w: StyleIssue): number {
  if (w.code === 'colorsConverted') return Math.max(1, Number(w.detail?.count ?? 1));
  if (w.code === 'seriesFixed') return Math.max(1, Number(w.detail?.invalid ?? 0) + Number(w.detail?.duplicates ?? 0));
  return 1;
}

export interface PlainCounts { colors: number; fonts: number; numbers: number; other: number }

export function countAdjustments(warnings: StyleIssue[]): PlainCounts {
  const c: PlainCounts = { colors: 0, fonts: 0, numbers: 0, other: 0 };
  for (const w of warnings) {
    if (HOUSEKEEPING.has(w.code)) continue;
    c[BUCKET[w.code] ?? 'other'] += weight(w);
  }
  return c;
}

/** «Se ajustó para que se lea bien: 3 colores y 1 tipo de letra.» (o «se importó tal cual» si no hubo nada visible). */
export function plainSummary(warnings: StyleIssue[], lang: Lang): string {
  const c = countAdjustments(warnings);
  const t = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const parts: string[] = [];
  for (const k of ['colors', 'fonts', 'numbers', 'other'] as const) {
    const n = c[k];
    if (n > 0) parts.push(n === 1 ? t(`styles.report.plain.${k}.one`) : t(`styles.report.plain.${k}`, { n }));
  }
  if (parts.length === 0) return t('styles.report.plain.ok');
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')}${t('styles.report.plain.and')}${parts[parts.length - 1]}`;
  return t('styles.report.plain.some', { parts: list });
}
