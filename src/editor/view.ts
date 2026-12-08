// Estado de la vista del lienzo (zoom, desplazamiento, herramientas temporales, guías, edición de texto).
// No se guarda en el proyecto ni entra al historial. DUEÑA: Astra.
import { create } from 'zustand';
import type Konva from 'konva';
import { useDocStore } from '../store/doc';
import { clampZoom, fitView, zoomAt, type Guide, type View } from './geometry';

/** Qué texto se está editando en el lugar. */
export type EditTarget =
  | { kind: 'element'; id: string }
  | { kind: 'new-text'; x: number; y: number; width?: number };

interface ViewState extends View {
  /** Tamaño en pantalla del área del lienzo (px). */
  width: number;
  height: number;
  /** Espacio presionado = mano temporal. */
  spaceDown: boolean;
  shiftDown: boolean;
  /** Mientras se arrastra con la mano. */
  panning: boolean;
  editing: EditTarget | null;
  guides: Guide[];
  hoverId: string | null;
  /** Mientras el usuario no haya movido el zoom ni la vista, al cambiar el tamaño de la ventana se vuelve a ajustar. */
  autoFit: boolean;

  setContainer(w: number, h: number): void;
  setView(v: View): void;
  panBy(dx: number, dy: number): void;
  zoomTo(scale: number, px?: number, py?: number): void;
  zoomStep(dir: 1 | -1): void;
  fit(): void;
  setSpace(v: boolean): void;
  setShift(v: boolean): void;
  setPanning(v: boolean): void;
  setEditing(t: EditTarget | null): void;
  setGuides(g: Guide[]): void;
  setHover(id: string | null): void;
}

const STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

export const useViewStore = create<ViewState>((set, get) => ({
  scale: 1,
  x: 0,
  y: 0,
  width: 800,
  height: 600,
  spaceDown: false,
  shiftDown: false,
  panning: false,
  editing: null,
  guides: [],
  hoverId: null,
  autoFit: true,

  setContainer: (width, height) => {
    set({ width, height });
    if (get().autoFit) get().fit();
  },
  setView: (v) => set({ scale: v.scale, x: v.x, y: v.y }),
  panBy: (dx, dy) => set((s) => ({ x: s.x + dx, y: s.y + dy, autoFit: false })),
  zoomTo: (scale, px, py) => {
    const s = get();
    set({ ...zoomAt(s, scale, px ?? s.width / 2, py ?? s.height / 2), autoFit: false });
  },
  zoomStep: (dir) => {
    const s = get();
    const cur = s.scale;
    const next = dir > 0 ? STEPS.find((z) => z > cur + 0.001) ?? STEPS[STEPS.length - 1] : [...STEPS].reverse().find((z) => z < cur - 0.001) ?? STEPS[0];
    get().zoomTo(clampZoom(next));
  },
  fit: () => {
    const { width, height } = get();
    const c = useDocStore.getState().doc.canvas;
    set({ ...fitView({ width, height }, c), autoFit: true });
  },
  setSpace: (spaceDown) => set({ spaceDown }),
  setShift: (shiftDown) => set({ shiftDown }),
  setPanning: (panning) => set({ panning }),
  setEditing: (editing) => set({ editing }),
  setGuides: (guides) => set({ guides }),
  setHover: (hoverId) => set((s) => (s.hoverId === hoverId ? {} : { hoverId })),
}));

/** Acceso al Stage de Konva para el exportador y las acciones (lo registra CanvasStage). */
export const stageHolder: { stage: Konva.Stage | null; container: HTMLElement | null } = { stage: null, container: null };

/** Centro de lo que se ve, en coordenadas del documento. */
export function viewCenterDoc(): { x: number; y: number } {
  const v = useViewStore.getState();
  return { x: (v.width / 2 - v.x) / v.scale, y: (v.height / 2 - v.y) / v.scale };
}
