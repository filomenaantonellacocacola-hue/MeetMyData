// Catálogo de estilos y resolutor. DUEÑO: Mez.
// CONTRATO (firmas que usa el editor; no cambiar sin avisar al Lead):
//   listStyles(): StyleTokens[]                  -> todos, ordenados por FAMILY_ORDER
//   getStyle(id): StyleTokens                    -> el estilo o el de por defecto si no existe
//   resolveTokens(sel: StyleSelection): StyleTokens -> estilo final (Fase 2: aplica sel.mix)
// STUB del Lead: un solo estilo para que la app compile. Mez lo reemplaza.
import type { StyleSelection } from '../types/document';
import type { StyleTokens } from '../types/style';

const saasLimpio: StyleTokens = {
  id: 'saas-limpio',
  name: { es: 'SaaS limpio', en: 'Clean SaaS' },
  family: 'saas',
  description: { es: 'Tarjetas blancas, números grandes.', en: 'White cards, big numbers.' },
  uses: ['ejecutivo', 'ventas', 'marketing'],
  mode: 'light',
  palette: {
    background: '#f4f5f7', surface: '#ffffff', surfaceAlt: '#f9fafb', border: '#e5e7eb',
    text: '#111827', textMuted: '#6b7280', primary: '#2563eb', accent: '#7c3aed',
    positive: '#16a34a', negative: '#dc2626', warning: '#f59e0b',
    series: ['#2563eb', '#7c3aed', '#14b8a6', '#f59e0b', '#ef4444', '#64748b'],
  },
  typography: {
    headingFamily: 'Inter', bodyFamily: 'Inter', numberFamily: 'Inter',
    headingWeight: 600, numberWeight: 700, baseSize: 13, kpiSize: 32, uppercaseLabels: false, letterSpacing: 0,
  },
  shape: { radius: 12, borderWidth: 1, shadow: 'soft', cardStyle: 'elevated' },
  layout: { density: 'comfortable', gap: 16, padding: 16 },
  charts: { lineWidth: 2, curve: 'smooth', gridLines: 'horizontal', barRadius: 4, areaOpacity: 0.15, donutThickness: 0.35 },
};

const ALL: StyleTokens[] = [saasLimpio];

export function listStyles(): StyleTokens[] {
  return ALL;
}

export function getStyle(id: string): StyleTokens {
  return ALL.find((s) => s.id === id) ?? saasLimpio;
}

export function resolveTokens(sel: StyleSelection): StyleTokens {
  return getStyle(sel.baseStyleId);
}
