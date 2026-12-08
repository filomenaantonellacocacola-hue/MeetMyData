import { describe, it, expect, beforeEach } from 'vitest';
import { useDocStore, createEmptyDocument, selectElements } from '../src/store/doc';

describe('store del documento', () => {
  beforeEach(() => useDocStore.getState().loadDocument(createEmptyDocument('es')));

  it('agrega, actualiza, deshace y rehace', () => {
    const s = useDocStore.getState();
    const id = s.addElement({ kind: 'rect', x: 0, y: 0, width: 10, height: 10, rotation: 0, label: 'A', note: '', style: {} });
    useDocStore.getState().updateElement(id, { x: 50 });
    expect(selectElements(useDocStore.getState())[0].x).toBe(50);
    useDocStore.getState().undo();
    expect(selectElements(useDocStore.getState())[0].x).toBe(0);
    useDocStore.getState().redo();
    expect(selectElements(useDocStore.getState())[0].x).toBe(50);
  });
});
