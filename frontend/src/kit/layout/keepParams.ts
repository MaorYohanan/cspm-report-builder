import { useMemo } from 'react';
import { useLocation, useNavigate, type NavigateOptions, type DataRouter, type To } from 'react-router';

/**
 * Query parameters that describe the REVIEWER'S VIEW rather than a page (screen state, role simulation, and the
 * language / theme / density hints). A reviewer who opens `?role=viewer` must stay a viewer while clicking around,
 * so every internal link and every programmatic navigation carries them along. Page parameters (`product`,
 * `finding`, `mode`, ...) are deliberately NOT kept: they belong to one screen.
 */
export const KEEP_PARAMS = ['state', 'role', 'lang', 'theme', 'density'] as const;

type SearchInput = string | URLSearchParams;
const asParams = (search: SearchInput): URLSearchParams => (typeof search === 'string' ? new URLSearchParams(search) : search);

/** Only the kept parameters of a search string. */
export function keptSearch(search: SearchInput): URLSearchParams {
  const source = asParams(search);
  const out = new URLSearchParams();
  for (const key of KEEP_PARAMS) {
    const value = source.get(key);
    if (value !== null) out.set(key, value);
  }
  return out;
}

/** Internal app path (`/x`, not `//host`, not `scheme:`). External links, mailto and hash-only links are left alone. */
const isInternal = (to: string): boolean => to.startsWith('/') && !to.startsWith('//');

/** Adds the kept parameters of `search` to the internal path `to` (parameters already on `to` win). */
export function keepParams(to: string, search: SearchInput): string {
  if (!isInternal(to)) return to;
  const kept = keptSearch(search);
  if (kept.size === 0) return to;
  const m = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/.exec(to);
  if (!m) return to;
  const [, path = '', query = '', hash = ''] = m;
  const own = new URLSearchParams(query);
  for (const [key, value] of kept) if (!own.has(key)) own.set(key, value);
  const qs = own.toString();
  return `${path}${qs ? `?${qs}` : ''}${hash}`;
}

/** Same for a router `To` (string or `{pathname, search}`); object targets without a pathname stay on the page and are untouched. */
function keepTo(to: To, here: { pathname: string; search: string }): To {
  if (typeof to === 'string') {
    if (!isInternal(to)) return to;
    const target = to.split(/[?#]/, 1)[0];
    // Same-page search updates (filters, selectors) are the screen's own business: never re-add what it removed on purpose.
    return target === here.pathname ? to : keepParams(to, here.search);
  }
  if (!to.pathname || to.pathname === here.pathname) return to;
  const merged = keepParams(`${to.pathname}${to.search ?? ''}`, here.search);
  const i = merged.indexOf('?');
  return { ...to, pathname: i < 0 ? merged : merged.slice(0, i), search: i < 0 ? '' : merged.slice(i) };
}

/**
 * Safety net for EVERY programmatic navigation: wraps `router.navigate` so a `navigate('/mock/...')` written anywhere
 * (also in screens whose code we do not own) keeps the reviewer's view parameters when it changes page.
 * Links (`AppLink`) and `useKeepParams().navigate` do the same explicitly, so hrefs in the DOM are already correct.
 */
export function keepParamsRouter<R extends Pick<DataRouter, 'navigate' | 'state'>>(router: R): R {
  const original = router.navigate.bind(router) as (to: To | number | null, opts?: NavigateOptions) => Promise<void>;
  router.navigate = ((to: To | number | null, opts?: NavigateOptions) => {
    if (to === null || typeof to === 'number') return original(to, opts);
    return original(keepTo(to, router.state.location), opts);
  }) as R['navigate'];
  return router;
}

export interface KeepParamsApi {
  /** The kept parameters of the current URL. */
  kept: URLSearchParams;
  /** `to` with the kept parameters added, for hrefs. */
  href: (to: string) => string;
  /** navigate() that keeps the parameters. */
  navigate: (to: string, options?: NavigateOptions) => void;
}

/** Router-bound helper for links and buttons that point to another page of the app. */
export function useKeepParams(): KeepParamsApi {
  const { search } = useLocation();
  const navigate = useNavigate();
  return useMemo(
    () => ({
      kept: keptSearch(search),
      href: (to) => keepParams(to, search),
      navigate: (to, options) => void navigate(keepParams(to, search), options),
    }),
    [search, navigate],
  );
}
