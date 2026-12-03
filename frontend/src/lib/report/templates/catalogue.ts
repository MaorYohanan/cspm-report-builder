import { GENERIC_TEMPLATES } from './generic';
import { smartVariants } from './smart';

/**
 * The template catalogue of the add / edit form: the legacy dropdown (findings.js `populateTemplateDropdown`) as data.
 *   generic  the 10 built-in text templates
 *   smart    EAPM / SECR / VPC / CSPM / HSPM / EOLM / VULN: rebuilt from the data of the open finding (`smart.ts`)
 *   org      the active ORGANISATION templates (GET /api/templates/active), star-prefixed
 * Legacy order: built-in text, smart, organisation. Pure: no React.
 */
export interface OrgTemplateRow {
  id: string | number;
  name: string;
  category: string;
  severity: string;
  title: string;
  description: string;
  impact: string;
  /** One recommendation per line. */
  recommendations: string;
}

interface EntryBase {
  /** Stable option value: `g:<index>` / `s:<variant>` / `o:<id>`. */
  id: string;
  /** The dropdown label, as the legacy app writes it: `[CAT] title` (organisation: `★ [CAT] name`). */
  label: string;
  /** What the banner calls it after applying. */
  name: string;
  category: string;
  severity: string;
  title: string;
}
export interface PlainTemplateEntry extends EntryBase {
  kind: 'generic' | 'org';
  description: string;
  impact: string;
  /** One recommendation per line. */
  recs: string;
}
export interface SmartTemplateEntry extends EntryBase {
  kind: 'smart';
  /** The legacy variant key. */
  variant: string;
}
export type TemplateEntry = PlainTemplateEntry | SmartTemplateEntry;

const labelOf = (category: string, text: string, org: boolean): string => `${org ? '★ ' : ''}[${category}] ${text}`;

export function buildCatalogue(org: readonly OrgTemplateRow[] = []): TemplateEntry[] {
  const generic: PlainTemplateEntry[] = GENERIC_TEMPLATES.map((g, i) => ({
    kind: 'generic',
    id: `g:${i}`,
    label: labelOf(g.category, g.title, false),
    name: labelOf(g.category, g.title, false),
    category: g.category,
    severity: g.severity,
    title: g.title,
    description: g.description,
    impact: g.impact,
    recs: g.recs,
  }));
  const smart: SmartTemplateEntry[] = smartVariants().map((s) => ({
    kind: 'smart',
    id: `s:${s.key}`,
    label: labelOf(s.category, s.title, false),
    name: labelOf(s.category, s.title, false),
    category: s.category,
    severity: s.severity,
    title: s.title,
    variant: s.key,
  }));
  const orgEntries: PlainTemplateEntry[] = org.map((o) => ({
    kind: 'org',
    id: `o:${String(o.id)}`,
    label: labelOf(o.category, o.name, true),
    name: labelOf(o.category, o.name, true),
    category: o.category,
    severity: o.severity,
    title: o.title,
    description: o.description,
    impact: o.impact,
    recs: o.recommendations,
  }));
  return [...generic, ...smart, ...orgEntries];
}

/** Entries of `category` first (a picker offers the matching templates before the rest); the legacy order is kept inside both groups. */
export function matchingFirst(entries: readonly TemplateEntry[], category: string): TemplateEntry[] {
  return [...entries.filter((e) => e.category === category), ...entries.filter((e) => e.category !== category)];
}
