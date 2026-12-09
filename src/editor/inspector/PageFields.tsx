// Campos de páginas del inspector (T10): "Mover a página…", "Al hacer clic, ir a la página…" y, en los moldes
// Pestañas / Menú lateral, "Usar las páginas del dashboard". DUEÑA: Astra.
import { useDocStore, selectActivePage } from '../../store/doc';
import { useT } from '../../i18n';
import type { DashElement } from '../../types/document';
import { toast } from '../actions';
import { isPageMenu, linksAllPages } from '../pageLinks';
import { CheckField, Row, Section, SelectField } from './fields';

/** Sección "Páginas" para uno o varios elementos de la página activa. */
export function PagesSection({ els }: { els: DashElement[] }) {
  const t = useT();
  const pages = useDocStore((s) => s.doc.pages);
  const current = useDocStore((s) => selectActivePage(s).id);
  const store = useDocStore.getState();
  const ids = els.map((e) => e.id);
  const single = els.length === 1 ? els[0] : null;
  const menu = single && isPageMenu(single) ? single : null;
  const links = new Set(els.map((e) => e.linkPageId ?? ''));
  const linkValue = links.size === 1 && pages.some((p) => p.id === [...links][0]) ? [...links][0] : '';
  const others = pages.filter((p) => p.id !== current);

  return (
    <Section title={t('editor.insp.pages')}>
      {menu && (
        <>
          <CheckField checked={linksAllPages(menu, pages)} label={t('editor.page.useAll')} onChange={(v) => store.setPagesLinked(menu.id, v)} />
          <div className="f-hint">{t('editor.page.useAll.help')}</div>
        </>
      )}
      <Row label={t('editor.page.moveTo')}>
        <SelectField
          ariaLabel={t('editor.page.moveTo')}
          value=""
          options={[{ value: '', label: t('editor.page.moveTo.choose') }, ...others.map((p) => ({ value: p.id, label: p.name }))]}
          onChange={(v) => {
            const to = pages.find((p) => p.id === v);
            if (!to) return;
            useDocStore.getState().moveElementsToPage(ids, to.id);
            toast('editor.page.moved', { name: to.name });
          }}
        />
        {others.length === 0 && <div className="f-hint">{t('editor.page.needMore')}</div>}
      </Row>
      <Row label={t('editor.page.link')} hint={t('editor.page.link.help')}>
        <SelectField
          ariaLabel={t('editor.page.link')}
          value={linkValue}
          options={[{ value: '', label: t('editor.page.link.none') }, ...pages.map((p) => ({ value: p.id, label: p.name }))]}
          onChange={(v) => useDocStore.getState().setLinkPage(ids, v || null)}
        />
      </Row>
    </Section>
  );
}
