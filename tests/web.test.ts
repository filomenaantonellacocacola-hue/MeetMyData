import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildZip } from '../src/lib/bridge';
import { shortcutFor } from '../src/ui/shortcuts';

describe('versión web: zip del plano', () => {
  it('incluye el .md, la imagen y los assets con sus carpetas', () => {
    const zip = buildZip({
      defaultName: 'ventas.md',
      filters: [],
      main: { text: '# Plano ñ' },
      extras: [
        { relPath: 'ventas.png', base64: btoa('PNG') },
        { relPath: 'ventas_assets\\logo.jpg', base64: btoa('JPG') },
      ],
    });
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(['ventas.md', 'ventas.png', 'ventas_assets/logo.jpg']);
    expect(strFromU8(files['ventas.md'])).toBe('# Plano ñ');
    expect(strFromU8(files['ventas_assets/logo.jpg'])).toBe('JPG');
  });

  it('no permite rutas que salgan de la raíz', () => {
    const files = unzipSync(buildZip({ defaultName: 'a.md', filters: [], main: { text: 'x' }, extras: [{ relPath: '../../evil.txt', text: 'y' }] }));
    expect(Object.keys(files).sort()).toEqual(['a.md', 'evil.txt']);
  });
});

describe('versión web: atajo Nuevo', () => {
  const ev = (key: string, m: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }>) =>
    ({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m });
  it('Alt+N = nuevo (Ctrl+N está reservado en el navegador)', () => expect(shortcutFor(ev('n', { altKey: true }))).toBe('new'));
  it('Ctrl+N sigue funcionando en la app de escritorio', () => expect(shortcutFor(ev('n', { ctrlKey: true }))).toBe('new'));
  it('Ctrl+Alt+N no hace nada', () => expect(shortcutFor(ev('n', { ctrlKey: true, altKey: true }))).toBe(null));
});
