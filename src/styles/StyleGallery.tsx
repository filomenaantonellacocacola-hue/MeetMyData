// Muestrario de estilos ("tarjetas de pintura"). DUEÑO: Mez.
// Al pasar el mouse: useUiStore.setPreviewStyle(id) (el lienzo se pinta con ese estilo).
// Al hacer clic: useDocStore.setStyle({ baseStyleId: id }).
import { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type DragEvent, type KeyboardEvent } from 'react';
import { AlertTriangle, Blend, Check, Download, FileOutput, Plus, Trash2, Upload, X } from 'lucide-react';
import { hasMix, listDocStyles, listFamilies, listStyles, listUses, MIX_PARTS, mixParts, registryVersion, selectionId, subscribeRegistry, withMixPart } from './catalog';
import { MixPanel, MixStatus } from './StyleMix';
import { fontStack } from './fontStack';
import { ensureStyleFonts } from './fonts';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { translate, useT } from '../i18n';
import { cardPaintFor, shadowCss } from '../render/paint';
import { rngFor } from '../render/seed';
import { exportStyleFile, exportStyleGuide, importStyleFiles, importStyleFromDialog } from '../ui/fileActions';
import { askConfirm } from '../ui/dialogs';
import { describeIssue } from '../export/styleFile';
import { plainSummary } from './importSummary';
import { addEmbeddedToUserStyles, removeUserStyle, useUserStyles } from './userStyles';
import type { StyleFamily, StylePart, StyleTokens, StyleUse } from '../types/style';

type ModeFilter = 'all' | 'light' | 'dark';

/** Mini-dashboard de muestra pintado con los colores, el radio y la fuente del estilo. */
export function StyleMini({ tokens, kpiLabel }: { tokens: StyleTokens; kpiLabel: string }) {
  const p = tokens.palette;
  const ty = tokens.typography;
  const card = cardPaintFor({}, tokens);
  const k = 0.7;
  const gap = Math.round(tokens.layout.gap * 0.45);
  const cardStyle: CSSProperties = {
    background: card.fill,
    border: card.strokeWidth > 0 ? `${Math.max(1, Math.round(card.strokeWidth * (card.strokeWidth >= 2 ? 0.8 : 1)))}px solid ${card.stroke}` : 'none',
    borderRadius: Math.round(card.radius * k),
    boxShadow: shadowCss(tokens).replace(/(\d+)px (\d+)px 0 /, (_m, a, b) => `${Math.round(+a * 0.6)}px ${Math.round(+b * 0.6)}px 0 `),
  };
  const up = ty.uppercaseLabels;
  const rng = rngFor(tokens.id, 'mini');
  const bars = Array.from({ length: 7 }, () => 0.25 + rng() * 0.7);
  const line = Array.from({ length: 8 }, (_, i) => 0.35 + 0.35 * Math.sin(i * 0.8 + rng()) + i * 0.02);
  const barR = Math.min(tokens.charts.barRadius, 3);
  const bw = 100 / bars.length;
  const pts = line.map((v, i): [number, number] => [(i / (line.length - 1)) * 100, 40 - v * 34]);
  const label: CSSProperties = { color: p.textMuted, fontFamily: fontStack(ty.bodyFamily), textTransform: up ? 'uppercase' : 'none', letterSpacing: up ? Math.min(ty.letterSpacing, 1) * 0.6 : 0 };
  const valueStyle: CSSProperties = { fontFamily: fontStack(ty.numberFamily), fontWeight: ty.numberWeight, fontSize: Math.round(Math.max(13, Math.min(ty.kpiSize * 0.58, 22))) };
  const num = (c: string): CSSProperties => ({ color: c, fontFamily: fontStack(ty.numberFamily), fontWeight: 600 });
  const lw = Math.max(1.4, Math.min(tokens.charts.lineWidth, 3.2));
  return (
    <div className="mini" style={{ background: p.background, color: p.text, fontFamily: fontStack(ty.bodyFamily), gap }}>
      <div className="mini-head" style={cardStyle}>
        <span className="mini-logo" style={{ background: p.primary, borderRadius: Math.min(3, card.radius * k) }} />
        <span className="mini-title" style={{ fontFamily: fontStack(ty.headingFamily), fontWeight: ty.headingWeight, textTransform: up ? 'uppercase' : 'none', letterSpacing: up ? 0.6 : 0 }}>
          Meet my data
        </span>
        <span className="mini-pill" style={{ background: p.surfaceAlt, border: `1px solid ${p.border}` }} />
        <span className="mini-pill" style={{ background: p.accent, width: 12 }} />
      </div>
      <div className="mini-row" style={{ gap }}>
        <div className="mini-card" style={{ ...cardStyle, flex: 1 }}>
          <div className="mini-label" style={label}>{kpiLabel}</div>
          <div className="mini-value" style={valueStyle}>$1.2M</div>
          <div className="mini-delta" style={num(p.positive)}>▲ +8.4%</div>
        </div>
        <div className="mini-card" style={{ ...cardStyle, flex: 1 }}>
          <div className="mini-label" style={label}>Churn</div>
          <div className="mini-value" style={valueStyle}>4.8%</div>
          <div className="mini-delta" style={num(p.negative)}>▼ -1.2%</div>
        </div>
      </div>
      <div className="mini-row" style={{ gap }}>
        <div className="mini-card" style={{ ...cardStyle, flex: 3 }}>
          <svg className="mini-svg" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
            {tokens.charts.gridLines !== 'none' && [10, 22, 34].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} stroke={p.border} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />)}
            {bars.map((v, i) => (
              <rect key={i} x={i * bw + bw * 0.18} y={40 - v * 36} width={bw * 0.64} height={v * 36} rx={barR * 0.5} fill={p.series[i % 2]} />
            ))}
          </svg>
        </div>
        <div className="mini-card" style={{ ...cardStyle, flex: 2 }}>
          <svg className="mini-svg" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={pts.map((q) => q.join(',')).join(' ')} fill="none" stroke={p.series[2]} strokeWidth={lw} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            <polyline points={pts.map((q, i) => `${q[0]},${q[1] + 5 + (i % 3)}`).join(' ')} fill="none" stroke={p.series[3]} strokeWidth={lw * 0.8} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      </div>
    </div>
  );
}

function StyleCardImpl({ st, active, isBase, roles, onPick, own }: { st: StyleTokens; active: boolean; isBase: boolean; roles: string; onPick: (id: string) => void; own?: 'mine' | 'project' }) {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const setPreview = useUiStore((s) => s.setPreviewStyle);
  const [only, setOnly] = useState(false);
  const p = st.palette;
  const strip = [p.background, p.surface, p.primary, p.accent, ...p.series.slice(0, 5)];
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onPick(st.id);
    }
  };
  const roleList = roles ? roles.split(',').map((r) => t(`styles.mix.short.${r}`)).join(' · ') : '';
  const useOnly = (part: StylePart) => {
    const sel = useDocStore.getState().doc.style;
    useDocStore.getState().setStyle(withMixPart(sel, part, st.id));
    setOnly(false);
  };
  const previewOnly = (part: StylePart | null) => {
    if (!part) return setPreview(st.id);
    setPreview(selectionId(withMixPart(useDocStore.getState().doc.style, part, st.id)));
  };
  return (
    <div
      className={active ? 'sg-card active' : roles || isBase ? 'sg-card involved' : 'sg-card'}
      data-style-id={st.id}
      data-own={own ?? undefined}
      role="button"
      tabIndex={0}
      aria-pressed={active}
      aria-label={`${st.name[lang]}${active ? ` — ${t('styles.inUse')}` : ''}`}
      onMouseEnter={() => setPreview(st.id)}
      onMouseLeave={() => setPreview(null)}
      onFocus={() => setPreview(st.id)}
      onBlur={() => setPreview(null)}
      onClick={() => onPick(st.id)}
      onKeyDown={onKey}
    >
      {own && <span className={own === 'mine' ? 'sg-own' : 'sg-own project'}>{own === 'mine' ? t('styles.mine.badge') : t('styles.mine.badgeProject')}</span>}
      {active && (
        <span className="sg-badge">
          <Check size={12} strokeWidth={3} />
          {t('styles.inUse')}
        </span>
      )}
      {!active && (isBase || roles) && (
        <span className="sg-badge soft">
          {isBase ? t('styles.mix.base') : roleList}
        </span>
      )}
      <div className="sg-strip" aria-hidden="true">
        {strip.map((c, i) => (
          <i key={i} style={{ background: c }} className={i === 2 ? 'big' : undefined} />
        ))}
      </div>
      <div className="sg-preview" style={{ background: p.background }}>
        <StyleMini tokens={st} kpiLabel={t('styles.sample.kpi')} />
      </div>
      <div className="sg-info">
        <span className="sg-name">{st.name[lang]}</span>
        <div className="sg-meta">
          <span className="sg-tag">{t(`family.${st.family}`)}</span>
          <span className={st.mode === 'dark' ? 'sg-tag mode dark' : 'sg-tag mode light'}>
            <i />
            {st.mode === 'dark' ? t('styles.dark') : t('styles.light')}
          </span>
        </div>
        <p className="sg-desc">{st.description[lang]}</p>
        <div className="sg-uses">{st.uses.map((u) => t(`use.${u}`)).join(' · ')}</div>
        {only && (
          <div className="sg-only" role="menu" onMouseLeave={() => previewOnly(null)} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            {MIX_PARTS.map((part) => (
              <button
                key={part}
                type="button"
                role="menuitem"
                className="sg-chip"
                onMouseEnter={() => previewOnly(part)}
                onFocus={() => previewOnly(part)}
                onClick={() => useOnly(part)}
              >
                {t(`styles.mix.short.${part}`)}
              </button>
            ))}
          </div>
        )}
        <div className="sg-actions">
          {own === 'project' ? (
            <button
              type="button"
              className="sg-dl primary"
              title={t('styles.mine.addTip')}
              onClick={(e) => {
                e.stopPropagation();
                void addEmbeddedToUserStyles(st);
              }}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <Plus size={13} />
              {t('styles.mine.add')}
            </button>
          ) : (
            <button
              type="button"
              className={only ? 'sg-dl on' : 'sg-dl'}
              title={t('styles.useOnlyTip')}
              aria-expanded={only}
              onClick={(e) => {
                e.stopPropagation();
                setOnly(!only);
              }}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <Blend size={13} />
              {t('styles.useOnly')}
            </button>
          )}
          <button
            type="button"
            className="sg-dl"
            title={t('styles.downloadTip')}
            onClick={(e) => {
              e.stopPropagation();
              void exportStyleGuide(st.id);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Download size={13} />
            {t('styles.download')}
          </button>
          {own === 'mine' && (
            <>
              <button
                type="button"
                className="sg-dl"
                data-action="export-style"
                title={t('styles.mine.exportTip')}
                onClick={(e) => {
                  e.stopPropagation();
                  void exportStyleFile(st.id);
                }}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <FileOutput size={13} />
                {t('styles.mine.export')}
              </button>
              <button
                type="button"
                className="sg-dl danger"
                data-action="delete-style"
                title={t('styles.mine.deleteTip')}
                onClick={(e) => {
                  e.stopPropagation();
                  void confirmDeleteStyle(st);
                }}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <Trash2 size={13} />
                {t('styles.mine.delete')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const StyleCard = memo(StyleCardImpl);

/** Pide confirmación y borra un estilo de Mis estilos. */
async function confirmDeleteStyle(st: StyleTokens): Promise<void> {
  const ui = useUiStore.getState();
  const tt = (k: string, v?: Record<string, string | number>) => translate(ui.lang, k, v);
  const usedNow = useDocStore.getState().doc.style;
  const inUse = usedNow.baseStyleId === st.id || Object.values(usedNow.mix ?? {}).includes(st.id);
  const ok = await askConfirm({
    title: tt('styles.mine.deleteTitle', { name: st.name[ui.lang] }),
    message: tt(inUse ? 'styles.mine.deleteBodyInUse' : 'styles.mine.deleteBody'),
    confirmLabel: tt('styles.mine.delete'),
    cancelLabel: tt('file.discard.cancel'),
    danger: true,
  });
  if (ok) await removeUserStyle(st.id);
}

/** Resultado de cada importación: qué se corrigió o por qué no se pudo leer. */
function ImportReports() {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const reports = useUserStyles((s) => s.reports);
  const dismiss = useUserStyles((s) => s.dismissReport);
  const visible = reports.filter((r) => !r.ok || r.warnings.length > 0 || r.failure);
  if (visible.length === 0) return null;
  return (
    <div className="sg-reports" role="status">
      {visible.map((r) => (
        <div key={r.key} className={r.ok ? 'sg-report' : 'sg-report bad'}>
          <div className="sg-report-head">
            {r.ok ? <Check size={14} /> : <AlertTriangle size={14} />}
            <strong>{r.ok ? t('styles.mine.fixed', { name: r.styleName?.[lang] ?? r.fileName }) : t('styles.mine.cantRead', { file: r.fileName })}</strong>
            <button type="button" className="sg-x" aria-label={t('styles.mine.dismiss')} title={t('styles.mine.dismiss')} onClick={() => dismiss(r.key)}>
              <X size={13} />
            </button>
          </div>
          {r.ok && <p className="sg-report-plain">{plainSummary(r.warnings, lang)}</p>}
          {(r.failure || r.errors.length > 0) && (
            <ul>
              {r.failure && <li>{r.failure}</li>}
              {r.errors.map((e, i) => (
                <li key={`e${i}`}>{describeIssue(e, lang)}</li>
              ))}
            </ul>
          )}
          {r.warnings.length > 0 && (
            <details className="sg-report-detail">
              <summary>{t('styles.report.detail.show')}</summary>
              <ul>
                {r.warnings.map((w, i) => (
                  <li key={`w${i}`}>{describeIssue(w, lang)}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

/** Sección "Mis estilos": importar, tarjetas propias y los estilos incrustados del proyecto que aún no están guardados. */
function MyStyles({ current, mixed, onPick }: { current: string; mixed: boolean; onPick: (id: string) => void }) {
  const t = useT();
  const items = useUserStyles((s) => s.items);
  const root = useUserStyles((s) => s.root);
  const ver = useSyncExternalStore(subscribeRegistry, registryVersion, registryVersion);
  const mine = useMemo(() => items.map((i) => i.tokens), [items]);
  const fromProject = useMemo(() => {
    const have = new Set(mine.map((s) => s.id));
    return listDocStyles().filter((s) => !have.has(s.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, ver]);
  useEffect(() => {
    for (const s of [...mine, ...fromProject]) void ensureStyleFonts(s);
  }, [mine, fromProject]);

  return (
    <section className="sg-mine" aria-label={t('styles.mine.title')} data-section="mine">
      <h3 className="sg-group-title">
        {t('styles.mine.title')}
        {mine.length > 0 && <span className="sg-mine-count">{mine.length}</span>}
      </h3>
      <div className="sg-mine-bar">
        <button type="button" className="mmd-btn primary sg-import" data-action="import-style" onClick={() => void importStyleFromDialog()}>
          <Upload size={14} />
          {t('styles.mine.import')}
        </button>
      </div>
      <ImportReports />
      {mine.length === 0 && (
        <p className="sg-mine-empty">
          {t(root ? 'styles.mine.emptyDesktop' : 'styles.mine.empty')}
          {root && <code>{`${root.replace(/[\\/]+$/, '')}/estilos`}</code>}
        </p>
      )}
      {mine.length > 0 && (
        <div className="sg-grid">
          {mine.map((st) => (
            <StyleCard key={st.id} st={st} own="mine" active={!mixed && st.id === current} isBase={mixed && st.id === current} roles="" onPick={onPick} />
          ))}
        </div>
      )}
      {fromProject.length > 0 && (
        <div className="sg-project" data-section="project">
          <p className="sg-project-hint">{t('styles.mine.fromProjectHint')}</p>
          <div className="sg-grid">
            {fromProject.map((st) => (
              <StyleCard key={st.id} st={st} own="project" active={!mixed && st.id === current} isBase={mixed && st.id === current} roles="" onPick={onPick} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

const isStyleFile = (f: File) => /\.mmstyle$/i.test(f.name);

export function StyleGallery() {
  const t = useT();
  const setStyle = useDocStore((s) => s.setStyle);
  const sel = useDocStore((s) => s.doc.style);
  const current = sel.baseStyleId;
  const setPreview = useUiStore((s) => s.setPreviewStyle);
  const [family, setFamily] = useState<StyleFamily | 'all'>('all');
  const [use, setUse] = useState<StyleUse | 'all'>('all');
  const [mode, setMode] = useState<ModeFilter>('all');
  const mixed = hasMix(sel);
  // qué partes aporta cada estilo a la combinación actual ("palette,typography"), para marcarlas en las tarjetas
  const rolesById = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of mixParts(sel)) m.set(x.style.id, [m.get(x.style.id), x.part].filter(Boolean).join(','));
    return m;
  }, [sel]);
  const onPick = useCallback((id: string) => setStyle({ baseStyleId: id }), [setStyle]);

  useEffect(() => {
    // las fuentes de todos los estilos listas para que la vista previa del lienzo salga con su tipografía
    for (const s of listStyles()) void ensureStyleFonts(s);
    // al salir del muestrario, el lienzo vuelve a pintarse con el estilo elegido
    return () => setPreview(null);
  }, [setPreview]);

  const families = useMemo(() => listFamilies(), []);
  const uses = useMemo(() => listUses(), []);
  const filtered = useMemo(
    () => listStyles().filter((s) => (family === 'all' || s.family === family) && (use === 'all' || s.uses.includes(use)) && (mode === 'all' || s.mode === mode)),
    [family, use, mode],
  );
  const groups = families.map((f) => ({ f, items: filtered.filter((s) => s.family === f) })).filter((g) => g.items.length > 0);
  const filtering = family !== 'all' || use !== 'all' || mode !== 'all';

  // Soltar un .mmstyle sobre el muestrario lo importa
  const [dragging, setDragging] = useState(false);
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const onDragOver = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files).filter(isStyleFile);
    if (files.length) void importStyleFiles(files);
    else useUiStore.getState().showToast(t('styles.mine.dropWrong'));
  };

  return (
    <div
      className={dragging ? 'sg dragging' : 'sg'}
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <p className="sg-hint">{t('styles.hint')}</p>
      <MixStatus />
      <MixPanel />
      <MyStyles current={current} mixed={mixed} onPick={onPick} />
      {dragging && <div className="sg-drop">{t('styles.mine.drop')}</div>}
      <div className="sg-filters">
        <div className="sg-chips" role="group" aria-label={t('styles.filter.family')}>
          <button className={family === 'all' ? 'sg-chip on' : 'sg-chip'} aria-pressed={family === 'all'} onClick={() => setFamily('all')}>
            {t('styles.filter.allFamilies')}
          </button>
          {families.map((f) => (
            <button key={f} className={family === f ? 'sg-chip on' : 'sg-chip'} aria-pressed={family === f} onClick={() => setFamily(family === f ? 'all' : f)}>
              {t(`family.${f}`)}
            </button>
          ))}
        </div>
        <div className="sg-row">
          <select value={use} onChange={(e) => setUse(e.target.value as StyleUse | 'all')} aria-label={t('styles.filter.use')}>
            <option value="all">{t('styles.filter.allUses')}</option>
            {uses.map((u) => (
              <option key={u} value={u}>
                {t(`use.${u}`)}
              </option>
            ))}
          </select>
          <div className="sg-seg" role="group" aria-label={t('styles.filter.mode')}>
            {(['all', 'light', 'dark'] as const).map((m) => (
              <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>
                {t(`styles.mode.${m}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="sg-count">{filtered.length === 1 ? t('styles.countOne') : t('styles.count', { n: filtered.length })}</div>
      </div>

      {groups.length === 0 && (
        <div className="sg-empty">
          {t('styles.empty')}
          {filtering && (
            <div>
              <button
                className="mmd-btn"
                onClick={() => {
                  setFamily('all');
                  setUse('all');
                  setMode('all');
                }}
              >
                {t('styles.clear')}
              </button>
            </div>
          )}
        </div>
      )}

      {groups.map((g) => (
        <section key={g.f}>
          <h3 className="sg-group-title">{t(`family.${g.f}`)}</h3>
          <div className="sg-grid">
            {g.items.map((st) => (
              <StyleCard
                key={st.id}
                st={st}
                active={!mixed && st.id === current}
                isBase={mixed && st.id === current}
                roles={rolesById.get(st.id) ?? ''}
                onPick={onPick}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
