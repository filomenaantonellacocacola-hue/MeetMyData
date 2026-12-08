// Dibujo e interacción de UN elemento en el lienzo (figuras, texto, imagen, molde). DUEÑA: Astra.
// El molde de componente lo dibuja <ComponentView/> (de Mez); aquí solo se le pone Group + eventos.
import { memo, type ReactNode } from 'react';
import { Group, Rect, Ellipse, Line, Arrow, Text, Shape, Image as KImage } from 'react-konva';
import type { Context } from 'konva/lib/Context';
import type { KonvaEventObject } from 'konva/lib/Node';
import type { Shape as KShape } from 'konva/lib/Shape';
import { ComponentView } from '../../render/ComponentView';
import type { Paint } from '../../render/paint';
import type { DashElement, FreehandElement, ImageElement, Lang } from '../../types/document';
import type { StyleTokens } from '../../types/style';
import { labelRect } from '../geometry';
import { useImage } from '../images';
import { tracePath } from '../paths';
import { PENCIL_TENSION } from '../pencil';
import { isFilledFreehand, paintForElement } from './paintElement';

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
/** Zona cómoda para tocar un trazo delgado: al menos 12 px de pantalla. */
const HIT_SCREEN_PX = 12;

/** Trazo libre / figura fusionada: Shape propio (curva suave, varios anillos con relleno par-impar,
 *  zona de toque de 12 px de pantalla que se recalcula con el zoom). */
function FreehandShape({ el, p, shadow }: { el: FreehandElement; p: Paint; shadow: Record<string, unknown> }) {
  const rings = el.rings && el.rings.length ? el.rings : null;
  const filled = isFilledFreehand(el);
  const tension = rings || el.recognizedAs ? 0 : PENCIL_TENSION;
  const trace = (ctx: Context) => {
    ctx.beginPath();
    if (rings) for (const r of rings) tracePath(ctx, r, true, 0);
    else tracePath(ctx, el.points, el.closed, tension);
  };
  return (
    <Shape
      width={el.width}
      height={el.height}
      fill={filled ? p.fill : undefined}
      fillRule="evenodd"
      stroke={p.stroke}
      strokeWidth={p.strokeWidth}
      lineCap="round"
      lineJoin="round"
      {...(filled ? shadow : {})}
      sceneFunc={(ctx: Context, shape: KShape) => {
        trace(ctx);
        if (filled) ctx.fillStrokeShape(shape);
        else ctx.strokeShape(shape);
      }}
      hitFunc={(ctx: Context, shape: KShape) => {
        trace(ctx);
        const scale = Math.abs(shape.getAbsoluteScale().x) || 1;
        if (filled) {
          ctx.setAttr('fillStyle', shape.colorKey);
          ctx.fill('evenodd');
        }
        ctx.setAttr('strokeStyle', shape.colorKey);
        ctx.setAttr('lineWidth', Math.max(HIT_SCREEN_PX / scale, p.strokeWidth));
        ctx.setAttr('lineCap', 'round');
        ctx.setAttr('lineJoin', 'round');
        ctx.stroke();
      }}
    />
  );
}

function ImageNode({ el }: { el: ImageElement }) {
  const img = useImage(el.src);
  if (!img) return <Rect width={el.width} height={el.height} fill="#d4d4d8" />;
  return <KImage image={img} width={el.width} height={el.height} />;
}

function ElementNodeBase({ el, tokens, lang, interactive, hideLabel, handlers }: Props) {
  const p = paintForElement(el, tokens);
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
      body = (
        <>
          <FreehandShape el={el} p={p} shadow={shadow} />
          {isFilledFreehand(el) || label ? labelText : null}
        </>
      );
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
