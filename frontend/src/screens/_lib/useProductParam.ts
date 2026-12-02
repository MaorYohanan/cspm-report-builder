import { useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import type { ProductSummary } from '../../api/domain';
import { useHrefFor } from '../../app/hrefFor';
import { useProducts } from '../../data';
import { riskTier, CURRENT_PRODUCT_ID, PRODUCT_BY_ID, type Product } from '../../mocks';
import { findScreenByPath } from '../registry';
import { useLocation } from 'react-router';

/**
 * TRANSITION SHIM. The product sub-pages still consume the mock `Product` shape; in live mode it is built from the live
 * summary and every field the API does not have (cloud, description, finding counts) is a neutral placeholder. The Products
 * area work replaces the sub-pages' use of `Product` and deletes this function.
 */
function summaryToProduct(s: ProductSummary): Product {
  return {
    id: s.id,
    name: s.name,
    description: '',
    owner: s.owner,
    ownerEmail: s.ownerEmail ?? '',
    env: s.env,
    cloud: 'GCP',
    version: s.latestVersion ?? '—',
    risk: s.risk,
    tier: riskTier(s.risk),
    lastPublishedAt: s.lastPublishedAt,
    lastPublishedVersion: s.lastPublishedVersion,
    draftExists: s.draftExists,
    scanFrequency: s.scanFrequency,
    scanStatus: s.scanStatus,
    subscriptionIds: s.subscriptionIds,
    openFindings: s.openFindings ?? 0,
    severity: s.severity ?? { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
  };
}

/**
 * Product of a product screen.
 *  - mock: `?product=<id>`, falling back to the current product (payments-platform).
 *  - live: the route param `/products/:productId/...`; the product comes from the live list (a placeholder named after the id
 *    while it loads). On pages without a product param the mock fallback is returned and must be ignored by the page.
 */
export function useProductParam(): { product: Product; productId: string | null; setProductId: (id: string) => void } {
  const mode = useDataMode();
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const hrefFor = useHrefFor();
  const { data: products } = useProducts();
  const live = mode === 'live';
  const id = live ? (params.productId ?? null) : (search.get('product') ?? CURRENT_PRODUCT_ID);
  const summary = live && id ? products?.find((p) => p.id === id) : undefined;

  const product = useMemo<Product>(() => {
    if (live && id) {
      return summary
        ? summaryToProduct(summary)
        : { ...summaryToProduct({ id, name: id, owner: '', env: '', latestVersion: null, latestStatus: null, risk: 0, tier: 1, lastChecked: null, lastPublishedAt: null, lastPublishedVersion: null, draftExists: false, scanFrequency: 'quarterly', scanStatus: 'noScans', nextDue: null, daysOverdue: null, subscriptionIds: [] }) };
    }
    return PRODUCT_BY_ID.get(id ?? CURRENT_PRODUCT_ID) ?? PRODUCT_BY_ID.get(CURRENT_PRODUCT_ID)!;
  }, [live, id, summary]);

  const setProductId = (next: string) => {
    if (live) {
      // Same tab of another product: the product is part of the path.
      const screenId = findScreenByPath(pathname)?.id ?? 'product-versions';
      void navigate(hrefFor(screenId, { productId: next }), { replace: true });
      return;
    }
    const copy = new URLSearchParams(search);
    copy.set('product', next);
    setSearch(copy, { replace: true });
  };
  return { product, productId: id, setProductId };
}
