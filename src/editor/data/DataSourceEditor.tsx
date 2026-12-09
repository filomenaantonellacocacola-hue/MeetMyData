// Editor de una fuente de datos (T12): ventana con nombre, tipo, conexión en texto, qué es cada fila, actualización,
// nota y la tabla de columnas (nombre exacto, visible, tipo, formato, unidad, ejemplo, descripción), con "Pegar
// encabezados". Trabaja sobre un borrador y guarda TODO en un solo paso de historial. DUEÑA: Astra.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useDocStore } from '../../store/doc';
import { useUiStore } from '../../store/ui';
import { useT } from '../../i18n';
import { askConfirm } from '../../ui/dialogs';
import { DATA_FIELD_TYPES, DATA_SOURCE_KINDS, type DataField, type DataFieldType, type DataSource, type DataSourceKind } from '../../types/document';
import { FORMAT_SUGGESTIONS, emptySource, looksLikeSecret, newSourceId, parseHeaderLine } from '../dataModel';

interface Col extends DataField {
  /** Clave estable para React. */
  k: string;
  /** Nombre exacto con el que existía al abrir (null = columna nueva): sirve para propagar el cambio de nombre. */
  orig: string | null;
}

let keySeq = 0;
const nextKey = () => 'c' + ++keySeq;
const toCols = (fields: DataField[]): Col[] => fields.map((f) => ({ ...f, k: nextKey(), orig: f.name }));

/** Quita de la columna los textos opcionales vacíos (el .mmd queda limpio). */
function cleanField(c: Col): DataField {
  const out: DataField = { name: c.name.trim(), type: c.type };
  if (c.label?.trim()) out.label = c.label.trim();
  if (c.format?.trim()) out.format = c.format.trim();
  if (c.unit?.trim()) out.unit = c.unit.trim();
  if (c.description?.trim()) out.description = c.description.trim();
  if (c.example?.trim()) out.example = c.example.trim();
  return out;
}

export function SourceEditorHost() {
  const target = useUiStore((s) => s.sourceEditor);
  if (!target) return null;
  return createPortal(<DataSourceEditor key={target} target={target} />, document.body);
}

function DataSourceEditor({ target }: { target: string }) {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const close = useUiStore((s) => s.closeSourceEditor);
  const existing = useDocStore((s) => s.doc.dataSources.find((d) => d.id === target));
  const isNew = target === 'new' || !existing;
  const base = useMemo<DataSource>(() => existing ?? emptySource('', ''), [existing]); // eslint-disable-line react-hooks/exhaustive-deps

  const [name, setName] = useState(base.name);
  const [kind, setKind] = useState<DataSourceKind>(base.kind);
  const [connection, setConnection] = useState(base.connection);
  const [location, setLocation] = useState(base.location ?? '');
  const [grain, setGrain] = useState(base.grain ?? '');
  const [refresh, setRefresh] = useState(base.refresh ?? '');
  const [rows, setRows] = useState(base.rows !== undefined ? String(base.rows) : '');
  const [note, setNote] = useState(base.note);
  const [cols, setCols] = useState<Col[]>(() => toCols(base.fields));
  const [paste, setPaste] = useState('');
  const [pasteMsg, setPasteMsg] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);

  const names = cols.map((c) => c.name.trim());
  const dupes = [...new Set(names.filter((n, i) => n && names.indexOf(n) !== i))];
  const hasEmpty = names.some((n) => !n);
  const secret = looksLikeSecret(connection) || looksLikeSecret(location);

  const build = (id: string): DataSource => {
    const src: DataSource = { id, name: name.trim() || t('editor.ds.new'), kind, connection: connection.trim(), fields: cols.map(cleanField), note };
    if (grain.trim()) src.grain = grain.trim();
    if (refresh.trim()) src.refresh = refresh.trim();
    if (location.trim()) src.location = location.trim();
    const n = Number(rows);
    if (rows.trim() && Number.isFinite(n) && n >= 0) src.rows = Math.round(n);
    return src;
  };
  const draftKey = JSON.stringify([name, kind, connection, location, grain, refresh, rows, note, cols.map(({ k: _k, orig: _o, ...f }) => f)]);
  const initialKey = useRef(draftKey);
  const changed = () => draftKey !== initialKey.current;

  const cancel = async () => {
    if (changed()) {
      const keep = await askConfirm({
        title: t('editor.dse.discard.title'),
        message: t('editor.dse.discard.body'),
        confirmLabel: t('editor.dse.discard.confirm'),
        cancelLabel: t('editor.dse.discard.keep'),
        danger: true,
      });
      if (!keep) return;
    }
    close();
  };

  const save = () => {
    if (hasEmpty || dupes.length) return;
    const st = useDocStore.getState();
    const id = isNew ? newSourceId(name.trim() || 'fuente', st.doc.dataSources.map((d) => d.id)) : base.id;
    const renames: Record<string, string> = {};
    for (const c of cols) if (c.orig && c.orig !== c.name.trim()) renames[c.orig] = c.name.trim();
    st.saveDataSource(build(id), renames);
    close();
  };

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, []);

  const patchCol = (k: string, patch: Partial<Col>) => setCols((cs) => cs.map((c) => (c.k === k ? { ...c, ...patch } : c)));
  const move = (i: number, d: -1 | 1) =>
    setCols((cs) => {
      const j = i + d;
      if (j < 0 || j >= cs.length) return cs;
      const next = [...cs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const addCol = () => setCols((cs) => [...cs, { k: nextKey(), orig: null, name: '', type: 'text' }]);

  const doPaste = () => {
    const found = parseHeaderLine(paste);
    if (!found.length) {
      setPasteMsg(t('editor.dse.paste.none'));
      return;
    }
    const have = new Set(cols.map((c) => c.name.trim()));
    const fresh = found.filter((n) => !have.has(n));
    setCols((cs) => [...cs, ...fresh.map((n): Col => ({ k: nextKey(), orig: null, name: n, type: 'text' }))]);
    setPaste('');
    setPasteMsg(t('editor.dse.paste.done', { n: fresh.length }) + (found.length > fresh.length ? ` · ${t('editor.dse.paste.skipped', { n: found.length - fresh.length })}` : ''));
  };

  const kindLabel = (k: DataSourceKind) => t(`editor.dse.kind.${k}`);
  void lang;

  return (
    <div
      className="dse-backdrop"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          void cancel();
        }
      }}
    >
      <div className="dse" role="dialog" aria-modal="true" aria-label={isNew ? t('editor.dse.titleNew') : t('editor.dse.titleEdit')} ref={dialogRef}>
        <header className="dse-head">
          <h2>{isNew ? t('editor.dse.titleNew') : t('editor.dse.titleEdit')}</h2>
          <button className="f-icon-btn" title={t('editor.ds.cancel')} aria-label={t('editor.ds.cancel')} onClick={() => void cancel()}>
            <X size={16} />
          </button>
        </header>

        <div className="dse-body">
          <div className="dse-grid">
            <label className="dse-field">
              <span className="f-label">{t('editor.dse.name')}</span>
              <input className="f-input" aria-label={t('editor.dse.name')} value={name} placeholder={t('editor.dse.name.placeholder')} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="dse-field">
              <span className="f-label">{t('editor.dse.kind')}</span>
              <select className="f-input" aria-label={t('editor.dse.kind')} value={kind} onChange={(e) => setKind(e.target.value as DataSourceKind)}>
                {DATA_SOURCE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {kindLabel(k)}
                  </option>
                ))}
              </select>
            </label>
            <label className="dse-field wide">
              <span className="f-label">{t('editor.dse.connection')}</span>
              <input className="f-input" aria-label={t('editor.dse.connection')} value={connection} placeholder={t('editor.dse.connection.placeholder')} onChange={(e) => setConnection(e.target.value)} />
              <div className={'dse-warn' + (secret ? ' alert' : '')} role={secret ? 'alert' : undefined}>
                {secret ? t('editor.dse.secretFound') : t('editor.dse.secretWarn')}
              </div>
            </label>
            <label className="dse-field wide">
              <span className="f-label">{t('editor.dse.location')}</span>
              <input className="f-input" aria-label={t('editor.dse.location')} value={location} placeholder={t('editor.dse.location.placeholder')} onChange={(e) => setLocation(e.target.value)} />
            </label>
            <label className="dse-field">
              <span className="f-label">{t('editor.dse.grain')}</span>
              <input className="f-input" aria-label={t('editor.dse.grain')} value={grain} placeholder={t('editor.dse.grain.placeholder')} onChange={(e) => setGrain(e.target.value)} />
            </label>
            <label className="dse-field">
              <span className="f-label">{t('editor.dse.refresh')}</span>
              <input className="f-input" aria-label={t('editor.dse.refresh')} value={refresh} placeholder={t('editor.dse.refresh.placeholder')} onChange={(e) => setRefresh(e.target.value)} />
            </label>
            <label className="dse-field">
              <span className="f-label">{t('editor.dse.rows')}</span>
              <input className="f-input" type="number" min={0} aria-label={t('editor.dse.rows')} value={rows} onChange={(e) => setRows(e.target.value)} />
            </label>
            <label className="dse-field">
              <span className="f-label">{t('editor.dse.note')}</span>
              <input className="f-input" aria-label={t('editor.dse.note')} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>

          <section className="dse-paste">
            <div className="f-label">{t('editor.dse.paste')}</div>
            <div className="f-hint">{t('editor.dse.paste.help')}</div>
            <div className="dse-paste-row">
              <textarea
                className="f-input f-textarea"
                rows={2}
                aria-label={t('editor.dse.paste')}
                value={paste}
                placeholder={t('editor.dse.paste.placeholder')}
                onChange={(e) => {
                  setPaste(e.target.value);
                  setPasteMsg('');
                }}
              />
              <button className="f-btn" disabled={!paste.trim()} onClick={doPaste}>
                {t('editor.dse.paste.go')}
              </button>
            </div>
            {pasteMsg && <div className="f-hint" role="status">{pasteMsg}</div>}
          </section>

          <section>
            <div className="dse-cols-head">
              <h3>{t('editor.dse.fields')}</h3>
              <span className="f-hint">{t('editor.dse.renameNote')}</span>
            </div>
            {cols.length === 0 ? (
              <div className="f-empty">{t('editor.dse.col.none')}</div>
            ) : (
              <div className="dse-table-wrap">
                <table className="dse-table">
                  <thead>
                    <tr>
                      <th />
                      <th>{t('editor.dse.col.name')}</th>
                      <th>{t('editor.dse.col.label')}</th>
                      <th>{t('editor.dse.col.type')}</th>
                      <th>{t('editor.dse.col.format')}</th>
                      <th>{t('editor.dse.col.unit')}</th>
                      <th title={t('editor.dse.col.exampleHelp')}>{t('editor.dse.col.example')}</th>
                      <th>{t('editor.dse.col.desc')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {cols.map((c, i) => {
                      const bad = !c.name.trim() || dupes.includes(c.name.trim());
                      const listId = `dse-fmt-${c.k}`;
                      return (
                        <tr key={c.k} data-col={c.name}>
                          <td className="dse-move">
                            <button className="f-icon-btn small" title={t('editor.dse.col.up')} aria-label={t('editor.dse.col.up')} disabled={i === 0} onClick={() => move(i, -1)}>
                              <ArrowUp size={13} />
                            </button>
                            <button className="f-icon-btn small" title={t('editor.dse.col.down')} aria-label={t('editor.dse.col.down')} disabled={i === cols.length - 1} onClick={() => move(i, 1)}>
                              <ArrowDown size={13} />
                            </button>
                          </td>
                          <td>
                            <input className={'f-input' + (bad ? ' invalid' : '')} aria-label={t('editor.dse.col.name')} aria-invalid={bad} value={c.name} onChange={(e) => patchCol(c.k, { name: e.target.value })} />
                          </td>
                          <td>
                            <input className="f-input" aria-label={t('editor.dse.col.label')} value={c.label ?? ''} onChange={(e) => patchCol(c.k, { label: e.target.value })} />
                          </td>
                          <td>
                            <select className="f-input" aria-label={t('editor.dse.col.type')} value={c.type} onChange={(e) => patchCol(c.k, { type: e.target.value as DataFieldType })}>
                              {DATA_FIELD_TYPES.map((ty) => (
                                <option key={ty} value={ty}>
                                  {t(`editor.ftype.${ty}`)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input className="f-input" list={listId} aria-label={t('editor.dse.col.format')} value={c.format ?? ''} onChange={(e) => patchCol(c.k, { format: e.target.value })} />
                            <datalist id={listId}>
                              {FORMAT_SUGGESTIONS[c.type].map((f) => (
                                <option key={f} value={f} />
                              ))}
                            </datalist>
                          </td>
                          <td>
                            <input className="f-input narrow" aria-label={t('editor.dse.col.unit')} value={c.unit ?? ''} onChange={(e) => patchCol(c.k, { unit: e.target.value })} />
                          </td>
                          <td>
                            <input className="f-input" aria-label={t('editor.dse.col.example')} value={c.example ?? ''} onChange={(e) => patchCol(c.k, { example: e.target.value })} />
                          </td>
                          <td>
                            <input className="f-input" aria-label={t('editor.dse.col.desc')} value={c.description ?? ''} onChange={(e) => patchCol(c.k, { description: e.target.value })} />
                          </td>
                          <td>
                            <button className="f-icon-btn small danger" title={t('editor.dse.col.remove')} aria-label={t('editor.dse.col.remove')} onClick={() => setCols((cs) => cs.filter((x) => x.k !== c.k))}>
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="dse-add">
              <button className="f-btn" onClick={addCol}>
                <Plus size={14} /> {t('editor.dse.col.add')}
              </button>
            </div>
            {dupes.length > 0 && <div className="dse-warn alert" role="alert">{t('editor.dse.err.dup', { names: dupes.join(', ') })}</div>}
            {hasEmpty && <div className="dse-warn alert" role="alert">{t('editor.dse.err.empty')}</div>}
          </section>
        </div>

        <footer className="dse-foot">
          <button className="f-btn" onClick={() => void cancel()}>
            {t('editor.ds.cancel')}
          </button>
          <button className="f-btn primary" disabled={hasEmpty || dupes.length > 0} onClick={save}>
            {t('editor.dse.save')}
          </button>
        </footer>
      </div>
    </div>
  );
}
