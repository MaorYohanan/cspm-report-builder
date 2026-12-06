/**
 * Ambient typing for the legacy pure modules imported through the `@legacy` alias (vite.config.ts: `@legacy` -> ../static/js/src).
 * One `declare module` per legacy file we use; keep the shapes MINIMAL (only what the SPA calls). The legacy files stay read-only.
 * The smart-template modules (template-fill extractors, secret-fill, config-fill, vpc-fill, apply-templates) are typed in `templates.d.ts`;
 * `declare module` blocks of the SAME file merge, so `template-fill` below only adds what the Wiz import needs.
 *
 * Phase 6 (Wiz import, plan A2): pod-namespace, builtin-exclude, wiz-reference, resource-cap, report-technical, linkify, new-findings, priority-defaults
 * (completed) and the `template-fill` helpers of the built-in filter. `exclude_rules.js` is NOT importable (it needs core.js / findings.js / i18n.js) and is ported.
 */

declare module '@legacy/priority-defaults.js' {
  export const SEVERITY_PRIORITY_MAP: Readonly<Record<string, string>>;
  export function defaultPriorityForSeverity(sev: unknown): string;
  export function hasPriority(priority: unknown): boolean;
  /** Fills a MISSING priority from the severity (never overwrites). Mutates and returns the finding. */
  export function applyPriorityDefault<T extends { priority?: unknown; severity?: unknown }>(finding: T): T;
  /** `applyPriorityDefault` over a list; returns how many findings received a default. */
  export function fillPriorityDefaults(findings: ReadonlyArray<{ priority?: unknown; severity?: unknown }> | null | undefined): number;
  /** After a severity edit: the priority follows only when empty or still the OLD default. True when it changed. */
  export function followSeverityChange(finding: { priority?: unknown; severity?: unknown }, oldSeverity: unknown): boolean;
}

declare module '@legacy/template-fill.js' {
  /** First `Key: value` line of a technical list (or text) matching `key`, trimmed; null when none. */
  export function techValue(technical: string | readonly string[] | null | undefined, key: string): string | null;
  export function toText(value: unknown): string;
  /** Google's default service accounts (`-compute@developer`, `@cloudservices`, `@cloudbuild`, `@appspot` .gserviceaccount.com). ONE definition, shared with the built-in import filter. */
  export const GOOGLE_DEFAULT_SA_RE: RegExp;
  export function isGoogleDefaultSa(email: unknown): boolean;
  /** `{email, project}` of a bare email or `projects/<p>/serviceAccounts/<email>` (project null for a bare email or the `-` wildcard), else null. */
  export function splitServiceAccountName(name: unknown): { email: string; project: string | null } | null;
}

declare module '@legacy/builtin-exclude.js' {
  /** A raw Wiz node (`WizNode` of lib/wiz/types.ts is assignable). */
  type WizNode = { [field: string]: unknown };
  /** The principal name of a raw excessiveAccessFindings node (`principal.graphEntity.name`), '' when absent. */
  export function eapmPrincipalName(item: WizNode | null | undefined): string;
  /** A raw EAPM node of an UNUSED Google default service account (`remediationType` DELETE_PRINCIPAL). False for every other query type. */
  export function isUnusedGoogleDefaultSaNode(item: WizNode | null | undefined, queryType: string): boolean;
  /** Every built-in import filter in one call (both import paths use it). */
  export function isBuiltInExcluded(item: WizNode | null | undefined, queryType: string): boolean;
}

declare module '@legacy/pod-namespace.js' {
  /** The legacy finding the helpers read and write IN PLACE: `technical` is a line array, the `_` fields are the legacy bookkeeping (`LegacyFinding` of lib/report/legacy.ts is assignable). */
  interface LegacyTechnicalFinding {
    technical: string[];
    /** Full resource list behind the capped `Resource:` line (set when more than `RESOURCE_CAP`). */
    _resources?: string[];
    /** A Wiz portal link attached at import time; `capResourceLines` turns it into a `Reference:` line and deletes both. */
    _wizRef?: string;
    _wizRefAlways?: boolean;
    [field: string]: unknown;
  }
  /** A raw Wiz node (`WizNode` of lib/wiz/types.ts is assignable). */
  type WizNode = { [field: string]: unknown };
  export const NAMESPACE_LINE_PREFIX: string;
  /** Namespace of a POD resource `{type, nativeType, name, providerId}` (parsed from `providerId`), else null: never invented. */
  export function podNamespace(resource: unknown): string | null;
  /** Namespace of a raw node: configurationFindings (resource.providerId) or issues (entitySnapshot); null for every other type. */
  export function itemNamespace(item: WizNode | null | undefined, queryType: string): string | null;
  export function uniqueNamespaces(namespaces: ReadonlyArray<unknown> | null | undefined): string[];
  export function itemsNamespaces(items: ReadonlyArray<WizNode> | null | undefined, queryType: string): string[];
  /** `['Namespace: a, b']`, or `[]` when there is none. */
  export function namespaceTechLines(namespaces: ReadonlyArray<unknown> | null | undefined): string[];
  /** A COPY of `technical` carrying the Namespace line (replaced in place when it exists, else after `Type:`). */
  export function withNamespaceLine(technical: readonly string[] | null | undefined, namespaces: ReadonlyArray<unknown> | null | undefined): string[];
  export function findingNamespaces(finding: { technical?: unknown } | null | undefined): string[];
  /** Brings the finding's Namespace line in line with the raw nodes behind it. MUTATES `finding`. `merge` = the finding already existed; `hadResources` = it had a resource list before. */
  export function syncNamespaceLine(finding: LegacyTechnicalFinding | null | undefined, items: ReadonlyArray<WizNode>, queryType: string, merge: boolean, hadResources?: boolean): void;
}

declare module '@legacy/wiz-reference.js' {
  /** A raw Wiz node (`WizNode` of lib/wiz/types.ts is assignable). */
  type WizNode = { [field: string]: unknown };
  /** `[{id, name}]` of the cloud accounts carried by the items themselves (vulnerability / EOL / secret nodes), de-duplicated by id. */
  export function itemAccounts(queryType: string, items: ReadonlyArray<WizNode> | null | undefined): Array<{ id: string; name: string }>;
  export interface WizReferenceContext {
    subscriptionExternalIds?: readonly string[];
    subscriptionExternalId?: string;
    /** The finding title (the `issues` portal link filters by it). */
    title?: string;
  }
  /** The Wiz portal URL of an import (per query type), or null when it cannot be built honestly (no account, no rule id ...). */
  export function buildWizReference(queryType: string, items: ReadonlyArray<WizNode> | null | undefined, ctx?: WizReferenceContext): string | null;
}

declare module '@legacy/report-technical.js' {
  export const TECH_ITEM_CAP: number;
  export const TECH_TEXT_CAP: number;
  export function isReferenceLine(item: unknown): boolean;
  /** A Wiz portal link (`app.wiz.io/findings/...`, `/p/<project>/findings/...`, `/issues?...`). */
  export function isWizPortalUrl(url: unknown): boolean;
  export function hasReferenceUrl(technical: ReadonlyArray<unknown> | null | undefined): boolean;
}

declare module '@legacy/linkify.js' {
  /** The http(s) URLs of a text, in order, with trailing punctuation cut off. */
  export function findUrls(text: unknown): string[];
  export function normalizeUrl(url: unknown): string;
  export function trimUrlEnd(url: string): string;
}

declare module '@legacy/resource-cap.js' {
  /** The legacy finding the helpers read and write IN PLACE: `technical` is a line array, the `_` fields are the legacy bookkeeping (`LegacyFinding` of lib/report/legacy.ts is assignable). */
  interface LegacyTechnicalFinding {
    technical: string[];
    /** Full resource list behind the capped `Resource:` line (set when more than `RESOURCE_CAP`). */
    _resources?: string[];
    /** A Wiz portal link attached at import time; `capResourceLines` turns it into a `Reference:` line and deletes both. */
    _wizRef?: string;
    _wizRefAlways?: boolean;
    [field: string]: unknown;
  }
  /** A raw Wiz node (`WizNode` of lib/wiz/types.ts is assignable). */
  type WizNode = { [field: string]: unknown };
  /** Resource names kept in the `Resource:` line; the rest is `ועוד N...` and lives in `_resources`. */
  export const RESOURCE_CAP: number;
  /** Index of the Entity / Resource / Principal / Affected Resources line, -1 when there is none. */
  export function findResourceLineIndex(technical: readonly string[]): number;
  export function parseResourceValue(value: unknown): string[];
  export function formatResourceValue(names: readonly string[]): string;
  /** The stored `_resources` list, else the names parsed from the resource line. */
  export function getFullResources(finding: LegacyTechnicalFinding): string[];
  /** Moves every `Reference:` line to the end. MUTATES. */
  export function moveReferenceToEnd(finding: LegacyTechnicalFinding | null | undefined): void;
  /** Rewrites the resource line from `names` (default: the full list). MUTATES. */
  export function capResourceLine(finding: LegacyTechnicalFinding | null | undefined, names?: readonly string[]): void;
  /** Extends a SECR finding's own Wiz secret-findings Reference line with the new items; true when the line was rewritten. MUTATES. */
  export function mergeSecretReference(finding: LegacyTechnicalFinding | null | undefined, newItems: ReadonlyArray<WizNode>, extraAccountIds?: readonly string[]): boolean;
  /** The post-import pass over the NEW findings: cap the resource line, turn `_wizRef` into a `Reference:` line, keep it last. MUTATES. */
  export function capResourceLines(findings: ReadonlyArray<LegacyTechnicalFinding> | null | undefined): void;
}

declare module '@legacy/new-findings.js' {
  /** The finding OBJECTS that exist before an import starts (identity, not position: the SECR pre-merge splices the list). */
  export function snapshotFindings<T extends object>(findings: ReadonlyArray<T> | null | undefined): Set<T>;
  /** The findings of the list that were not in the snapshot, in list order. */
  export function newFindingsSince<T extends object>(snapshot: ReadonlySet<T>, findings: ReadonlyArray<T> | null | undefined): T[];
}

declare module '@legacy/export-sanitize.js' {
  /** COPIES of the findings without the internal temp-action / pipeline / memory bookkeeping (`_wasTempActioned`, `_sourceSubscription(s)`, `_ruleKey` ...) and the `temp_excepted` source. Never mutates. */
  export function stripInternalExportFields<T extends object>(findings: ReadonlyArray<T> | null | undefined): T[];
  /** BL-23: drops the findings dismissed with `exception.kind === 'acknowledge'` (customer-facing output only). Never mutates. */
  export function omitAcknowledgedFindings<T extends object>(findings: ReadonlyArray<T> | null | undefined): T[];
}

declare module '@legacy/regression-utils.js' {
  /** A finding excepted in the baseline (not a temporary exception) and active now, matched by trimmed lowercase title; carries `prevStatus`. */
  export function detectZombies<T extends object>(baselineFindings: ReadonlyArray<T> | null | undefined, currFindings: ReadonlyArray<T> | null | undefined): Array<T & { prevStatus: string }>;
  /** The sanitised shape POST /api/generate-regression-trend reads. */
  export function toTrendFinding(f: unknown): { title: string; severity: string; exception: { active: boolean; temp: boolean } };
}

/* Phase 7 (report HTML port, lib/report/html): the two pure legacy functions the ported builder calls unchanged. `declare module` blocks of the same file merge with the ones above. */
declare module '@legacy/linkify.js' {
  /** HTML for a piece of finding text with its links (the text is escaped first). `lang` = the language of the link NAMES ('he' default). */
  export function linkifyText(text: unknown, opts?: { mode?: 'app' | 'report'; lang?: string }): string;
}

declare module '@legacy/report-technical.js' {
  /** `<ul>` (or `opts.empty` when there are no items) for a finding's technical details in the report: 12-item cap, Reference lines never cut. */
  export function technicalListHtml(
    technical: ReadonlyArray<unknown> | null | undefined,
    opts?: { strip?: (text: string) => string; liDir?: (text: string) => string; lang?: string; empty?: string },
  ): string;
}
