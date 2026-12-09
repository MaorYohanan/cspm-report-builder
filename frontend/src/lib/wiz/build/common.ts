import { getFullResources } from '@legacy/resource-cap.js';
import { splitServiceAccountName } from '@legacy/template-fill.js';
import { buildWizReference, itemAccounts } from '@legacy/wiz-reference.js';
import type { LegacyFinding } from '../../report/legacy';
import type { BuildContext } from '../buildApi';
import type { WizNode, WizQueryTypeId } from '../types';

/**
 * Shared helpers of the finding builders (Phase 6, P1b): faithful ports of the small closure helpers of `static/js/src/wizi.js`.
 * Everything reads a raw Wiz node defensively (Wiz sends `null` for many fields) and follows the JS truthiness of the legacy code:
 * a text value counts only when it is a non-empty string (or a non-zero number: Wiz sends versions as strings, but a number would have been printed too).
 */

export type Obj = { [field: string]: unknown };

/** `x || {}` for property reads (an array or a string behaves like `{}`). */
export const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** A printable truthy value (non-empty string, non-zero number) as text, else `''`: what `'x: ' + value` prints when `value` is truthy. */
export const txt = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) && v !== 0 ? String(v) : '');
/** Legacy `a || b || ...` over text values: the first truthy one, else `''`. */
export const first = (...values: unknown[]): string => {
  for (const v of values) {
    const t = txt(v);
    if (t) return t;
  }
  return '';
};
/** Legacy `'... ' + node.id` (an absent id prints `undefined`, like the legacy fallback titles). */
export const idText = (node: Obj): string => String(node.id);

/** Appends `prefix + value` when `value` is truthy text. */
export function pushLine(lines: string[], prefix: string, value: unknown): void {
  const t = txt(value);
  if (t) lines.push(prefix + t);
}
/** Adds a value to a list when it is truthy and not in it yet (legacy `if (x && list.indexOf(x) === -1) list.push(x)`). */
export function pushUnique(list: string[], value: string | null | undefined): void {
  if (value && !list.includes(value)) list.push(value);
}
export const uniqueTruthy = (values: ReadonlyArray<string | null | undefined>): string[] => {
  const out: string[] = [];
  for (const v of values) pushUnique(out, v);
  return out;
};

/** `(item.projects || []).map(p => p.name).filter(Boolean)`. */
export const projectNames = (item: Obj): string[] => arr(item.projects).map((p) => txt(obj(p).name)).filter(Boolean);

/** The report's severity labels (`state.severityMap[sev].text`; an unknown severity prints as itself). */
const SEVERITY_TEXT: Readonly<Record<string, string>> = { critical: 'קריטי', high: 'גבוה', medium: 'בינוני', low: 'נמוך', info: 'מידע' };
export const sevLabel = (sev: string): string => SEVERITY_TEXT[sev] ?? sev;

/** The first sentence / line of a rule description (`description.split(/\.\s+|\n/).map(trim).filter(Boolean)[0]`), `''` when none. */
export function firstSentence(description: unknown): string {
  const text = txt(description);
  if (!text) return '';
  return (
    text
      .split(/\.\s+|\n/)
      .map((s) => s.trim())
      .filter(Boolean)[0] ?? ''
  );
}

/**
 * A new finding as the legacy builders push it: exactly these fields (no `exception` / `notes` unless a builder passes them, like legacy).
 * The id is PROVISIONAL (`applyImport` assigns the final unique one).
 */
export function newFinding(f: { category: string; title: string; severity: string; description: string; impact: string; technical: string[]; policies?: string[]; recs: string[]; owner: string }, extra: Obj = {}): LegacyFinding {
  return {
    id: `${f.category}-NEW`,
    category: f.category,
    title: f.title,
    severity: f.severity,
    description: f.description,
    impact: f.impact,
    technical: f.technical,
    policies: f.policies ?? [],
    recs: f.recs,
    priority: '',
    owner: f.owner,
    evidence: [],
    ...extra,
  } as unknown as LegacyFinding;
}

/* ------------------------------------------------------------------ recommendations (wizi.js 2369) */

/** `extractRecommendations`: the remediation steps of a rule, else the "it is recommended" sentences of its description, else a generic Hebrew line. */
export function extractRecommendations(rule: Obj, label: string): string[] {
  const recs: string[] = [];
  const ri = txt(rule.remediationInstructions).trim();
  if (ri) {
    const cleaned = ri.replace(/```(?:\w*\n)?([\s\S]*?)```/g, (_m: string, code: string) => code.trim()).replace(/\s*\n\s*/g, '\n');
    const lines = cleaned
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    for (let line of lines) {
      line = line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^\*\*([^*]+)\*\*\s*/, '$1 ')
        .trim();
      if (line.length < 15) continue;
      if (/^note:/i.test(line)) continue;
      if (/^to remediate/i.test(line)) continue;
      if (line.endsWith(':')) continue;
      recs.push(line);
    }
  }
  const description = txt(rule.description);
  if (!recs.length && description) {
    const sentences = description
      .split(/(?:\.\s+|\n)/)
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    for (const s of sentences) {
      if (/^this rule (checks|fails|skips|is)/i.test(s)) continue;
      if (/^this rule$/i.test(s)) continue;
      if (/it is recommended|you should|we recommend|consider /i.test(s) && s.length > 20 && s.length < 400) recs.push(s.replace(/\.$/, ''));
    }
  }
  if (!recs.length) recs.push('לטפל בממצא בהתאם לרמת החומרה (' + label + ')');
  return recs;
}

/* ------------------------------------------------------------------ principals, resource lines */

/** `principalTechLines` (wizi.js 2110): `Principal: <email>` (+ `Project: <project>` for a `projects/<p>/serviceAccounts/<email>` name). */
export function principalTechLines(name: unknown): string[] {
  const n = txt(name);
  if (!n) return [];
  const sa = splitServiceAccountName(n);
  if (!sa) return ['Principal: ' + n];
  const lines = ['Principal: ' + sa.email];
  if (sa.project) lines.push('Project: ' + sa.project);
  return lines;
}

/**
 * The role / policy an excessive-access finding is about (user report 2026-12-07: "GCP excessive access for group ..." showed no role). The Wiz query has
 * no structured field for it; it is written in the finding's DESCRIPTION between backticks right after the word role / policy (English: "has the policy
 * `X` attached", Hebrew: "מוקצה כיום התפקיד `X`"). Returns `{label, value}` or null. A backticked value that is the principal itself (the sentence also
 * names it: "The role `x` has the policy `y`") or an email is skipped.
 */
export function eapmRoleFromDescription(description: unknown, principalName: unknown): { label: 'Role' | 'Policy'; value: string } | null {
  const text = txt(description);
  if (!text) return null;
  const principal = txt(principalName).trim().toLowerCase();
  // The word comes BEFORE the name ("the policy `X`", "התפקיד `X`") or AFTER it (GCP: "is currently assigned the `X` role").
  const re = /(?:(המדיניות|מדיניות|התפקיד|תפקיד\s*ה-?|תפקיד|policy|role)[\s\u200e\u200f:-]*`([^`]+)`)|(?:`([^`]+)`[\s\u200e\u200f]*(role|policy)\b)/gi;
  for (const m of text.matchAll(re)) {
    const value = (m[2] ?? m[3] ?? '').trim();
    const lower = value.toLowerCase();
    if (!value || value.includes('@') || lower === principal || (principal !== '' && principal.endsWith('/' + lower))) continue;
    const word = (m[1] ?? m[4] ?? '').toLowerCase();
    return { label: word === 'policy' || word.endsWith('מדיניות') ? 'Policy' : 'Role', value };
  }
  return null;
}

/** The first `Entity:` / `Resource:` / `Principal:` line (NOT `Affected Resources:`, like the legacy merge and consolidation loops), -1 when none. */
export function entityLineIndex(technical: readonly string[]): number {
  return technical.findIndex((l) => typeof l === 'string' && (l.startsWith('Entity:') || l.startsWith('Resource:') || l.startsWith('Principal:')));
}

/** The first `Subscription:` / `Account:` line, -1 when none. */
export function subscriptionLineIndex(technical: readonly string[]): number {
  return technical.findIndex((l) => typeof l === 'string' && (l.startsWith('Subscription:') || l.startsWith('Account:')));
}

/** `listedResourceName` of an existing finding's resource line (older findings may still hold the full service-account path). */
export function existingListedResources(finding: LegacyFinding, listed: (name: string) => string | null | undefined): string[] {
  const out: string[] = [];
  for (const n of getFullResources(finding)) {
    const l = listed(n);
    if (l && !out.includes(l)) out.push(l);
  }
  return out;
}

/** `reconcileProjectLine` (wizi.js 2146): once the Principal line lists several principals a single `Project:` line would be wrong: drop it. */
export function reconcileProjectLine(finding: LegacyFinding): void {
  if (!Array.isArray(finding.technical)) return;
  const pi = finding.technical.findIndex((l) => typeof l === 'string' && l.startsWith('Principal:'));
  if (pi < 0) return;
  const line = finding.technical[pi] ?? '';
  if (getFullResources(finding).length <= 1 && !/ועוד\s+\d+/.test(line)) return;
  finding.technical = finding.technical.filter((l) => !(typeof l === 'string' && /^Project:/.test(l)));
}

/* ------------------------------------------------------------------ SECR paths (wizi.js 1928-1958) */

export function getSecrPaths(finding: LegacyFinding): string[] {
  const paths: string[] = [];
  for (const line of finding.technical ?? []) {
    if (line.startsWith('Affected Paths')) {
      const ci = line.indexOf(':');
      if (ci >= 0)
        for (const p0 of line.substring(ci + 1).split(',')) {
          const p = p0.trim();
          if (p) paths.push(p);
        }
    } else if (line.startsWith('Path:')) {
      const p = line.substring(5).trim();
      if (p) paths.push(p);
    }
  }
  return paths;
}

export function writeSecrPaths(finding: LegacyFinding, paths: readonly string[]): void {
  const idx = finding.technical.findIndex((l) => l.startsWith('Path:') || l.startsWith('Affected Paths'));
  const text = paths.length > 1 ? 'Affected Paths (' + paths.length + '): ' + paths.join(', ') : paths.length === 1 ? 'Path: ' + paths[0] : null;
  if (text) {
    if (idx >= 0) finding.technical[idx] = text;
    else finding.technical.push(text);
  }
}

/* ------------------------------------------------------------------ Wiz portal references (wizi.js 4431-4491) */

/**
 * `externalIdsByName`: the subscription external id of each NAME. Legacy read the whole subscription list of the page and the autocomplete pick; the pure
 * library only knows what the server resolved for the subscription text (`ctx.resolved`: `names` / `externalIds`, parallel when both lists are as long as
 * each other, which includes the one picked subscription). Never guessed: a name that cannot be paired gets no id.
 */
export function externalIdsByName(names: readonly string[], ctx: BuildContext): string[] {
  const ids: string[] = [];
  const r = ctx.resolved;
  if (!r || r.names.length === 0 || r.names.length !== r.externalIds.length) return ids;
  for (const name of names) {
    const i = r.names.indexOf(name);
    const id = i >= 0 ? r.externalIds[i] : undefined;
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * `resolveAccountIds`: the cloud account external ids behind a Reference link, per subscription name of the finding: 1. the ids the nodes carry themselves
 * (deduplicated); 2. for a name no node gave an id for: what the server resolved for it. Nothing else is ever added.
 */
export function resolveAccountIds(queryType: WizQueryTypeId, nodes: readonly WizNode[], subscriptionNames: readonly string[], ctx: BuildContext): string[] {
  const ids: string[] = [];
  const covered = new Set<string>();
  for (const a of itemAccounts(queryType, nodes)) {
    if (!ids.includes(a.id)) ids.push(a.id);
    if (a.name) covered.add(a.name);
  }
  for (const name of subscriptionNames) {
    if (!name || covered.has(name)) continue;
    const id = externalIdsByName([name], ctx)[0];
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** `attachWizRef` (wizi.js 4431): remembers the portal link as `_wizRef` (`capResourceLines` turns it into a `Reference:` line). No id found -> no link. */
export function attachWizRef(finding: LegacyFinding, queryType: WizQueryTypeId, nodes: readonly WizNode[], ctx: BuildContext, opts?: { always?: boolean; subscriptionNames?: readonly string[] }): void {
  const refCtx: { title: string; subscriptionExternalIds?: readonly string[] } = { title: finding.title };
  if (opts?.subscriptionNames) refCtx.subscriptionExternalIds = resolveAccountIds(queryType, nodes, opts.subscriptionNames, ctx);
  const ref = buildWizReference(queryType, nodes, refCtx);
  if (!ref) return;
  finding._wizRef = ref;
  if (opts?.always) finding._wizRefAlways = true;
}

/** `eolReferenceLine` (wizi.js 4487): the `Reference:` line of an EOL aggregate, `null` when no account id is known. */
export function eolReferenceLine(subscriptionNames: readonly string[], nodes: readonly WizNode[], ctx: BuildContext): string | null {
  const ids = resolveAccountIds('endOfLifeFindings', nodes, subscriptionNames, ctx);
  const url = buildWizReference('endOfLifeFindings', nodes, { subscriptionExternalIds: ids });
  return url ? 'Reference: ' + url : null;
}
