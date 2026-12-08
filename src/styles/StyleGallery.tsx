// Muestrario de estilos ("tarjetas de pintura"). DUEÑO: Mez.
// Al pasar el mouse: useUiStore.setPreviewStyle(id) (el lienzo se pinta con ese estilo).
// Al hacer clic: useDocStore.setStyle({ baseStyleId: id }).
import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Check, Download } from 'lucide-react';
import { listFamilies, listStyles, listUses } from './catalog';
import { fontStack } from './fontStack';
import { ensureStyleFonts } from './fonts';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { useT } from '../i18n';
import { cardPaintFor, shadowCss } from '../render/paint';
import { rngFor } from '../render/seed';
import { exportStyleGuide } from '../ui/fileActions';
import type { StyleFamily, StyleTokens, StyleUse } from '../types/style';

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

function StyleCard({ st, active, onPick }: { st: StyleTokens; active: boolean; onPick: (id: string) => void }) {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const setPreview = useUiStore((s) => s.setPreviewStyle);
  const p = st.palette;
  const strip = [p.background, p.surface, p.primary, p.accent, ...p.series.slice(0, 5)];
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onPick(st.id);
    }
  };
  return (
    <div
      className={active ? 'sg-card active' : 'sg-card'}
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
      {active && (
        <span className="sg-badge">
          <Check size={12} strokeWidth={3} />
          {t('styles.inUse')}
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
        <div className="sg-actions">
          <button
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
        </div>
      </div>
    </div>
  );
}

export function StyleGallery() {
  const t = useT();
  const setStyle = useDocStore((s) => s.setStyle);
  const current = useDocStore((s) => s.doc.style.baseStyleId);
  const setPreview = useUiStore((s) => s.setPreviewStyle);
  const [family, setFamily] = useState<StyleFamily | 'all'>('all');
  const [use, setUse] = useState<StyleUse | 'all'>('all');
  const [mode, setMode] = useState<ModeFilter>('all');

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

  return (
    <div className="sg">
      <p className="sg-hint">{t('styles.hint')}</p>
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
              <StyleCard key={st.id} st={st} active={st.id === current} onPick={(id) => setStyle({ baseStyleId: id })} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
