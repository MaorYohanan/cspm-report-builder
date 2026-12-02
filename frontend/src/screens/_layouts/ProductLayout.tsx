import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useI18n } from '../../i18n';
import { EnvChip, RiskTierBadge } from '../../kit/data';
import { Select } from '../../kit/forms';
import { SectionTabs, type SectionTab } from '../../kit/layout';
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
 * PageLayout for the product page: product name + env + risk tier in the header, a product switcher (`?product=`),
 * and the five route tabs (versions, compare, memory, scans, settings) that keep the selected product in the URL.
 */
export function ProductLayout({ meta, actions, children, ...page }: ProductLayoutProps) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { product, setProductId } = useProductParam();
  const hrefFor = useHrefFor();
  const { data: products } = useProducts();
  // Each tab is its own route and keeps the selected product in the URL; the kept ?role/?state are added by the link.
  const tabs: SectionTab[] = PRODUCT_TABS.map((d) => ({ id: d.screenId, label: t(d.key), to: hrefFor(d.screenId, { productId: product.id }) }));
  const activeId = findScreenByPath(pathname)?.id;
  return (
    <PageLayout
      {...page}
      title={product.name}
      meta={
        <>
          <EnvChip env={product.env} />
          <RiskTierBadge tier={product.tier} score={product.risk} />
          <span className="mono-pill">v{product.version}</span>
          {meta}
        </>
      }
      actions={
        <>
          {actions}
          <div className="w-56">
            <Select aria-label={t('scr.product.select')} value={product.id} onValueChange={setProductId} size="sm" options={(products ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          </div>
        </>
      }
    >
      <SectionTabs tabs={tabs} activeId={activeId} label={t('scr.product.tabsLabel')} className="-mt-2" />
      {children}
    </PageLayout>
  );
}
