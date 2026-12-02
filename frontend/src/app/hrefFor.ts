import { useCallback } from 'react';
import { useShellMode, type DataMode } from '../api/dataMode';
import { SCREEN_BY_ID } from '../screens/registry';
import { LIVE_ROUTES, fillPattern } from './liveRoutes';

/** Page parameters of a link: `productId` is the product the page is about; everything else becomes a query parameter. */
export type HrefParams = Readonly<Record<string, string | undefined>>;
export type HrefFn = (screenId: string, params?: HrefParams) => string;

function withQuery(path: string, query: URLSearchParams): string {
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

/**
 * THE link resolver. One screen id, two address spaces:
 *  - mock mode: the `/mock/<area>/<name>` path, the product as `?product=<id>` (what every mock screen reads).
 *  - live mode: the real path (`/products/<id>/versions`, ...) when the screen has a live route (src/app/liveRoutes.ts);
 *    a screen without one keeps its `/mock/...` path with `?shell=live` so the demo page it opens keeps navigating live.
 * Other params become query parameters, in the order given.
 */
export function hrefFor(mode: DataMode, screenId: string, params: HrefParams = {}): string {
  const screen = SCREEN_BY_ID.get(screenId);
  if (!screen) throw new Error(`unknown screen ${screenId}`);
  const { productId, ...rest } = params;
  const query = new URLSearchParams();

  if (mode === 'live') {
    const pattern = LIVE_ROUTES[screenId];
    if (pattern) {
      // A product page without a product has nowhere to go but the registry.
      const path = fillPattern(pattern, { productId }) ?? LIVE_ROUTES['products-registry'] ?? '/products';
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) query.set(k, v);
      return withQuery(path, query);
    }
    // A demo page of the live app: the marker keeps its own navigation in the live app.
    query.set('shell', 'live');
  }
  if (productId) query.set('product', productId);
  for (const [k, v] of Object.entries(rest)) if (v !== undefined) query.set(k, v);
  return withQuery(screen.path, query);
}

/** Mock-mode resolver (the default of the pure navigation helpers, so existing callers and tests keep their addresses). */
export const mockHref: HrefFn = (screenId, params) => hrefFor('mock', screenId, params);

/** `hrefFor` bound to the current shell mode (live page, or demo page reached from the live app). */
export function useHrefFor(): HrefFn {
  const mode = useShellMode();
  return useCallback((screenId, params) => hrefFor(mode, screenId, params), [mode]);
}
