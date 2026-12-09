// Estado de la interfaz (no se guarda en el proyecto). DUEÑO: Lead. (T10: paneles ocultables, Astra.)
import { create } from 'zustand';
import type { Lang } from '../types/document';

export type RightTab = 'element' | 'styles' | 'document';

/** Qué paneles laterales están ocultos (true = oculto). Se recuerda entre sesiones. */
export interface PanelPrefs {
  leftHidden: boolean;
  rightHidden: boolean;
}
export const PANELS_KEY = 'mmd.panels';
const browserStorage = (): Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};
export function readPanelPrefs(storage: Pick<Storage, 'getItem'> | null = browserStorage()): PanelPrefs {
  try {
    const raw = storage?.getItem(PANELS_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<PanelPrefs>) : {};
    return { leftHidden: v.leftHidden === true, rightHidden: v.rightHidden === true };
  } catch {
    return { leftHidden: false, rightHidden: false };
  }
}
export function writePanelPrefs(p: PanelPrefs, storage: Pick<Storage, 'setItem'> | null = browserStorage()): void {
  try {
    storage?.setItem(PANELS_KEY, JSON.stringify(p));
  } catch {
    /* sin almacenamiento: no se recuerda, pero la app sigue */
  }
}

interface UiState {
  /** Idioma de la interfaz. */
  lang: Lang;
  /** Estilo que se está previsualizando al pasar el mouse en el muestrario (null = ninguno). */
  previewStyleId: string | null;
  rightTab: RightTab;
  /** Panel izquierdo (biblioteca de moldes) oculto. */
  leftHidden: boolean;
  /** Panel derecho (Elemento / Estilos / Dashboard) oculto. */
  rightHidden: boolean;
  /** Panel "Mis proyectos" abierto (y qué entrada resaltar: ruta o id de proyecto del navegador). */
  projectsOpen: boolean;
  projectsFocus: string | null;
  openProjects(focus?: string | null): void;
  closeProjects(): void;
  /** Mensaje corto tipo "Guardado" que se muestra abajo. */
  toast: string | null;
  setLang(lang: Lang): void;
  setPreviewStyle(id: string | null): void;
  setRightTab(tab: RightTab): void;
  setLeftHidden(hidden: boolean): void;
  setRightHidden(hidden: boolean): void;
  toggleLeft(): void;
  toggleRight(): void;
  showToast(msg: string): void;
  /** (T12) Tooltip del icono de datos sobre el lienzo (coordenadas de pantalla). */
  dataTip: { text: string; x: number; y: number } | null;
  setDataTip(tip: { text: string; x: number; y: number } | null): void;
  /** (T12) Editor de fuente de datos abierto (id de la fuente, o 'new'). */
  sourceEditor: string | null;
  openSourceEditor(id: string | 'new'): void;
  closeSourceEditor(): void;
}

const savedLang = (typeof localStorage !== 'undefined' && localStorage.getItem('mmd.lang')) as Lang | null;
const savedPanels = readPanelPrefs();

export const useUiStore = create<UiState>((set, get) => ({
  lang: savedLang === 'en' ? 'en' : 'es',
  previewStyleId: null,
  rightTab: 'element',
  leftHidden: savedPanels.leftHidden,
  rightHidden: savedPanels.rightHidden,
  projectsOpen: false,
  projectsFocus: null,
  openProjects: (focus = null) => set({ projectsOpen: true, projectsFocus: focus }),
  closeProjects: () => set({ projectsOpen: false, projectsFocus: null }),
  toast: null,
  dataTip: null,
  setDataTip: (dataTip) => set({ dataTip }),
  sourceEditor: null,
  openSourceEditor: (id) => set({ sourceEditor: id }),
  closeSourceEditor: () => set({ sourceEditor: null }),
  setLang: (lang) => {
    localStorage.setItem('mmd.lang', lang);
    set({ lang });
  },
  setPreviewStyle: (id) => set({ previewStyleId: id }),
  setRightTab: (rightTab) => set({ rightTab }),
  setLeftHidden: (leftHidden) => {
    set({ leftHidden });
    writePanelPrefs({ leftHidden, rightHidden: get().rightHidden });
  },
  setRightHidden: (rightHidden) => {
    set({ rightHidden });
    writePanelPrefs({ leftHidden: get().leftHidden, rightHidden });
  },
  toggleLeft: () => get().setLeftHidden(!get().leftHidden),
  toggleRight: () => get().setRightHidden(!get().rightHidden),
  showToast: (msg) => {
    set({ toast: msg });
    setTimeout(() => set((s) => (s.toast === msg ? { toast: null } : {})), 2500);
  },
}));
