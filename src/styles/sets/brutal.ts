// Estilos crudos: brutalista.
import type { StyleTokens } from '../../types/style';

export const brutalStyles: StyleTokens[] = [
  {
    id: 'brutalista-concreto',
    name: { es: 'Concreto crudo', en: 'Raw Concrete' },
    family: 'brutalista',
    description: {
      es: 'Bordes negros gruesos, sombras duras y colores planos. Sin adornos, con carácter.',
      en: 'Thick black borders, hard shadows and flat colors. No frills, all attitude.',
    },
    uses: ['producto', 'marketing', 'proyectos'],
    mode: 'light',
    palette: {
      background: '#e8e4da', surface: '#ffffff', surfaceAlt: '#ffe45c', border: '#111111',
      text: '#111111', textMuted: '#454545', primary: '#2f4cff', accent: '#ff3b8d',
      positive: '#087a35', negative: '#d81f14', warning: '#e6a800',
      series: ['#2f4cff', '#ff3b8d', '#ffd400', '#00b37a', '#ff7a1a', '#111111'],
    },
    typography: {
      headingFamily: 'Space Grotesk', bodyFamily: 'Space Grotesk', numberFamily: 'Space Grotesk',
      headingWeight: 700, numberWeight: 700, baseSize: 13, kpiSize: 40, uppercaseLabels: true, letterSpacing: 1,
    },
    shape: { radius: 0, borderWidth: 3, shadow: 'hard', cardStyle: 'outlined' },
    layout: { density: 'comfortable', gap: 20, padding: 16 },
    charts: { lineWidth: 4, curve: 'linear', gridLines: 'both', barRadius: 0, areaOpacity: 0.35, donutThickness: 0.45 },
  },
  {
    id: 'brutalista-naranja-obra',
    name: { es: 'Naranja de obra', en: 'Safety Orange' },
    family: 'brutalista',
    description: {
      es: 'Encabezados naranja, borde negro y barras gruesas. Se lee como señal de obra.',
      en: 'Orange headers, black borders and chunky bars. Reads like a construction sign.',
    },
    uses: ['operaciones', 'ventas', 'rh'],
    mode: 'light',
    inspiredBy: 'images (1).jfif',
    palette: {
      background: '#fffaf0', surface: '#ffffff', surfaceAlt: '#ffb000', border: '#1a1a1a',
      text: '#1a1a1a', textMuted: '#505050', primary: '#ff9500', accent: '#1a6dff',
      positive: '#007a3d', negative: '#d9241d', warning: '#e69500',
      series: ['#ff9500', '#1a6dff', '#009e50', '#e5261f', '#1a1a1a', '#8e44ad'],
    },
    typography: {
      headingFamily: 'Space Grotesk', bodyFamily: 'Space Grotesk', numberFamily: 'IBM Plex Mono',
      headingWeight: 700, numberWeight: 700, baseSize: 12, kpiSize: 34, uppercaseLabels: true, letterSpacing: 0.6,
    },
    shape: { radius: 0, borderWidth: 2, shadow: 'hard', cardStyle: 'filled' },
    layout: { density: 'comfortable', gap: 16, padding: 14 },
    charts: { lineWidth: 3, curve: 'step', gridLines: 'horizontal', barRadius: 0, areaOpacity: 0.3, donutThickness: 0.5 },
  },
];
