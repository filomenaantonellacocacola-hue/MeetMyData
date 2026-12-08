// Valores iniciales de cada molde al insertarlo. DUEÑO: Mez.
// CONTRATO: defaultComponent(type, lang) -> { width, height, label, props }
// STUB del Lead.
import type { ComponentProps, ComponentType, Lang } from '../types/document';
import { translate } from '../i18n';

export interface ComponentDefaults {
  width: number;
  height: number;
  label: string;
  props: ComponentProps;
}

export function defaultComponent(type: ComponentType, lang: Lang): ComponentDefaults {
  if (type === 'kpi') return { width: 240, height: 120, label: translate(lang, 'component.kpi'), props: { value: '1,234', delta: '+12%', deltaDirection: 'up' } };
  return { width: 400, height: 260, label: translate(lang, `component.${type}`), props: {} };
}
