import { useI18n } from '../../../i18n';
import type { ChartDatum } from '../../../kit/data';
import { SEVERITIES, TODAY, daysBetween, type MemoryEntry, type Product, type Severity } from '../../../mocks';
import { compareVersions } from '../../../mocks/ext-products';
import type { ProductInput } from './store';

export const timelineHref = (id: string): string => `/mock/products/versions?product=${id}`;

export function severityData(sev: Record<Severity, number>, label: (s: Severity) => string): ChartDatum[] {
  return SEVERITIES.map((s) => ({ key: s, label: label(s), value: sev[s], tone: s }));
}

export const EMPTY_INPUT: ProductInput = { name: '', owner: '', ownerEmail: '', env: 'prod', scanFrequencyDays: 30, subscriptionIds: [] };

export const inputOf = (p: Product): ProductInput => ({ name: p.name, owner: p.owner, ownerEmail: p.ownerEmail, env: p.env, scanFrequencyDays: p.scanFrequencyDays, subscriptionIds: [...p.subscriptionIds] });

/** Latest version (highest label) of a list. */
export function latestVersion<T extends { version: string }>(versions: readonly T[]): T | undefined {
  return [...versions].sort((a, b) => compareVersions(a.version, b.version)).pop();
}

/** "3 days ago" / "today" for an ISO date, relative to the frozen mock "today". */
export function useRelativeDay() {
  const { rel, t } = useI18n();
  return (iso: string): string => {
    const d = daysBetween(iso, TODAY);
    if (d === 0) return t('scr.products-registry.today');
    return rel(-d, 'day');
  };
}

export const SOURCE_KEY = {
  delete: 'scr.product-memory.source.delete',
  exception: 'scr.product-memory.source.exception',
  temp_excepted: 'scr.product-memory.source.temp_excepted',
  manual: 'scr.product-memory.source.manual',
} as const satisfies Record<MemoryEntry['source'], string>;

/** Wraps a Latin name (product id) in Unicode first-strong isolates so punctuation next to it does not flip in RTL strings. */
export const isolate = (text: string): string => `⁨${text}⁩`;
