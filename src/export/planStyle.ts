// Cómo se ven las pestañas (activa / inactiva), el menú lateral y el encabezado, dicho con los tokens del estilo, para que la IA
// los reproduzca como en la imagen del plano (T21). Una línea por componente; solo los que el plano usa. Puro.
import type { Lang } from '../types/document';
import type { StyleTokens } from '../types/style';
import { translate } from '../i18n';
import { readableOn } from '../render/color';

const hex = (c: string) => c.toLowerCase();

export function componentStyleLines(t: StyleTokens, lang: Lang, use: { tabs: boolean; sidebar: boolean; header: boolean }): string[] {
  if (!use.tabs && !use.sidebar && !use.header) return [];
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const p = t.palette;
  const hw = t.typography.headingWeight;
  const out: string[] = [`### ${tr('export.md.cs.title')}`];
  if (use.tabs) {
    if (t.shape.radius >= 12) {
      out.push(`- ${tr('export.md.cs.tabs.pill', { primary: hex(p.primary), on: hex(readableOn(p.primary)), muted: hex(p.textMuted), w: hw })}`);
    } else {
      out.push(`- ${tr('export.md.cs.tabs.line', { text: hex(p.text), muted: hex(p.textMuted), primary: hex(p.primary), w: hw, px: Math.max(3, t.shape.borderWidth + 1) })}`);
    }
  }
  if (use.sidebar) {
    out.push(`- ${tr('export.md.cs.sidebar', { primary: hex(p.primary), text: hex(p.text), pct: t.mode === 'dark' ? 20 : 12, w: hw })}`);
  }
  if (use.header) {
    out.push(`- ${tr('export.md.cs.header', { text: hex(p.text), primary: hex(p.primary), alt: hex(p.surfaceAlt), border: hex(p.border), accent: hex(p.accent), font: t.typography.headingFamily, w: hw, on: hex(readableOn(p.accent)) })}`);
  }
  return out;
}
