// Registro del exportador de imagen del lienzo.
// CONTRATO: Astra registra la función (ella conoce el Stage de Konva);
// Mez la llama desde el menú Exportar. DUEÑO de este archivo: Lead.

export interface CanvasImageOptions {
  /** 1 = tamaño real del lienzo; 2 = doble resolución. */
  pixelRatio: number;
  /** Incluir la cuadrícula en la imagen. Por defecto false. */
  includeGrid?: boolean;
}

/** Devuelve un data URL PNG del lienzo completo (solo el área del dashboard, sin
 *  controles de selección, a escala 1:1 sin importar el zoom actual). */
export type CanvasImageExporter = (opts: CanvasImageOptions) => Promise<string>;

let exporter: CanvasImageExporter | null = null;

export function registerCanvasExporter(fn: CanvasImageExporter | null) {
  exporter = fn;
}

export async function exportCanvasImage(opts: CanvasImageOptions): Promise<string> {
  if (!exporter) throw new Error('El lienzo aún no está listo');
  return exporter(opts);
}
