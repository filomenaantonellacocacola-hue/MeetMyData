// Capa 'mmd-ui': todo lo que ayuda a editar y NO sale en la imagen exportada
// (transformer, marco de selección, guías, borde al pasar el mouse, insignias de nota, vista previa de dibujo).
// DUEÑA: Astra.
import { useEffect, useMemo, useRef } from 'react';
import { Layer, Rect, Ellipse, Line, Arrow, Text, Group, Circle, Transformer } from 'react-konva';
import type Konva from 'konva';
import { useDocStore, selectElements } from '../store/doc';
import { useUiStore } from '../store/ui';
import type { DashElement, LineElement } from '../types/document';
import {
  MIN_SIZE, computeResizeSnap, constrainLineEnd, lineEnds, lineGeometry, normalizeAngle,
  rotatedBounds, roundTo, type Box, type Pt,
} from './geometry';
import { snapEnabled, snapPoint, snapThreshold, currentSnapTargets } from './actions';
import { PENCIL_TENSION, scaleFreehand } from './pencil';
import { useViewStore } from './view';
import { useT } from '../i18n';
import { bindingIssues, describeBinding, snapshotStale } from './dataModel';
import { useActiveTokens } from '../lib/useActiveTokens';

export const GUIDE_COLOR = '#e5007e';
let accentCache: string | null = null;
export function uiAccent(): string {
  if (!accentCache) {
    const v = typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim() : '';
    accentCache = v || '#6d28d9';
  }
  return accentCache;
}

export interface ShapeDraft {
  tool: 'rect' | 'ellipse' | 'line' | 'arrow';
  a: Pt;
  b: Pt;
  box: Box;
}
/** Trazo de lápiz en curso: puntos planos absolutos [x1,y1,x2,y2…]; `straight` = recta (Shift). */
export interface PencilDraft {
  tool: 'pencil';
  pts: number[];
  straight: boolean;
}
export type Draft = ShapeDraft | PencilDraft;

interface Props {
  getNode(id: string): Konva.Node | undefined;
  marquee: Box | null;
  draft: Draft | null;
}

type TBox = { x: number; y: number; width: number; height: number; rotation: number };

const isLine = (e: DashElement): e is LineElement => e.kind === 'line' || e.kind === 'arrow';
const setCursor = (e: Konva.KonvaEventObject<MouseEvent>, c: string) => {
  const el = e.target.getStage()?.container();
  if (el) el.style.cursor = c;
};

export function UiLayer({ getNode, marquee, draft }: Props) {
  const elements = useDocStore(selectElements);
  const selectedIds = useDocStore((s) => s.selectedIds);
  const tool = useDocStore((s) => s.tool);
  const scale = useViewStore((s) => s.scale);
  const guides = useViewStore((s) => s.guides);
  const hoverId = useViewStore((s) => s.hoverId);
  const editing = useViewStore((s) => s.editing);
  const trRef = useRef<Konva.Transformer>(null);
  const accent = uiAccent();
  const px = 1 / scale;

  const selected = useMemo(() => elements.filter((e) => selectedIds.includes(e.id) && !e.hidden), [elements, selectedIds]);
  const trEls = useMemo(() => (editing || tool !== 'select' ? [] : selected.filter((e) => !e.locked && !isLine(e))), [selected, editing, tool]);
  const outlineEls = useMemo(
    () => selected.filter((e) => !trEls.includes(e) && !(selected.length === 1 && isLine(e) && !e.locked)),
    [selected, trEls],
  );
  const singleLine = tool === 'select' && !editing && selected.length === 1 && isLine(selected[0]) && !selected[0].locked ? (selected[0] as LineElement) : null;
  const hasImage = trEls.some((e) => e.kind === 'image');

  // react-konva dibuja con su propio renderizador, que confirma los cambios del árbol de Konva un poco
  // DESPUÉS que React DOM: el nodo de un elemento recién creado (o con otro tamaño) puede no estar listo
  // cuando corre este efecto. Por eso se reintenta por cuadros hasta encontrar todos los nodos.
  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    let cancelled = false;
    let tries = 0;
    const attach = () => {
      if (cancelled) return;
      const found = trEls.map((e) => getNode(e.id)).filter((n): n is Konva.Node => !!n);
      if (found.length < trEls.length && tries++ < 20) {
        requestAnimationFrame(attach);
        return;
      }
      tr.nodes(found);
      tr.forceUpdate();
      tr.getLayer()?.batchDraw();
    };
    attach();
    // segunda pasada tras el siguiente cuadro: toma el tamaño ya aplicado a los nodos
    requestAnimationFrame(attach);
    return () => {
      cancelled = true;
    };
  }, [trEls, elements, getNode]);

  const boundBox = (oldBox: TBox, newBox: TBox): TBox => {
    const v = useViewStore.getState();
    if (newBox.width < MIN_SIZE * v.scale || newBox.height < MIN_SIZE * v.scale) return oldBox;
    const canSnap = snapEnabled() && Math.abs(newBox.rotation) < 1e-6 && Math.abs(oldBox.rotation) < 1e-6 && !hasImage && !v.shiftDown;
    if (!canSnap) {
      if (v.guides.length) v.setGuides([]);
      return newBox;
    }
    const toDoc = (b: TBox): Box => ({ x: (b.x - v.x) / v.scale, y: (b.y - v.y) / v.scale, width: b.width / v.scale, height: b.height / v.scale });
    const r = computeResizeSnap(toDoc(oldBox), toDoc(newBox), currentSnapTargets(trEls.map((e) => e.id)), snapThreshold());
    v.setGuides(r.guides);
    return { ...newBox, x: r.box.x * v.scale + v.x, y: r.box.y * v.scale + v.y, width: r.box.width * v.scale, height: r.box.height * v.scale };
  };

  const onTransformEnd = () => {
    const tr = trRef.current;
    if (!tr) return;
    const pageEls = selectElements(useDocStore.getState());
    const patches: { id: string; patch: Partial<DashElement> }[] = [];
    for (const node of tr.nodes()) {
      const el = pageEls.find((e) => e.id === node.id());
      if (!el) continue;
      const sx = Math.abs(node.scaleX());
      const sy = Math.abs(node.scaleY());
      const patch: Partial<DashElement> = {
        x: roundTo(node.x(), 2),
        y: roundTo(node.y(), 2),
        width: roundTo(Math.max(MIN_SIZE, el.width * sx), 2),
        height: roundTo(Math.max(MIN_SIZE, el.height * sy), 2),
        rotation: normalizeAngle(node.rotation()),
      };
      if (el.kind === 'freehand') Object.assign(patch, scaleFreehand(el, sx, sy));
      patches.push({ id: el.id, patch });
      node.scaleX(1);
      node.scaleY(1);
    }
    useViewStore.getState().setGuides([]);
    if (patches.length) useDocStore.getState().updateElements(patches);
  };

  // ---- extremos de una línea ----
  const moveEnd = (el: LineElement, which: 0 | 1, e: Konva.KonvaEventObject<DragEvent>) => {
    const other = lineEnds(el)[which === 0 ? 1 : 0];
    const raw = { x: e.target.x(), y: e.target.y() };
    const sp = e.evt.shiftKey ? { point: raw, guides: [] } : snapPoint(raw, e.evt.altKey);
    const end = constrainLineEnd(other, sp.point, e.evt.shiftKey);
    e.target.position(end);
    useViewStore.getState().setGuides(sp.guides);
    const geo = which === 0 ? lineGeometry(end, other) : lineGeometry(other, end);
    useDocStore.getState().transientUpdate([{ id: el.id, patch: geo }]);
  };

  const hover = hoverId && tool === 'select' && !selectedIds.includes(hoverId) ? elements.find((e) => e.id === hoverId) : undefined;
  const notes = elements.filter((e) => !e.hidden && e.note.trim() !== '');
  const dataEls = elements.filter((e) => !e.hidden && e.data);
  const staleEls = dataEls.filter((e) => snapshotStale(e.data));
  const tokens = useActiveTokens();
  const dataSources = useDocStore((s) => s.doc.dataSources);
  const dataDoc = useMemo(() => ({ dataSources }), [dataSources]);
  const t = useT();

  return (
    <Layer name="mmd-ui">
      {hover && !hover.hidden && !isLine(hover) && (
        <Rect x={hover.x} y={hover.y} rotation={hover.rotation} width={hover.width} height={hover.height} stroke={accent} strokeWidth={1} strokeScaleEnabled={false} opacity={0.7} listening={false} />
      )}

      {/* seleccionados que el transformer no cubre (bloqueados, líneas en grupo) */}
      {outlineEls.map((el) => {
        const b = rotatedBounds(el);
        return <Rect key={el.id} x={b.x} y={b.y} width={b.width} height={b.height} stroke={el.locked ? '#a1a1aa' : accent} strokeWidth={1} strokeScaleEnabled={false} dash={[4, 3]} listening={false} />;
      })}

      <Transformer
        ref={trRef}
        rotateEnabled
        flipEnabled={false}
        ignoreStroke
        keepRatio={hasImage}
        anchorSize={9}
        anchorCornerRadius={2}
        anchorStroke={accent}
        anchorFill="#ffffff"
        borderStroke={accent}
        borderStrokeWidth={1.5}
        rotateAnchorOffset={22}
        boundBoxFunc={boundBox}
        onTransformEnd={onTransformEnd}
      />

      {singleLine && lineEnds(singleLine).map((p, i) => (
        <Circle
          key={i}
          x={p.x}
          y={p.y}
          radius={5 * px}
          fill="#ffffff"
          stroke={accent}
          strokeWidth={1.5}
          strokeScaleEnabled={false}
          draggable
          onDragMove={(e) => moveEnd(singleLine, i as 0 | 1, e)}
          onDragEnd={() => {
            useViewStore.getState().setGuides([]);
            useDocStore.getState().commitTransient();
          }}
          onMouseEnter={(e) => setCursor(e, 'crosshair')}
          onMouseLeave={(e) => setCursor(e, '')}
        />
      ))}

      {/* vista previa al dibujar */}
      {draft && (draft.tool === 'rect' || draft.tool === 'ellipse') && (
        <Group listening={false}>
          {draft.tool === 'rect' ? (
            <Rect {...draft.box} fill="rgba(109,40,217,0.08)" stroke={accent} strokeWidth={1.5} strokeScaleEnabled={false} />
          ) : (
            <Ellipse x={draft.box.x + draft.box.width / 2} y={draft.box.y + draft.box.height / 2} radiusX={draft.box.width / 2} radiusY={draft.box.height / 2} fill="rgba(109,40,217,0.08)" stroke={accent} strokeWidth={1.5} strokeScaleEnabled={false} />
          )}
          <Text x={draft.box.x + draft.box.width + 6 * px} y={draft.box.y + draft.box.height + 6 * px} text={`${Math.round(draft.box.width)} × ${Math.round(draft.box.height)}`} fontSize={11 * px} fill={accent} />
        </Group>
      )}
      {draft && draft.tool === 'arrow' && (
        <Arrow points={[draft.a.x, draft.a.y, draft.b.x, draft.b.y]} stroke={accent} fill={accent} strokeWidth={2} strokeScaleEnabled={false} pointerLength={10 * px} pointerWidth={10 * px} listening={false} />
      )}
      {draft && draft.tool === 'line' && (
        <Line points={[draft.a.x, draft.a.y, draft.b.x, draft.b.y]} stroke={accent} strokeWidth={2} strokeScaleEnabled={false} listening={false} />
      )}
      {draft && draft.tool === 'pencil' && (
        <Line
          points={draft.pts}
          stroke={accent}
          strokeWidth={2}
          strokeScaleEnabled={false}
          tension={draft.straight ? 0 : PENCIL_TENSION}
          lineCap="round"
          lineJoin="round"
          listening={false}
        />
      )}

      {marquee && <Rect {...marquee} fill="rgba(109,40,217,0.08)" stroke={accent} strokeWidth={1} strokeScaleEnabled={false} listening={false} />}

      {guides.map((g, i) => (
        <Line
          key={i}
          points={g.orientation === 'v' ? [g.pos, g.from, g.pos, g.to] : [g.from, g.pos, g.to, g.pos]}
          stroke={GUIDE_COLOR}
          strokeWidth={1}
          strokeScaleEnabled={false}
          listening={false}
        />
      ))}

      {/* valores por recalcular: velo suave + rótulo, solo en el editor (esta capa no se exporta) */}
      {staleEls.map((el) => (
        <Group key={'stale-' + el.id} name="mmd-stale" x={el.x} y={el.y} rotation={el.rotation} listening={false}>
          <Rect width={el.width} height={el.height} fill={tokens.palette.surface} opacity={0.5} listening={false} />
          <Group x={0} y={Math.max(0, el.height - 22 * px)} scaleX={px} scaleY={px} listening={false}>
            <Rect x={6} y={2} width={Math.min(Math.max(40, el.width / px - 12), 108)} height={18} cornerRadius={9} fill="#f59e0b" listening={false} />
            <Text x={6} y={2} width={Math.min(Math.max(40, el.width / px - 12), 108)} height={18} align="center" verticalAlign="middle" text={t('data.render.stale')} fontSize={10.5} fontStyle="600" fill="#ffffff" wrap="none" ellipsis listening={false} />
          </Group>
        </Group>
      ))}

      {/* insignias de datos: un cilindro arriba a la izquierda; con el puntero encima, "Fuente · cálculo por dimensión".
          Rojo si la fuente o una columna ya no existe. Esta capa no sale en la imagen exportada. */}
      {dataEls.map((el) => {
        const bad = bindingIssues(el.data, dataDoc).length > 0;
        const tip = () => describeBinding(el.data!, dataDoc, t);
        return (
          <Group
            key={'data-' + el.id}
            name="mmd-data-badge"
            x={el.x}
            y={el.y}
            rotation={el.rotation}
            scaleX={px}
            scaleY={px}
            onMouseDown={(e) => {
              e.cancelBubble = true;
              if (tool !== 'select') return;
              useDocStore.getState().select([el.id]);
              useUiStore.getState().setRightTab('element');
            }}
            onMouseEnter={(e) => {
              setCursor(e, 'pointer');
              useUiStore.getState().setDataTip({ text: tip(), x: e.evt.clientX, y: e.evt.clientY });
            }}
            onMouseMove={(e) => useUiStore.getState().setDataTip({ text: tip(), x: e.evt.clientX, y: e.evt.clientY })}
            onMouseLeave={(e) => {
              setCursor(e, '');
              useUiStore.getState().setDataTip(null);
            }}
          >
            <Group x={14} y={-14}>
              <Circle radius={9} fill={bad ? '#dc2626' : '#0284c7'} stroke="#ffffff" strokeWidth={1.5} shadowColor="rgba(0,0,0,0.35)" shadowBlur={4} shadowOffsetY={1} />
              <Ellipse x={0} y={-3} radiusX={4.5} radiusY={1.9} stroke="#ffffff" strokeWidth={1.3} listening={false} />
              <Line points={[-4.5, -3, -4.5, 3]} stroke="#ffffff" strokeWidth={1.3} listening={false} />
              <Line points={[4.5, -3, 4.5, 3]} stroke="#ffffff" strokeWidth={1.3} listening={false} />
              <Line points={[-4.5, 3, 0, 5.2, 4.5, 3]} tension={0.5} stroke="#ffffff" strokeWidth={1.3} listening={false} />
              <Line points={[-4.5, 0, 0, 2.2, 4.5, 0]} tension={0.5} stroke="#ffffff" strokeWidth={1} opacity={0.8} listening={false} />
            </Group>
          </Group>
        );
      })}

      {/* insignias de nota (no salen en la imagen exportada porque esta capa no se exporta) */}
      {notes.map((el) => {
        const r = (el.rotation * Math.PI) / 180;
        return (
          <Group
            key={el.id}
            name="mmd-note-badge"
            x={el.x + el.width * Math.cos(r)}
            y={el.y + el.width * Math.sin(r)}
            scaleX={px}
            scaleY={px}
            onMouseDown={(e) => {
              e.cancelBubble = true;
              if (tool !== 'select') return;
              useDocStore.getState().select([el.id]);
              useUiStore.getState().setRightTab('element');
            }}
            onMouseEnter={(e) => setCursor(e, 'pointer')}
            onMouseLeave={(e) => setCursor(e, '')}
          >
            <Circle radius={9} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.5} shadowColor="rgba(0,0,0,0.35)" shadowBlur={4} shadowOffsetY={1} />
            <Line points={[-4, -3, 4, -3]} stroke="#ffffff" strokeWidth={1.5} lineCap="round" listening={false} />
            <Line points={[-4, 0, 4, 0]} stroke="#ffffff" strokeWidth={1.5} lineCap="round" listening={false} />
            <Line points={[-4, 3, 1, 3]} stroke="#ffffff" strokeWidth={1.5} lineCap="round" listening={false} />
          </Group>
        );
      })}
    </Layer>
  );
}
