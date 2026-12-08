// Lienzo principal (Konva). DUEÑA: Astra.
// CONTRATO:
//  - Dibuja doc.elements en orden; rect/ellipse/line/arrow/text/image/freehand con paintFor();
//    'component' con <ComponentView/> dentro de un Group posicionado/rotado.
//  - Fondo del área del dashboard = tokens.palette.background; cuadrícula de doc.grid.
//  - Registra registerCanvasExporter() al montar (y null al desmontar).
// STUB del Lead: dibuja sin interacción.
import { useEffect, useRef } from 'react';
import { Stage, Layer, Rect, Group, Text } from 'react-konva';
import type Konva from 'konva';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { useActiveTokens } from '../lib/useActiveTokens';
import { ComponentView } from '../render/ComponentView';
import { paintFor } from '../render/paint';
import { registerCanvasExporter } from '../lib/canvasExport';

export function CanvasStage() {
  const doc = useDocStore((s) => s.doc);
  const lang = useUiStore((s) => s.lang);
  const tokens = useActiveTokens();
  const stageRef = useRef<Konva.Stage>(null);

  useEffect(() => {
    registerCanvasExporter(async ({ pixelRatio }) => stageRef.current!.toDataURL({ pixelRatio }));
    return () => registerCanvasExporter(null);
  }, []);

  return (
    <div className="canvas-wrap">
      <Stage ref={stageRef} width={doc.canvas.width} height={doc.canvas.height}>
        <Layer>
          <Rect width={doc.canvas.width} height={doc.canvas.height} fill={tokens.palette.background} />
          {doc.elements.map((el) => {
            if (el.kind === 'component')
              return (
                <Group key={el.id} x={el.x} y={el.y} rotation={el.rotation}>
                  <ComponentView element={el} tokens={tokens} lang={lang} />
                </Group>
              );
            const p = paintFor(el, tokens);
            return (
              <Group key={el.id} x={el.x} y={el.y} rotation={el.rotation}>
                <Rect width={el.width} height={el.height} fill={p.fill} stroke={p.stroke} cornerRadius={p.cornerRadius} />
                <Text width={el.width} height={el.height} text={el.label} align="center" verticalAlign="middle" fill={p.textColor} />
              </Group>
            );
          })}
        </Layer>
      </Stage>
    </div>
  );
}
