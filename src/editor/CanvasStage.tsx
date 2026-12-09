// Lienzo principal (Konva): papel, cuadrícula, elementos y capa de interfaz. DUEÑA: Astra.
// Capas: 'mmd-paper' (fondo + sombra), 'mmd-grid', 'mmd-content' (elementos), 'mmd-ui' (edición, no se exporta).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Konva from 'konva';
import { Stage, Layer, Rect } from 'react-konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useDocStore, selectElements } from '../store/doc';
import { useUiStore } from '../store/ui';
import { useActiveTokens } from '../lib/useActiveTokens';
import { registerCanvasExporter } from '../lib/canvasExport';
import type { ComponentType } from '../types/document';
import { COMPONENT_TYPES } from '../types/document';
import {
  MIN_SIZE, boxFromDrag, columnRects, computeSnap, constrainLineEnd, expandToGroups, lineGeometry,
  marqueeHits, rotatedBounds, roundTo, screenToDoc, unionBox, type Box, type Guide, type Pt, type SnapTargets,
} from './geometry';
import { useEditorShortcuts } from './shortcuts';
import {
  COMPONENT_MIME, DEFAULT_SHAPE_SIZE, currentSnapTargets, importImageFile, insertComponent, isSupportedImage, snapBox,
  snapEnabled, snapPoint, snapThreshold, startEditing, toast,
} from './actions';
import { exportPaperImage } from './exporter';
import { PencilOptions } from './PencilOptions';
import { MIN_STROKE_SCREEN_PX, RDP_SCREEN_PX, straightEnd, strokeToElement } from './pencil';
import { usePencilPrefs } from './pencilPrefs';
import { ElementNode, type NodeHandlers } from './shapes/ElementNode';
import { TextEditor } from './TextEditor';
import { UiLayer, type Draft, type ShapeDraft } from './UiLayer';
import { ZoomControls } from './ZoomControls';
import { useWorkspace } from '../store/workspace';
import { stageHolder, useViewStore } from './view';
import './editor.css';

Konva.dragDistance = 3;
Konva.dragButtons = [0];

type StageEv = KonvaEventObject<MouseEvent>;

interface DragState {
  ids: string[];
  start: Map<string, Pt>;
  startBox: Box;
  targets: SnapTargets;
  delta: Pt;
}

/** Corre un gesto con el mouse hasta soltar, aunque el puntero salga del lienzo. */
function runGesture(onMove: (ev: MouseEvent) => void, onUp: (ev: MouseEvent) => void) {
  const move = (ev: MouseEvent) => onMove(ev);
  const up = (ev: MouseEvent) => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    onUp(ev);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

export function CanvasStage() {
  const doc = useDocStore((s) => s.doc);
  const pageElements = useDocStore(selectElements);
  const tool = useDocStore((s) => s.tool);
  const lang = useUiStore((s) => s.lang);
  const tokens = useActiveTokens();
  const scale = useViewStore((s) => s.scale);
  const vx = useViewStore((s) => s.x);
  const vy = useViewStore((s) => s.y);
  const width = useViewStore((s) => s.width);
  const height = useViewStore((s) => s.height);
  const spaceDown = useViewStore((s) => s.spaceDown);
  const panning = useViewStore((s) => s.panning);
  const editing = useViewStore((s) => s.editing);

  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const contentRef = useRef<Konva.Layer>(null);
  const measured = useRef(false);
  const dragRef = useRef<DragState | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  useEditorShortcuts();

  const getNode = useCallback((id: string) => contentRef.current?.getChildren().find((n) => n.id() === id), []);

  // ---- tamaño del área y vista inicial ----
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const apply = () => {
      const w = Math.floor(wrap.clientWidth);
      const h = Math.floor(wrap.clientHeight);
      if (w < 10 || h < 10) return;
      useViewStore.getState().setContainer(w, h);
      if (!measured.current) {
        measured.current = true;
        useViewStore.getState().fit();
      }
    };
    const ro = new ResizeObserver(apply);
    ro.observe(wrap);
    apply();
    return () => ro.disconnect();
  }, []);

  // Al abrir un documento o cambiar el tamaño del lienzo: ajustar a pantalla.
  const fitKey = `${doc.createdAt}|${doc.canvas.width}|${doc.canvas.height}`;
  useEffect(() => {
    if (measured.current) useViewStore.getState().fit();
  }, [fitKey]);

  // ---- exportador y registro del Stage ----
  useEffect(() => {
    stageHolder.stage = stageRef.current;
    stageHolder.container = wrapRef.current;
    registerCanvasExporter(exportPaperImage);
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__mmd = { doc: useDocStore, view: useViewStore, ui: useUiStore, ws: useWorkspace, stageHolder, exportPaperImage };
    return () => {
      registerCanvasExporter(null);
      stageHolder.stage = null;
      stageHolder.container = null;
    };
  }, []);

  // ---- rueda: Ctrl = zoom al puntero; sin Ctrl = desplazar (Shift = horizontal) ----
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = useViewStore.getState();
      if (e.ctrlKey || e.metaKey) {
        const r = wrap.getBoundingClientRect();
        v.zoomTo(v.scale * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      } else if (e.shiftKey) {
        v.panBy(-(e.deltaX || e.deltaY), 0);
      } else {
        v.panBy(-e.deltaX, -e.deltaY);
      }
    };
    wrap.addEventListener('wheel', onWheel, { passive: false });
    return () => wrap.removeEventListener('wheel', onWheel);
  }, []);

  // ---- arrastrar archivos desde Windows: nunca navegar a ellos ----
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  const toDoc = (clientX: number, clientY: number): Pt => {
    const r = wrapRef.current!.getBoundingClientRect();
    return screenToDoc(useViewStore.getState(), { x: clientX - r.left, y: clientY - r.top });
  };

  // ---- manejadores de elementos (estables) ----
  const handlers = useMemo<NodeHandlers>(
    () => ({
      onDown(id, e) {
        if (e.evt.button !== 0 || useViewStore.getState().spaceDown) return;
        e.cancelBubble = true;
        const s = useDocStore.getState();
        const ids = expandToGroups(selectElements(s), [id]);
        if (e.evt.shiftKey) {
          const allIn = ids.every((i) => s.selectedIds.includes(i));
          s.select(allIn ? s.selectedIds.filter((i) => !ids.includes(i)) : [...new Set([...s.selectedIds, ...ids])]);
        } else if (!s.selectedIds.includes(id)) {
          s.select(ids);
        }
      },
      onClick(id, e) {
        if (e.evt.button !== 0) return;
        // Ctrl+clic en un elemento con "ir a la página": navega a esa página (como haría el dashboard terminado).
        if (e.evt.ctrlKey || e.evt.metaKey) {
          const s = useDocStore.getState();
          const target = selectElements(s).find((x) => x.id === id)?.linkPageId;
          if (target && s.doc.pages.some((p) => p.id === target)) s.setActivePage(target);
          return;
        }
        if (e.evt.shiftKey) return;
        const s = useDocStore.getState();
        if (s.selectedIds.length > 1 && s.selectedIds.includes(id)) s.select(expandToGroups(selectElements(s), [id]));
      },
      onDblClick(id) {
        const s = useDocStore.getState();
        const el = selectElements(s).find((x) => x.id === id);
        if (!el) return;
        // Dentro de un grupo, el primer doble clic "entra" al elemento; el siguiente edita su texto.
        if (el.groupId && !(s.selectedIds.length === 1 && s.selectedIds[0] === id)) {
          s.select([id]);
          return;
        }
        startEditing(id);
      },
      onDragStart(id) {
        const s = useDocStore.getState();
        const base = s.selectedIds.includes(id) ? s.selectedIds : expandToGroups(selectElements(s), [id]);
        const els = selectElements(s).filter((e) => base.includes(e.id) && !e.locked && !e.hidden);
        const ids = els.map((e) => e.id);
        dragRef.current = {
          ids,
          start: new Map(els.map((e) => [e.id, { x: e.x, y: e.y }])),
          startBox: unionBox(els.map(rotatedBounds)) ?? { x: 0, y: 0, width: 0, height: 0 },
          targets: currentSnapTargets(ids),
          delta: { x: 0, y: 0 },
        };
      },
      onDragMove(id, e) {
        const d = dragRef.current;
        const s0 = d?.start.get(id);
        if (!d || !s0) return;
        let dx = e.target.x() - s0.x;
        let dy = e.target.y() - s0.y;
        if (e.evt.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        let guides: Guide[] = [];
        if (snapEnabled(e.evt.altKey)) {
          const r = computeSnap({ ...d.startBox, x: d.startBox.x + dx, y: d.startBox.y + dy }, d.targets, snapThreshold());
          dx += r.dx;
          dy += r.dy;
          guides = r.guides;
        }
        d.delta = { x: dx, y: dy };
        for (const i of d.ids) {
          const st = d.start.get(i);
          const node = i === id ? e.target : getNode(i);
          if (st && node) node.position({ x: st.x + dx, y: st.y + dy });
        }
        useViewStore.getState().setGuides(guides);
      },
      onDragEnd() {
        const d = dragRef.current;
        dragRef.current = null;
        useViewStore.getState().setHover(null); // durante el arrastre Konva no avisa cuando el puntero sale
        useViewStore.getState().setGuides([]);
        if (!d || (d.delta.x === 0 && d.delta.y === 0)) return;
        useDocStore.getState().updateElements(
          d.ids.map((i) => {
            const st = d.start.get(i) as Pt;
            return { id: i, patch: { x: roundTo(st.x + d.delta.x, 2), y: roundTo(st.y + d.delta.y, 2) } };
          }),
        );
      },
      onEnter: (id) => useViewStore.getState().setHover(id),
      onLeave: () => useViewStore.getState().setHover(null),
    }),
    [getNode],
  );

  // ---- gestos sobre el papel / fondo ----
  const startPan = (evt: MouseEvent) => {
    let last = { x: evt.clientX, y: evt.clientY };
    useViewStore.getState().setPanning(true);
    runGesture(
      (ev) => {
        useViewStore.getState().panBy(ev.clientX - last.x, ev.clientY - last.y);
        last = { x: ev.clientX, y: ev.clientY };
      },
      () => useViewStore.getState().setPanning(false),
    );
  };

  const startMarquee = (evt: MouseEvent) => {
    const s = useDocStore.getState();
    const base = evt.shiftKey ? s.selectedIds : [];
    if (!evt.shiftKey) s.select([]);
    const a = toDoc(evt.clientX, evt.clientY);
    runGesture(
      (ev) => {
        const box = boxFromDrag(a, toDoc(ev.clientX, ev.clientY));
        setMarquee(box);
        const st = useDocStore.getState();
        const hits = expandToGroups(selectElements(st), marqueeHits(selectElements(st), box));
        const next = [...new Set([...base, ...hits])];
        if (next.join() !== st.selectedIds.join()) st.select(next);
      },
      () => setMarquee(null),
    );
  };

  const startDraw = (evt: MouseEvent, kind: 'rect' | 'ellipse' | 'line' | 'arrow') => {
    const startScreen = { x: evt.clientX, y: evt.clientY };
    const rawA = toDoc(evt.clientX, evt.clientY);
    const a = snapPoint(rawA, evt.altKey).point;
    let moved = false;
    let last: ShapeDraft | null = null;
    runGesture(
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - startScreen.x, ev.clientY - startScreen.y) > 3) moved = true;
        if (!moved) return;
        const raw = toDoc(ev.clientX, ev.clientY);
        const sp = ev.shiftKey ? { point: raw, guides: [] as Guide[] } : snapPoint(raw, ev.altKey);
        const b = kind === 'line' || kind === 'arrow' ? constrainLineEnd(a, sp.point, ev.shiftKey) : sp.point;
        last = { tool: kind, a, b, box: boxFromDrag(a, b, ev.shiftKey) };
        setDraft(last);
        useViewStore.getState().setGuides(sp.guides);
      },
      () => {
        setDraft(null);
        useViewStore.getState().setGuides([]);
        const st = useDocStore.getState();
        const common = { rotation: 0, label: '', note: '', style: {} };
        if (kind === 'rect' || kind === 'ellipse') {
          let box: Box;
          if (moved && last) {
            box = { ...last.box, width: Math.max(MIN_SIZE, last.box.width), height: Math.max(MIN_SIZE, last.box.height) };
          } else {
            const d = DEFAULT_SHAPE_SIZE[kind];
            box = snapBox({ x: rawA.x - d.width / 2, y: rawA.y - d.height / 2, width: d.width, height: d.height }, [], evt.altKey).box;
          }
          st.addElement({ kind, ...common, x: roundTo(box.x, 2), y: roundTo(box.y, 2), width: roundTo(box.width, 2), height: roundTo(box.height, 2) });
        } else {
          const half = DEFAULT_SHAPE_SIZE[kind].width / 2;
          const geo = moved && last ? lineGeometry(last.a, last.b) : lineGeometry({ x: rawA.x - half, y: rawA.y }, { x: rawA.x + half, y: rawA.y });
          st.addElement({ kind, ...common, ...geo });
        }
        st.setTool('select');
      },
    );
  };

  /** Lápiz: captura el trazo con el mouse, lo muestra en vivo y al soltar crea UN elemento (un paso de historial).
   *  La herramienta sigue activa para dibujar otro trazo. */
  const startPencil = (evt: MouseEvent) => {
    const pts: Pt[] = [toDoc(evt.clientX, evt.clientY)];
    const flat = () => pts.flatMap((p) => [p.x, p.y]);
    const preview = (shift: boolean) => {
      const a = pts[0];
      const b = pts[pts.length - 1];
      setDraft(shift ? { tool: 'pencil', pts: [a.x, a.y, straightEnd(a, b).x, straightEnd(a, b).y], straight: true } : { tool: 'pencil', pts: flat(), straight: false });
    };
    const push = (ev: MouseEvent) => {
      const p = toDoc(ev.clientX, ev.clientY);
      const last = pts[pts.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) >= 0.75 / useViewStore.getState().scale) pts.push(p);
    };
    runGesture(
      (ev) => {
        push(ev);
        preview(ev.shiftKey);
      },
      (ev) => {
        setDraft(null);
        push(ev);
        const scale = useViewStore.getState().scale;
        const el = strokeToElement(pts, {
          tolerance: RDP_SCREEN_PX / scale,
          minLength: MIN_STROKE_SCREEN_PX / scale,
          shift: ev.shiftKey,
          autoRound: usePencilPrefs.getState().autoRound,
        });
        if (el) useDocStore.getState().addElement(el);
      },
    );
  };

  const startText = (evt: MouseEvent) => {
    const startScreen = { x: evt.clientX, y: evt.clientY };
    const a = toDoc(evt.clientX, evt.clientY);
    runGesture(
      () => undefined,
      (ev) => {
        const dragged = Math.hypot(ev.clientX - startScreen.x, ev.clientY - startScreen.y) > 12;
        const box = dragged ? boxFromDrag(a, toDoc(ev.clientX, ev.clientY)) : null;
        const p = snapPoint(box ? { x: box.x, y: box.y } : a, evt.altKey).point;
        useViewStore.getState().setEditing({
          kind: 'new-text',
          x: roundTo(p.x, 2),
          y: roundTo(p.y, 2),
          width: box && box.width >= 24 ? roundTo(box.width, 2) : undefined,
        });
      },
    );
  };

  const onStageMouseDown = (e: StageEv) => {
    const evt = e.evt;
    const st = useDocStore.getState();
    const v = useViewStore.getState();
    if (evt.button === 1 || (evt.button === 0 && (st.tool === 'hand' || v.spaceDown))) {
      evt.preventDefault();
      startPan(evt);
      return;
    }
    if (evt.button !== 0) return;
    if (e.target !== e.target.getStage()) return; // un elemento se encarga
    if (st.tool === 'select') startMarquee(evt);
    else if (st.tool === 'rect' || st.tool === 'ellipse' || st.tool === 'line' || st.tool === 'arrow') startDraw(evt, st.tool);
    else if (st.tool === 'text') startText(evt);
    else if (st.tool === 'pencil') startPencil(evt);
  };

  // ---- soltar moldes de la biblioteca y archivos de imagen ----
  const onDragOver = (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer.types);
    if (types.includes(COMPONENT_MIME) || types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const p = toDoc(e.clientX, e.clientY);
    const type = e.dataTransfer.getData(COMPONENT_MIME) as ComponentType;
    if (type && COMPONENT_TYPES.includes(type)) {
      insertComponent(type, { center: p, snap: true });
      return;
    }
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;
    const img = files.find(isSupportedImage);
    if (img) void importImageFile(img, { center: p, snap: true });
    else toast('editor.err.imageType');
  };

  const cursor = panning ? 'grabbing' : tool === 'hand' || spaceDown ? 'grab' : tool === 'text' ? 'text' : tool === 'select' ? 'default' : 'crosshair';
  const cols = columnRects(doc.canvas, doc.grid);

  return (
    <>
      <div ref={wrapRef} className="canvas-wrap" style={{ cursor }} onDragOver={onDragOver} onDrop={onDrop} onContextMenu={(e) => e.preventDefault()}>
        <Stage ref={stageRef} width={width} height={height} x={vx} y={vy} scaleX={scale} scaleY={scale} onMouseDown={onStageMouseDown}>
          <Layer name="mmd-paper" listening={false}>
            <Rect
              name="mmd-paper-bg"
              width={doc.canvas.width}
              height={doc.canvas.height}
              fill={tokens.palette.background}
              shadowColor="rgba(0,0,0,0.28)"
              shadowBlur={24}
              shadowOffsetY={6}
              shadowForStrokeEnabled={false}
            />
          </Layer>
          <Layer name="mmd-grid" listening={false} visible={doc.grid.show}>
            {cols.map((c, i) => (
              <Rect key={i} x={c.x} y={0} width={c.width} height={doc.canvas.height} fill="rgba(236,72,153,0.035)" stroke="rgba(236,72,153,0.18)" strokeWidth={1} strokeScaleEnabled={false} />
            ))}
          </Layer>
          <Layer name="mmd-content" ref={contentRef}>
            {pageElements.map((el) =>
              el.hidden ? null : (
                <ElementNode
                  key={el.id}
                  el={el}
                  tokens={tokens}
                  lang={lang}
                  interactive={tool === 'select' && !spaceDown}
                  hideLabel={editing?.kind === 'element' && editing.id === el.id}
                  handlers={handlers}
                />
              ),
            )}
          </Layer>
          <UiLayer getNode={getNode} marquee={marquee} draft={draft} />
        </Stage>
      </div>
      <TextEditor />
      <ZoomControls />
      {tool === 'pencil' && <PencilOptions />}
    </>
  );
}
