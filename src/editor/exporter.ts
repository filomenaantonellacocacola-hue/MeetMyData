// Exportador de imagen del lienzo: devuelve SOLO el papel del dashboard a escala 1:1,
// sin controles (capa 'mmd-ui') y sin cuadrícula salvo que se pida. DUEÑA: Astra.
//
// No toca la vista actual: clona las capas a un Stage fuera de pantalla con zoom 1 y sin desplazamiento,
// así que no hay parpadeo ni nada que restaurar.
import Konva from 'konva';
import { useDocStore, allElements } from '../store/doc';
import type { CanvasImageOptions } from '../lib/canvasExport';
import { loadImage } from './images';
import { stageHolder } from './view';

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export async function exportPaperImage({ pixelRatio, includeGrid = false }: CanvasImageOptions): Promise<string> {
  const stage = stageHolder.stage;
  if (!stage) throw new Error('El lienzo aún no está listo');
  const { doc } = useDocStore.getState();

  // Las imágenes tienen que estar cargadas y pintadas en sus nodos antes de clonar.
  await Promise.all(allElements(doc).filter((e) => e.kind === 'image' && !e.hidden).map((e) => loadImage((e as { src: string }).src).catch(() => null)));
  await nextFrame();

  const { width, height } = doc.canvas;
  const host = document.createElement('div');
  const off = new Konva.Stage({ container: host, width, height, listening: false });
  try {
    const wanted = includeGrid ? ['mmd-paper', 'mmd-grid', 'mmd-content'] : ['mmd-paper', 'mmd-content'];
    for (const name of wanted) {
      const src = stage.findOne<Konva.Layer>('.' + name);
      if (!src) continue;
      const copy = src.clone({ x: 0, y: 0, scaleX: 1, scaleY: 1, visible: true });
      if (name === 'mmd-paper') copy.find('.mmd-paper-bg').forEach((n) => (n as Konva.Shape).shadowEnabled(false));
      off.add(copy);
    }
    off.draw();
    return off.toDataURL({ x: 0, y: 0, width, height, pixelRatio: Math.max(0.1, pixelRatio), mimeType: 'image/png' });
  } finally {
    off.destroy();
  }
}
