import { useMemo } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import type { ApiError } from '../../api/errors';
import type { ProductSummary } from '../../api/domain';
import { useHrefFor } from '../../app/hrefFor';
import { useProducts, type DataStatus } from '../../data';
import { riskTier, CURRENT_PRODUCT_ID, PRODUCT_BY_ID, type Product } from '../../mocks';
import { findScreenByPath } from '../registry';

/**
 * The mock `Product` of the id, for the three shell consumers that only read `id` / `name` (PageLayout trail, ReportLayout, the
 * command palette). The product PAGES do not use it: they read `summary` (the same `ProductSummary` the registry shows, in both
 * modes). In live mode the fields the API does not have are neutral placeholders; nothing may display them.
 */
function placeholderProduct(id: string, summary: ProductSummary | undefined): Product {
  if (!summary) {
    const known = PRODUCT_BY_ID.get(id);
    if (known) return known;
    return placeholderProduct(id, { id, name: id, owner: '', env: '', latestVersion: null, latestStatus: null, risk: 0, tier: 1, lastChecked: null, lastPublishedAt: null, lastPublishedVersion: null, draftExists: false, scanFrequency: 'quarterly', scanStatus: 'noScans', nextDue: null, daysOverdue: null, subscriptionIds: [] });
  }
  return {
    id: summary.id,
    name: summary.name,
    description: '',
    owner: summary.owner,
    ownerEmail: summary.ownerEmail ?? '',
    env: summary.env,
    cloud: (summary.cloud as Product['cloud'] | undefined) ?? 'GCP',
    version: summary.latestVersion ?? '—',
    risk: summary.risk,
    tier: riskTier(summary.risk),
    lastPublishedAt: summary.lastPublishedAt,
    lastPublishedVersion: summary.lastPublishedVersion,
    draftExists: summary.draftExists,
    scanFrequency: summary.scanFrequency,
    scanStatus: summary.scanStatus,
    subscriptionIds: summary.subscriptionIds,
    openFindings: summary.openFindings ?? 0,
    severity: summary.severity ?? { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
  };
}

export interface ProductParam {
  /** Shell-compat `Product` (id / name are real; see `placeholderProduct`). Product pages use `summary`. */
  product: Product;
  /** The product of the address as the registry sees it; `undefined` while loading, or when no such product exists (live). */
  summary: ProductSummary | undefined;
  /** State of the product list behind `summary`. */
  status: DataStatus;
  error: ApiError | null;
  refetch: () => void;
  /** Live: the list answered and the id of the address is not in it. */
  notFound: boolean;
  productId: string | null;
  setProductId: (id: string) => void;
}

/**
 * Product of a product screen.
 *  - mock: `?product=<id>`, falling back to the current product (payments-platform).
 *  - live: the route param `/products/:productId/...`. On pages without a product param the mock fallback is returned and must be ignored.
 */
export function useProductParam(): ProductParam {
  const mode = useDataMode();
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const hrefFor = useHrefFor();
  const { data: products, status, error, refetch } = useProducts();
  const live = mode === 'live';
  const id = live ? (params.productId ?? null) : (search.get('product') ?? CURRENT_PRODUCT_ID);
  // Mock keeps the legacy fallback (an unknown `?product=` shows the current product); live never invents a product.
  const summary = useMemo(() => (id ? (products?.find((p) => p.id === id) ?? (live ? undefined : products?.find((p) => p.id === CURRENT_PRODUCT_ID))) : undefined), [products, id, live]);
  const product = useMemo<Product>(() => placeholderProduct(id ?? CURRENT_PRODUCT_ID, summary), [id, summary]);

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
  return { product, summary, status, error, refetch, notFound: live && !!id && status === 'ready' && !summary, productId: live ? id : (summary?.id ?? id), setProductId };
}
