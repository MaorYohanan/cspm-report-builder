import { todayInAppZone } from '../../../api/adapters';
import { useDataMode } from '../../../api/dataMode';
import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import type { ChartDatum } from '../../../kit/data';
import { SEVERITIES, TODAY, daysBetween, type MemoryEntry, type Product, type Severity } from '../../../mocks';
import type { ProductInput } from './store';

/** Mock address of a product's timeline. Components use `useTimelineHref()`, which resolves the address of the current mode. */
export const timelineHref = (id: string, focus?: string): string => `/mock/products/versions?product=${id}${focus ? `&focus=${focus}` : ''}`;

/** `(id, focus?) => href` of the versions tab in the current shell mode (live: `/products/<id>/versions`). */
export function useTimelineHref(): (id: string, focus?: string) => string {
  const hrefFor = useHrefFor();
  return (id, focus) => hrefFor('product-versions', { productId: id, ...(focus ? { focus } : {}) });
}

export function severityData(sev: Record<Severity, number>, label: (s: Severity) => string): ChartDatum[] {
  return SEVERITIES.map((s) => ({ key: s, label: label(s), value: sev[s], tone: s }));
}

export const EMPTY_INPUT: ProductInput = { name: '', owner: '', ownerEmail: '', env: 'prod', scanFrequency: 'quarterly', subscriptionIds: [] };

export const inputOf = (p: Product): ProductInput => ({ name: p.name, owner: p.owner, ownerEmail: p.ownerEmail, env: p.env, scanFrequency: p.scanFrequency, subscriptionIds: [...p.subscriptionIds] });

/** Latest version of a product's list: the last one SAVED (the backend orders by id), so an open draft is the latest. */
export const latestVersion = <T,>(versions: readonly T[]): T | undefined => versions.at(-1);

/** "3 days ago" / "today" for an ISO date, relative to the frozen mock "today" (mock mode) or the real today (live mode). */
export function useRelativeDay() {
  const { rel, t } = useI18n();
  const live = useDataMode() === 'live';
  return (iso: string): string => {
    const d = daysBetween(iso, live ? todayInAppZone() : TODAY);
    if (d === 0) return t('scr.products-registry.today');
    return rel(-d, 'day');
  };
}

/** Memory source (backend value) -> label key. The mapping to the UI kind is `src/lib/memoryKinds.ts`. */
export const SOURCE_KEY = {
  excepted: 'scr.product-memory.source.excepted',
  acknowledged: 'scr.product-memory.source.acknowledged',
  deleted: 'scr.product-memory.source.deleted',
  temp_excepted: 'scr.product-memory.source.temp_excepted',
} as const satisfies Record<MemoryEntry['source'], string>;

/** Wraps a Latin name (product id) in Unicode first-strong isolates so punctuation next to it does not flip in RTL strings. */
export const isolate = (text: string): string => `⁨${text}⁩`;
