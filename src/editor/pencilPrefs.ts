// Preferencias del lápiz (se recuerdan entre sesiones en localStorage). DUEÑA: Astra (T4).
import { create } from 'zustand';

const KEY = 'mmd.pencil.autoRound';

function load(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

interface PencilPrefs {
  /** "Redondear figuras automáticamente" (encendido por defecto). */
  autoRound: boolean;
  setAutoRound(v: boolean): void;
}

export const usePencilPrefs = create<PencilPrefs>((set) => ({
  autoRound: load(),
  setAutoRound: (v) => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, v ? '1' : '0');
    } catch {
      /* sin almacenamiento: solo vale en esta sesión */
    }
    set({ autoRound: v });
  },
}));
