// Edición de texto en el mismo lugar: un <textarea> superpuesto al elemento.
// Ctrl+Enter o clic fuera confirma; Esc cancela. DUEÑA: Astra.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useDocStore, selectElements } from '../store/doc';
import type { DashElement, TextElement } from '../types/document';
import { useActiveTokens } from '../lib/useActiveTokens';
import { paintForElement } from './shapes/paintElement';
import { useT } from '../i18n';
import { buildTextElement, fitTextHeight } from './actions';
import { labelRect } from './geometry';
import { useViewStore } from './view';

export function TextEditor() {
  const editing = useViewStore((s) => s.editing);
  if (!editing) return null;
  return <TextEditorInner key={editing.kind === 'element' ? editing.id : `new-${editing.x}-${editing.y}`} />;
}

function TextEditorInner() {
  const t = useT();
  const editing = useViewStore((s) => s.editing)!;
  const view = useViewStore();
  const tokens = useActiveTokens();
  const elements = useDocStore(selectElements);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const doneRef = useRef(false);

  const el: DashElement | undefined = editing.kind === 'element' ? elements.find((e) => e.id === editing.id) : undefined;
  const fresh = editing.kind === 'new-text';

  // Elemento "virtual" para un texto nuevo (todavía no existe en el documento).
  const virtual = fresh
    ? ({ id: '_new', kind: 'text', x: editing.x, y: editing.y, width: editing.width ?? 200, height: 24, rotation: 0, label: '', note: '', style: {}, align: 'left' } as TextElement)
    : el;

  const resize = () => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 'px';
  };

  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.focus();
    ta.select();
    resize();
  }, []);

  // Si el elemento desaparece (p. ej. deshacer), se cierra el editor.
  useEffect(() => {
    if (!fresh && !el) useViewStore.getState().setEditing(null);
  }, [fresh, el]);

  if (!virtual) return null;
  const p = paintForElement(virtual, tokens);
  const lr = labelRect(virtual);
  const isText = virtual.kind === 'text';

  const close = () => useViewStore.getState().setEditing(null);
  const commit = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    const value = taRef.current?.value ?? '';
    const store = useDocStore.getState();
    if (fresh) {
      if (value.trim() !== '') {
        const w = editing.kind === 'new-text' ? editing.width : undefined;
        store.addElement(buildTextElement(value, editing.x, editing.y, w));
        store.setTool('select');
      }
    } else if (el && value !== el.label) {
      const patch: Partial<DashElement> = { label: value };
      if (el.kind === 'text') patch.height = fitTextHeight(el, value);
      store.updateElement(el.id, patch);
    }
    close();
  };
  const cancel = () => {
    doneRef.current = true;
    close();
  };

  const font = `${p.fontWeight} ${p.fontSize}px ${p.fontFamily}`;
  return (
    <div className="mmd-text-overlay" aria-hidden={false}>
      <div
        className="mmd-text-box"
        style={{
          transform: `translate(${view.x + virtual.x * view.scale}px, ${view.y + virtual.y * view.scale}px) rotate(${virtual.rotation}deg) scale(${view.scale})`,
          left: 0,
          top: 0,
        }}
      >
        <div
          className="mmd-text-frame"
          style={{
            left: lr.x,
            top: lr.y,
            width: lr.width,
            minHeight: lr.height,
            height: fresh ? undefined : lr.height,
            alignItems: lr.valign === 'top' ? 'flex-start' : lr.valign === 'bottom' ? 'flex-end' : 'center',
          }}
        >
          <textarea
            ref={taRef}
            className="mmd-text-input"
            defaultValue={fresh ? '' : (el?.label ?? '')}
            placeholder={fresh ? t('editor.text.placeholder') : undefined}
            spellCheck={false}
            rows={1}
            style={{
              font,
              lineHeight: 1.2,
              color: p.textColor,
              textAlign: lr.align,
              padding: isText ? 0 : 6,
              background: virtual.kind === 'component' ? tokens.palette.surface : 'transparent',
            }}
            onInput={resize}
            onBlur={commit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                commit();
              }
            }}
            onMouseDown={(e) => e.stopPropagation()}
          />
        </div>
      </div>
      <div className="mmd-text-hint" style={{ left: 12, bottom: 12 }}>
        {t('editor.text.hint')}
      </div>
    </div>
  );
}
