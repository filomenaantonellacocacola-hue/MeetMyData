// Acciones del editor que combinan store + vista (insertar, importar imágenes, pegar, imán).
// DUEÑA: Astra.
import Konva from 'konva';
import { useDocStore, selectElements } from '../store/doc';
import { useUiStore } from '../store/ui';
import { translate } from '../i18n';
import { openFile } from '../lib/bridge';
import { defaultComponent } from '../render/defaults';
import { paintFor } from '../render/paint';
import { resolveTokens } from '../styles/catalog';
import type { ComponentType, DashElement, TextElement } from '../types/document';
import {
  SNAP_PX, buildSnapTargets, cascadePosition, computeSnap, fitImageSize, rotatedBounds, roundTo,
  type Box, type Guide, type Pt,
} from './geometry';
import { loadImage } from './images';
import { mergeInStore } from './merge';
import { useViewStore, viewCenterDoc } from './view';

/** Tipo de dato que lleva un molde arrastrado desde la biblioteca. */
export const COMPONENT_MIME = 'application/x-mmd-component';
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
const MIME_BY_EXT: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export const DEFAULT_SHAPE_SIZE = {
  rect: { width: 160, height: 100 },
  ellipse: { width: 120, height: 120 },
  line: { width: 160, height: 0 },
  arrow: { width: 160, height: 0 },
} as const;

const uiLang = () => useUiStore.getState().lang;
const tt = (key: string, vars?: Record<string, string | number>) => translate(uiLang(), key, vars);

export function toast(key: string, vars?: Record<string, string | number>) {
  useUiStore.getState().showToast(tt(key, vars));
}

// ------------------------------------------------------------------ imán

/** ¿Está activo el imán? (doc.grid.snap, y Alt lo apaga mientras se arrastra). */
export const snapEnabled = (altKey = false): boolean => useDocStore.getState().doc.grid.snap && !altKey;

/** Umbral del imán en unidades del documento (6 px de pantalla). */
export const snapThreshold = (): number => SNAP_PX / useViewStore.getState().scale;

export function currentSnapTargets(excludeIds: string[]) {
  const st = useDocStore.getState();
  const { doc } = st;
  const others = selectElements(st).filter((e) => !e.hidden && !excludeIds.includes(e.id)).map(rotatedBounds);
  return buildSnapTargets(doc.canvas, doc.grid, others);
}

/** Pega una caja a las líneas cercanas. Devuelve la caja ya desplazada y las guías a dibujar. */
export function snapBox(box: Box, excludeIds: string[], altKey = false): { box: Box; guides: Guide[] } {
  if (!snapEnabled(altKey)) return { box, guides: [] };
  const r = computeSnap(box, currentSnapTargets(excludeIds), snapThreshold());
  return { box: { ...box, x: box.x + r.dx, y: box.y + r.dy }, guides: r.guides };
}

export function snapPoint(p: Pt, altKey = false): { point: Pt; guides: Guide[] } {
  const r = snapBox({ x: p.x, y: p.y, width: 0, height: 0 }, [], altKey);
  return { point: { x: r.box.x, y: r.box.y }, guides: r.guides };
}

// ------------------------------------------------------------------ fusionar figuras

/** Funde las figuras seleccionadas en una sola silueta (un paso de historial). true si se fusionó. */
export function mergeSelection(ids: string[]): boolean {
  const tokens = resolveTokens(useDocStore.getState().doc.style);
  const result = mergeInStore(ids, (el) => paintFor(el, tokens).cornerRadius);
  if (result === 'blocked') toast('editor.merge.disabled');
  else if (result === 'error') toast('editor.merge.error');
  return result === 'ok';
}

// ------------------------------------------------------------------ texto

export function textPaintFor(el: DashElement) {
  const tokens = resolveTokens(useDocStore.getState().doc.style);
  return paintFor(el, tokens);
}

/** Mide un texto con la tipografía del elemento (para ajustar la caja de los textos libres). */
export function measureText(text: string, font: { fontFamily: string; fontSize: number; fontWeight: number }, width?: number) {
  const n = new Konva.Text({
    text: text || ' ',
    fontFamily: font.fontFamily,
    fontSize: font.fontSize,
    fontStyle: String(font.fontWeight),
    lineHeight: 1.2,
    ...(width ? { width } : {}),
  });
  const out = { width: n.width(), height: n.height() };
  n.destroy();
  return out;
}

/** Datos de un texto libre nuevo, con su caja ajustada al contenido. */
export function buildTextElement(label: string, x: number, y: number, width?: number): Omit<TextElement, 'id'> {
  const base: Omit<TextElement, 'id'> = { kind: 'text', x, y, width: width ?? 100, height: 24, rotation: 0, label, note: '', style: {}, align: 'left' };
  const p = textPaintFor({ ...base, id: '_' } as DashElement);
  const font = { fontFamily: p.fontFamily, fontSize: p.fontSize, fontWeight: p.fontWeight };
  const m = measureText(label, font, width);
  return { ...base, width: width ?? Math.max(40, Math.ceil(m.width) + 8), height: Math.max(Math.ceil(m.height), Math.ceil(p.fontSize * 1.2)) };
}

/** Alto que necesita un texto libre en el ancho que ya tiene. */
export function fitTextHeight(el: TextElement, label: string): number {
  const p = textPaintFor(el);
  const m = measureText(label, { fontFamily: p.fontFamily, fontSize: p.fontSize, fontWeight: p.fontWeight }, el.width);
  return Math.max(Math.ceil(m.height), Math.ceil(p.fontSize * 1.2));
}

export function startEditing(id: string) {
  const el = selectElements(useDocStore.getState()).find((e) => e.id === id);
  if (!el || el.locked || el.kind === 'image') return;
  useViewStore.getState().setEditing({ kind: 'element', id });
}

// ------------------------------------------------------------------ insertar

function clampCenter(c: Pt): Pt {
  const { canvas } = useDocStore.getState().doc;
  return { x: Math.min(canvas.width, Math.max(0, c.x)), y: Math.min(canvas.height, Math.max(0, c.y)) };
}

/** Coloca una caja de tamaño w×h centrada en `center` (o en el centro de la vista, en cascada). */
function placeBox(w: number, h: number, center?: Pt, snap = false): Pt {
  const c = clampCenter(center ?? viewCenterDoc());
  let pos: Pt = { x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2) };
  if (snap) {
    const r = snapBox({ x: pos.x, y: pos.y, width: w, height: h }, []);
    pos = { x: roundTo(r.box.x, 2), y: roundTo(r.box.y, 2) };
  } else if (!center) {
    pos = cascadePosition(selectElements(useDocStore.getState()), pos.x, pos.y);
  }
  return pos;
}

export function insertComponent(type: ComponentType, opts: { center?: Pt; snap?: boolean } = {}): string {
  const lang = useDocStore.getState().doc.lang;
  const d = defaultComponent(type, lang);
  const pos = placeBox(d.width, d.height, opts.center, opts.snap);
  const id = useDocStore.getState().addElement({
    kind: 'component', componentType: type, x: pos.x, y: pos.y, rotation: 0, note: '', style: {},
    width: d.width, height: d.height, label: d.label, props: d.props,
  });
  useDocStore.getState().setTool('select');
  return id;
}

export async function insertImageDataUrl(dataUrl: string, fileName: string, opts: { center?: Pt; snap?: boolean } = {}): Promise<string | null> {
  try {
    const img = await loadImage(dataUrl);
    const size = fitImageSize(img.naturalWidth, img.naturalHeight);
    const pos = placeBox(size.width, size.height, opts.center, opts.snap);
    const id = useDocStore.getState().addElement({
      kind: 'image', x: pos.x, y: pos.y, rotation: 0, label: '', note: '', style: {}, src: dataUrl, fileName, ...size,
    });
    useDocStore.getState().setTool('select');
    return id;
  } catch {
    toast('editor.err.image');
    return null;
  }
}

export function isSupportedImage(file: { name: string; type: string }): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return IMAGE_EXTENSIONS.includes(ext) || Object.values(MIME_BY_EXT).includes(file.type);
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export async function importImageFile(file: File, opts: { center?: Pt; snap?: boolean } = {}): Promise<string | null> {
  if (!isSupportedImage(file)) {
    toast('editor.err.imageType');
    return null;
  }
  try {
    const url = await fileToDataUrl(file);
    const name = file.name && file.name !== 'image.png' ? file.name : `${tt('editor.image.pastedName')}.png`;
    return await insertImageDataUrl(url, name, opts);
  } catch {
    toast('editor.err.image');
    return null;
  }
}

/** Herramienta Imagen: diálogo de archivo -> imagen centrada en la vista. */
export async function pickAndInsertImage(): Promise<void> {
  const r = await openFile({ filters: [{ name: tt('editor.image.filter'), extensions: IMAGE_EXTENSIONS }], as: 'base64' });
  if (r.canceled || !r.base64) return;
  const ext = (r.name ?? '').split('.').pop()?.toLowerCase() ?? 'png';
  const mime = MIME_BY_EXT[ext] ?? 'image/png';
  await insertImageDataUrl(`data:${mime};base64,${r.base64}`, r.name ?? `${tt('editor.image.pastedName')}.png`);
}

/** Pega una imagen del portapapeles del sistema (Clipboard API). true si había una imagen. */
export async function pasteImageFromSystem(): Promise<boolean> {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (!type) continue;
      const blob = await item.getType(type);
      const file = new File([blob], 'image.' + (type.split('/')[1] ?? 'png'), { type });
      await importImageFile(file);
      return true;
    }
  } catch {
    /* sin permiso o portapapeles vacío: se usa el interno */
  }
  return false;
}

/** Ctrl+V: imagen del sistema si la hay; si no, el portapapeles interno. */
export async function pasteAny(): Promise<void> {
  if (await pasteImageFromSystem()) return;
  useDocStore.getState().pasteClipboard();
}

/** Evento 'paste' del navegador (no necesita permisos): imagen del sistema o portapapeles interno. */
export function handlePasteEvent(e: ClipboardEvent): void {
  const cd = e.clipboardData;
  const files = [...Array.from(cd?.files ?? []), ...Array.from(cd?.items ?? []).filter((i) => i.kind === 'file').map((i) => i.getAsFile())];
  const img = files.find((f): f is File => !!f && f.type.startsWith('image/'));
  e.preventDefault();
  if (img) void importImageFile(img);
  else useDocStore.getState().pasteClipboard();
}
