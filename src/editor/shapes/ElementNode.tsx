// Dibujo e interacción de UN elemento en el lienzo (figuras, texto, imagen, molde). DUEÑA: Astra.
// El molde de componente lo dibuja <ComponentView/> (de Mez); aquí solo se le pone Group + eventos.
import { memo, type ReactNode } from 'react';
import { Group, Rect, Ellipse, Line, Arrow, Text, Image as KImage } from 'react-konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { ComponentView } from '../../render/ComponentView';
import { paintFor } from '../../render/paint';
import type { DashElement, ImageElement, Lang } from '../../types/document';
import type { StyleTokens } from '../../types/style';
import { labelRect } from '../geometry';
import { useImage } from '../images';

type Ev = KonvaEventObject<MouseEvent>;
type DragEv = KonvaEventObject<DragEvent>;

/** Manejadores compartidos (estables) para no recrear funciones por elemento. */
export interface NodeHandlers {
  onDown(id: string, e: Ev): void;
  onClick(id: string, e: Ev): void;
  onDblClick(id: string, e: Ev): void;
  onDragStart(id: string, e: DragEv): void;
  onDragMove(id: string, e: DragEv): void;
  onDragEnd(id: string, e: DragEv): void;
  onEnter(id: string): void;
  onLeave(id: string): void;
}

interface Props {
  el: DashElement;
  tokens: StyleTokens;
  lang: Lang;
  /** Solo con la herramienta Seleccionar los elementos reaccionan al mouse. */
  interactive: boolean;
  /** Se oculta el texto mientras se edita en el lugar. */
  hideLabel: boolean;
  handlers: NodeHandlers;
}

const HIT_FILL = 'rgba(0,0,0,0)';

function ImageNode({ el }: { el: ImageElement }) {
  const img = useImage(el.src);
  if (!img) return <Rect width={el.width} height={el.height} fill="#d4d4d8" />;
  return <KImage image={img} width={el.width} height={el.height} />;
}

function ElementNodeBase({ el, tokens, lang, interactive, hideLabel, handlers }: Props) {
  const p = paintFor(el, tokens);
  const id = el.id;
  const label = hideLabel ? '' : el.label;
  const shadow = p.shadow
    ? { shadowColor: p.shadow.color, shadowBlur: p.shadow.blur, shadowOffsetX: p.shadow.offsetX, shadowOffsetY: p.shadow.offsetY, shadowOpacity: p.shadow.opacity }
    : {};
  const lr = labelRect(el);
  const labelText = (
    <Text
      x={lr.x}
      y={lr.y}
      width={lr.width}
      height={lr.height}
      text={label}
      align={lr.align}
      verticalAlign={lr.valign}
      fontFamily={p.fontFamily}
      fontSize={p.fontSize}
      fontStyle={String(p.fontWeight)}
      fill={p.textColor}
      lineHeight={1.2}
      padding={el.kind === 'text' ? 0 : 6}
      listening={false}
    />
  );

  let body: ReactNode = null;
  switch (el.kind) {
    case 'rect':
      body = (
        <>
          <Rect width={el.width} height={el.height} fill={p.fill} stroke={p.stroke} strokeWidth={p.strokeWidth} cornerRadius={p.cornerRadius} {...shadow} />
          {labelText}
        </>
      );
      break;
    case 'ellipse':
      body = (
        <>
          <Ellipse x={el.width / 2} y={el.height / 2} radiusX={el.width / 2} radiusY={el.height / 2} fill={p.fill} stroke={p.stroke} strokeWidth={p.strokeWidth} {...shadow} />
          {labelText}
        </>
      );
      break;
    case 'line':
    case 'arrow': {
      const Shape = el.kind === 'arrow' ? Arrow : Line;
      body = (
        <>
          <Shape
            points={el.points}
            stroke={p.stroke}
            fill={p.stroke}
            strokeWidth={p.strokeWidth}
            hitStrokeWidth={Math.max(14, p.strokeWidth + 8)}
            lineCap="round"
            lineJoin="round"
            pointerLength={8 + p.strokeWidth * 2}
            pointerWidth={8 + p.strokeWidth * 2}
          />
          {label ? labelText : null}
        </>
      );
      break;
    }
    case 'freehand':
      body = <Line points={el.points} closed={el.closed} stroke={p.stroke} fill={el.closed ? p.fill : undefined} strokeWidth={p.strokeWidth} lineCap="round" lineJoin="round" />;
      break;
    case 'text':
      body = (
        <>
          <Rect width={el.width} height={el.height} fill={HIT_FILL} />
          {labelText}
        </>
      );
      break;
    case 'image':
      body = <ImageNode el={el} />;
      break;
    case 'component':
      body = (
        <>
          <Rect width={el.width} height={el.height} fill={HIT_FILL} />
          <ComponentView element={hideLabel ? { ...el, label: '' } : el} tokens={tokens} lang={lang} />
        </>
      );
      break;
  }

  return (
    <Group
      id={id}
      name="mmd-el"
      x={el.x}
      y={el.y}
      rotation={el.rotation}
      opacity={el.kind === 'component' ? 1 : p.opacity}
      draggable={interactive && !el.locked}
      listening={interactive}
      onMouseDown={(e: Ev) => handlers.onDown(id, e)}
      onClick={(e: Ev) => handlers.onClick(id, e)}
      onDblClick={(e: Ev) => handlers.onDblClick(id, e)}
      onDragStart={(e: DragEv) => handlers.onDragStart(id, e)}
      onDragMove={(e: DragEv) => handlers.onDragMove(id, e)}
      onDragEnd={(e: DragEv) => handlers.onDragEnd(id, e)}
      onMouseEnter={() => handlers.onEnter(id)}
      onMouseLeave={() => handlers.onLeave(id)}
    >
      {body}
    </Group>
  );
}

export const ElementNode = memo(ElementNodeBase);
