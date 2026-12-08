// Carga y caché de imágenes (data URL -> HTMLImageElement) para el lienzo. DUEÑA: Astra.
import { useEffect, useState } from 'react';

const cache = new Map<string, HTMLImageElement>();
const pending = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(src: string): Promise<HTMLImageElement> {
  const hit = cache.get(src);
  if (hit) return Promise.resolve(hit);
  const wait = pending.get(src);
  if (wait) return wait;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      cache.set(src, img);
      pending.delete(src);
      resolve(img);
    };
    img.onerror = () => {
      pending.delete(src);
      reject(new Error('No se pudo leer la imagen'));
    };
    img.src = src;
  });
  pending.set(src, p);
  return p;
}

export function useImage(src: string): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(() => cache.get(src) ?? null);
  useEffect(() => {
    let alive = true;
    const hit = cache.get(src);
    if (hit) {
      setImg(hit);
      return;
    }
    setImg(null);
    loadImage(src)
      .then((i) => alive && setImg(i))
      .catch(() => alive && setImg(null));
    return () => {
      alive = false;
    };
  }, [src]);
  return img;
}
