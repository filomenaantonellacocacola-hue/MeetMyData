// Estado de la interfaz (no se guarda en el proyecto). DUEÑO: Lead.
import { create } from 'zustand';
import type { Lang } from '../types/document';

export type RightTab = 'element' | 'styles' | 'document';

interface UiState {
  /** Idioma de la interfaz. */
  lang: Lang;
  /** Estilo que se está previsualizando al pasar el mouse en el muestrario (null = ninguno). */
  previewStyleId: string | null;
  rightTab: RightTab;
  /** Mensaje corto tipo "Guardado" que se muestra abajo. */
  toast: string | null;
  setLang(lang: Lang): void;
  setPreviewStyle(id: string | null): void;
  setRightTab(tab: RightTab): void;
  showToast(msg: string): void;
}

const savedLang = (typeof localStorage !== 'undefined' && localStorage.getItem('mmd.lang')) as Lang | null;

export const useUiStore = create<UiState>((set) => ({
  lang: savedLang === 'en' ? 'en' : 'es',
  previewStyleId: null,
  rightTab: 'element',
  toast: null,
  setLang: (lang) => {
    localStorage.setItem('mmd.lang', lang);
    set({ lang });
  },
  setPreviewStyle: (id) => set({ previewStyleId: id }),
  setRightTab: (rightTab) => set({ rightTab }),
  showToast: (msg) => {
    set({ toast: msg });
    setTimeout(() => set((s) => (s.toast === msg ? { toast: null } : {})), 2500);
  },
}));
