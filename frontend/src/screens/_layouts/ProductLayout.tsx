import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useI18n } from '../../i18n';
import { EmptyState, EnvChip, RiskTierBadge } from '../../kit/data';
import { Select } from '../../kit/forms';
import { LinkButton, SectionTabs, type SectionTab } from '../../kit/layout';
import { useHrefFor } from '../../app/hrefFor';
import { useProducts } from '../../data';
import { useProductParam } from '../_lib/useProductParam';
import { findScreenByPath } from '../registry';
import { PRODUCT_TABS } from './nav';
import { PageLayout, type PageLayoutProps } from './PageLayout';

export type ProductTabId = 'versions' | 'compare' | 'memory' | 'scans' | 'settings';

export interface ProductLayoutProps extends Omit<PageLayoutProps, 'title' | 'meta'> {
  /** Extra content in the header meta row. */
  meta?: ReactNode;
}

/**
 * PageLayout for the product page: product name + env + risk tier in the header, a product switcher, and the five route tabs
 * (versions, compare, memory, scans, settings). The product comes from the address (mock: `?product=`, live: `/products/:productId/...`)
 * and from the same list the registry shows; a live address of a product that does not exist shows a not-found state instead of the tab.
 */
export function ProductLayout({ meta, actions, children, ...page }: ProductLayoutProps) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { summary, productId, notFound, setProductId } = useProductParam();
  const hrefFor = useHrefFor();
  const { data: products } = useProducts();
  const id = summary?.id ?? productId ?? '';
  // Each tab is its own route and keeps the selected product in the URL; the kept ?role/?state are added by the link.
  const tabs: SectionTab[] = PRODUCT_TABS.map((d) => ({ id: d.screenId, label: t(d.key), to: hrefFor(d.screenId, { productId: id }) }));
  const activeId = findScreenByPath(pathname)?.id;
  const hasVersion = summary?.latestVersion != null;
  return (
    <PageLayout
      {...page}
      title={summary?.name ?? id}
      meta={
        summary ? (
          <>
            {summary.env && <EnvChip env={summary.env} />}
            {hasVersion && <RiskTierBadge tier={summary.tier} score={summary.risk} />}
            {hasVersion && <span className="mono-pill">v{summary.latestVersion}</span>}
            {meta}
          </>
        ) : (
          meta
        )
      }
      actions={
        <>
          {notFound ? undefined : actions}
          <div className="w-56">
            <Select aria-label={t('scr.product.select')} value={id} onValueChange={setProductId} size="sm" options={(products ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          </div>
        </>
      }
    >
      <SectionTabs tabs={tabs} activeId={activeId} label={t('scr.product.tabsLabel')} className="-mt-2" />
      {notFound ? (
        <div data-testid="product-not-found">
          <EmptyState
            icon="products"
            title={t('scr.product-pages.live.notFound.title')}
            hint={t('scr.product-pages.live.notFound.hint')}
            actions={
              <LinkButton to={hrefFor('products-registry')} variant="secondary">
                {t('scr.product-pages.live.notFound.back')}
              </LinkButton>
            }
          />
        </div>
      ) : (
        children
      )}
    </PageLayout>
  );
}
