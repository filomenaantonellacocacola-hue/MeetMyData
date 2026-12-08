// CONTRATO de estilos. DUEÑO: Lead. Mez implementa el catálogo y el resolutor.
// Un estilo = conjunto de "tokens" (como una muestra de pintura) que pinta todo el plano.

import type { Lang } from './document';

export type StyleFamily =
  | 'suave' // pastel, redondeado, amable
  | 'corporativo' // claro, sobrio (Power BI / Tableau)
  | 'saas' // tarjetas blancas, números grandes (Databox)
  | 'minimal' // mucho blanco, casi sin bordes
  | 'editorial' // tipografía con carácter, tipo revista
  | 'oscuro' // fondos oscuros elegantes
  | 'neon' // oscuro con acentos brillantes
  | 'terminal' // denso, monoespaciado, tipo Bloomberg
  | 'brutalista'; // crudo: bordes gruesos, sombras duras, colores planos

/** Orden de "suave" a "crudo" para el muestrario. */
export const FAMILY_ORDER: StyleFamily[] = [
  'suave', 'minimal', 'saas', 'corporativo', 'editorial', 'oscuro', 'neon', 'terminal', 'brutalista',
];

export type StyleUse = 'ejecutivo' | 'finanzas' | 'ventas' | 'marketing' | 'rh' | 'operaciones' | 'proyectos' | 'producto' | 'trading';

export interface Localized {
  es: string;
  en: string;
}

export interface StylePalette {
  background: string; // fondo de la página
  surface: string; // fondo de tarjetas
  surfaceAlt: string; // tarjetas secundarias / encabezados
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  accent: string;
  positive: string;
  negative: string;
  warning: string;
  /** Colores de series para gráficas (6 a 8). */
  series: string[];
}

export interface StyleTypography {
  headingFamily: string; // nombre CSS de la fuente, empaquetada localmente (licencia OFL)
  bodyFamily: string;
  numberFamily: string; // para KPIs y cifras
  headingWeight: number;
  numberWeight: number;
  baseSize: number; // px
  kpiSize: number; // px del valor del KPI
  uppercaseLabels: boolean;
  letterSpacing: number; // px, para etiquetas
}

export interface StyleShape {
  radius: number; // radio de esquinas de tarjetas
  borderWidth: number;
  shadow: 'none' | 'soft' | 'medium' | 'hard'; // hard = sombra desplazada sólida (brutalista)
  cardStyle: 'flat' | 'outlined' | 'elevated' | 'glass' | 'filled';
}

export interface StyleLayout {
  density: 'compact' | 'comfortable' | 'spacious';
  gap: number; // px entre tarjetas
  padding: number; // px dentro de tarjetas
}

export interface StyleCharts {
  lineWidth: number;
  curve: 'linear' | 'smooth' | 'step';
  gridLines: 'none' | 'horizontal' | 'both';
  barRadius: number;
  areaOpacity: number; // 0..1
  donutThickness: number; // 0..1 (fracción del radio)
}

export interface StyleTokens {
  id: string; // kebab-case, único
  name: Localized;
  family: StyleFamily;
  description: Localized;
  uses: StyleUse[];
  mode: 'light' | 'dark';
  /** Imagen de inspiración de la carpeta del usuario, si aplica (solo referencia interna). */
  inspiredBy?: string;
  palette: StylePalette;
  typography: StyleTypography;
  shape: StyleShape;
  layout: StyleLayout;
  charts: StyleCharts;
}

export type StylePart = 'palette' | 'typography' | 'shape' | 'charts' | 'layout';

export type { Lang };
