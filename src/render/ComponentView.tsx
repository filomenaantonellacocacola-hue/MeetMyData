// Dibujo de los moldes de componentes (KPI, gráficas, tablas...) con el estilo activo. DUEÑO: Mez.
// CONTRATO: <ComponentView element tokens lang /> devuelve un <Group> de react-konva dibujado
// en coordenadas locales (0..element.width, 0..element.height), sin posición ni rotación
// propias (Astra las pone en el Group padre) y con listening={false}.
// Debe redibujarse correctamente al cambiar width/height.
// STUB del Lead.
import { Group, Rect, Text } from 'react-konva';
import type { ComponentElement, Lang } from '../types/document';
import type { StyleTokens } from '../types/style';

export interface ComponentViewProps {
  element: ComponentElement;
  tokens: StyleTokens;
  lang: Lang;
}

export function ComponentView({ element, tokens }: ComponentViewProps) {
  const { width, height } = element;
  return (
    <Group listening={false}>
      <Rect width={width} height={height} fill={tokens.palette.surface} stroke={tokens.palette.border} cornerRadius={tokens.shape.radius} />
      <Text x={12} y={12} width={width - 24} text={element.label} fill={tokens.palette.textMuted} fontFamily={tokens.typography.bodyFamily} fontSize={tokens.typography.baseSize} />
    </Group>
  );
}
