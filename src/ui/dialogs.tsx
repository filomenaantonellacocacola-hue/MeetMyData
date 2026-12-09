// Diálogos propios (no window.confirm): "¿descartar cambios?" y errores claros.
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useT } from '../i18n';

export type DiscardChoice = 'save' | 'discard' | 'cancel';

type DialogState =
  | null
  | { kind: 'discard'; name: string; resolve: (c: DiscardChoice) => void }
  | { kind: 'error'; title: string; message: string; resolve: () => void }
  | { kind: 'confirm'; title: string; message: string; confirmLabel: string; cancelLabel: string; danger: boolean; resolve: (ok: boolean) => void };

interface DialogStore {
  dialog: DialogState;
  open(d: Exclude<DialogState, null>): void;
  close(): void;
}

export const useDialogStore = create<DialogStore>((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));

/** Pregunta qué hacer con los cambios sin guardar. */
export function askDiscard(name: string): Promise<DiscardChoice> {
  return new Promise((resolve) => useDialogStore.getState().open({ kind: 'discard', name, resolve }));
}

/** Muestra un mensaje de error y espera a que la persona lo cierre. */
export function showErrorDialog(title: string, message: string): Promise<void> {
  return new Promise((resolve) => useDialogStore.getState().open({ kind: 'error', title, message, resolve }));
}

/** Pregunta sí/no con textos propios en los botones (Escape o clic fuera = no). */
export function askConfirm(opts: { title: string; message: string; confirmLabel: string; cancelLabel: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => useDialogStore.getState().open({ kind: 'confirm', ...opts, danger: !!opts.danger, resolve }));
}

export function DialogHost() {
  const t = useT();
  const dialog = useDialogStore((s) => s.dialog);
  const close = useDialogStore((s) => s.close);
  const firstBtn = useRef<HTMLButtonElement>(null);

  const finish = (choice: DiscardChoice) => {
    if (!dialog) return;
    close();
    if (dialog.kind === 'discard') dialog.resolve(choice);
    else if (dialog.kind === 'confirm') dialog.resolve(choice === 'save');
    else dialog.resolve();
  };

  useEffect(() => {
    if (!dialog) return;
    firstBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish('cancel');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog]);

  if (!dialog) return null;
  return (
    <div className="mmd-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && finish('cancel')}>
      <div className="mmd-modal" role="alertdialog" aria-modal="true" aria-labelledby="mmd-modal-title">
        {dialog.kind === 'discard' ? (
          <>
            <h2 id="mmd-modal-title">{t('file.discard.title')}</h2>
            <p>{t('file.discard.body', { name: dialog.name })}</p>
            <div className="mmd-modal-actions">
              <button ref={firstBtn} className="mmd-btn primary" onClick={() => finish('save')}>{t('file.discard.save')}</button>
              <button className="mmd-btn danger" onClick={() => finish('discard')}>{t('file.discard.discard')}</button>
              <button className="mmd-btn" onClick={() => finish('cancel')}>{t('file.discard.cancel')}</button>
            </div>
          </>
        ) : dialog.kind === 'confirm' ? (
          <>
            <h2 id="mmd-modal-title">{dialog.title}</h2>
            <p>{dialog.message}</p>
            <div className="mmd-modal-actions">
              <button ref={firstBtn} className={dialog.danger ? 'mmd-btn danger' : 'mmd-btn primary'} onClick={() => finish('save')}>{dialog.confirmLabel}</button>
              <button className="mmd-btn" onClick={() => finish('cancel')}>{dialog.cancelLabel}</button>
            </div>
          </>
        ) : (
          <>
            <h2 id="mmd-modal-title">{dialog.title}</h2>
            <p>{dialog.message}</p>
            <div className="mmd-modal-actions">
              <button ref={firstBtn} className="mmd-btn primary" onClick={() => finish('cancel')}>{t('file.error.close')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
