import type { LegacyFinding } from '../report/legacy';

/**
 * Pure contracts of the Wiz import (Phase 6, plan section D). NO React, NO `mocks/`, `api/`, `data/`, `screens/` imports
 * (ESLint-enforced like `lib/report`): everything the pipeline, the data layer and the screens share is a plain type here.
 *
 * STABLE CONTRACT: packages P1a / P1b (pipeline), P2 / P3 / P4 (screens) and P5 (import flow) build in parallel on these names.
 * Do not change a shape without telling the Foundation owner.
 */

/* ------------------------------------------------------------------ the 12 Wiz query types */
/** `QUERY_TYPE_MAP` of backend/graphql/queries.py (the order of the legacy manual dropdown, malware last). */
export const WIZ_QUERY_TYPE_IDS = [
  'issues',
  'configurationFindings',
  'vulnerabilityFindings',
  'hostConfigurationRuleAssessments',
  'dataFindingsV2',
  'secretInstances',
  'excessiveAccessFindings',
  'networkExposures',
  'inventoryFindings',
  'endOfLifeFindings',
  'softwareSupplyChainFindings',
  'malwareFindings',
] as const;
export type WizQueryTypeId = (typeof WIZ_QUERY_TYPE_IDS)[number];

/** Text that exists in both UI languages (the registry labels). */
export interface WizL10n {
  he: string;
  en: string;
}

/** The finding categories an import produces (`_QUERY_TYPE_TO_CAT`; the same list as `mocks/types` `Category` and the backend `_VALID_CATEGORIES`). */
export type WizCategory = 'CSPM' | 'EAPM' | 'VULN' | 'NEXP' | 'SECR' | 'HSPM' | 'KSPM' | 'DSPM' | 'EOLM';
export type WizSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface WizQueryType {
  id: WizQueryTypeId;
  label: WizL10n;
  /** Category prefix findings of this type get (EAPM for excessiveAccessFindings ...). `issues` resolves per finding. */
  category: WizCategory;
  /** Capability flags: one registry drives every selector (manual, bulk, pipeline, by-id, ignore-in-Wiz, path filter). */
  availableInManual: boolean;
  availableInBulk: boolean;
  pipeline: boolean;
  findById: boolean;
  ignoreInWiz: boolean;
  supportsPath: boolean;
}

/* ------------------------------------------------------------------ raw nodes and items */
/**
 * A RAW node exactly as the backend relays it from Wiz (shape per type: `lib/wiz/nodes.ts`, field lists = backend/graphql/queries.py).
 * Wiz sends `null` for many fields: read through the extractors, never assume a field.
 */
export type WizNode = { id?: string | null } & { [field: string]: unknown };

/** One raw node and the query type it came from (the `qt` every legacy helper takes). */
export interface WizItem {
  queryType: WizQueryTypeId;
  node: WizNode;
}

/** The three legacy import paths do not behave alike (plan section C). */
export type ImportPath = 'query' | 'bulk' | 'by-id';

/* ------------------------------------------------------------------ rules (what the matcher reads; the screens convert the API-layer `FilterRuleLive` with `toWizRule`) */
export type WizRuleType = 'title' | 'category' | 'path' | 'title_resource' | 'title_path' | 'title_namespace';
export type WizRuleOperator = 'startsWith' | 'contains' | 'regex';

/**
 * The part of an exclude rule the matcher reads. `api/domain.ts` `FilterRuleLive` is NOT assignable to it (the UI keeps the stored type names such as `title+path`, the
 * library the API field names such as `title_path`): `screens/report/_parts-import/rules.ts` `toWizRule` is the one converter (the pure library must not import the API layer).
 * A pair rule carries its first pattern in `pattern` and the second in `path` | `resource` | `namespace`.
 */
export interface WizRuleInput {
  id?: string;
  type: WizRuleType;
  operator: WizRuleOperator;
  pattern: string;
  path?: string | undefined;
  resource?: string | undefined;
  namespace?: string | undefined;
  /** A multi-value pair rule: every second value with its own method (any may match). Absent = the single `path | resource | namespace` text on the rule's own method. */
  seconds?: ReadonlyArray<{ operator: WizRuleOperator; value: string }> | undefined;
  active: boolean;
  malformed?: boolean | undefined;
}

/** Why a raw node is kept out of an import. */
export type WizExclusion = 'builtin' | 'rule';

/* ------------------------------------------------------------------ subscription scope */
/** What the server resolved for the subscription text (`resolvedSubscription` of bulk-fetch-single). Empty `ids` and `externalIds` = nothing found. */
export interface WizResolvedSubscription {
  ids: string[];
  externalIds: string[];
  names: string[];
}

/* ------------------------------------------------------------------ the import pipeline contract */
/** An existing finding of the working report as the pipeline sees it: its client `uid` and the legacy-shaped object (with `_wizSourceId`). */
export interface ExistingFinding {
  uid: string;
  legacy: LegacyFinding;
}

export interface ImportInput {
  path: ImportPath;
  /** The rows the user chose (query / by-id) or every fetched node (bulk: the filter runs at import). */
  items: readonly WizItem[];
  existing: readonly ExistingFinding[];
  /** ACTIVE user rules (the caller refuses to import when the rules fetch failed: decision D1). */
  rules: readonly WizRuleInput[];
  /** The subscription field text (the `Subscription:` line and `_sourceSubscription` fall back to it). */
  subscription: string;
  resolved: WizResolvedSubscription | null;
  /** Query path: the fetch was complete (no next page): the stale-memory guard. Bulk: see `failedTypes`. */
  complete: boolean;
  /** Bulk: the types whose stage failed or never ran (they count as incomplete for the stale guard). */
  failedTypes?: readonly WizQueryTypeId[];
  /**
   * P1a addition (additive, optional): EVERY node the fetch returned, not only the chosen ones. Legacy memory carry-forward counts all fetched nodes as "seen"
   * (`wiziIssues` / `state.bulkImportResults`), so a remembered entry whose node was fetched but not selected is not called stale. Default: `items`.
   */
  seen?: readonly WizItem[];
  /**
   * Additive and OFF by default (the golden tests do not set it; the app does): every CREATED finding of a bulk / query import ends with the subscription it was
   * imported for. A technical-details `Subscription:` line is added when no `Subscription(s):` / `Account:` line exists, and the owner becomes the subscription
   * when it is empty or is only a resource name (network exposure, secrets). User request 2026-12-07 (item a).
   */
  ensureSubscription?: boolean;
}

export interface ImportCounts {
  /** New findings created. */
  imported: number;
  /** Several nodes folded into one new finding (aggregates, rule-id groups). */
  consolidated: number;
  /** Existing findings that received the new resources. */
  updated: number;
  /** Nodes skipped as already imported (source id / title). */
  skipped: number;
  /** Nodes kept out by the built-in filter and by user rules (the toast "N filtered"). */
  filteredBuiltin: number;
  filteredRule: number;
}

/** An existing finding changed by a merge: the COMPLETE legacy-shaped finding (the store keeps the uid). */
export interface ImportUpdate {
  uid: string;
  finding: Record<string, unknown>;
}

/**
 * What an import does to the working report, committed by ONE `applyImport` (`data/report/store.ts`): one `mutate`, one rev bump,
 * one autosave. `runImport` (lib/wiz/pipeline.ts, P1a/P1b) returns it; the flow hook (P5) adds `replaceAll` for "start fresh".
 */
export interface ImportPlan {
  path: ImportPath;
  /** "Start fresh": drop every existing finding first (a `backup_prev` copy is taken at commit time; undo = the backup). */
  replaceAll: boolean;
  /** New findings, legacy-shaped (the store normalises them, gives uids and makes ids unique). Appended at the end, in order. */
  created: Array<Record<string, unknown>>;
  /** Existing findings changed by a merge (same uid, new content). Ignored when `replaceAll`. */
  updates: ImportUpdate[];
  /** Existing findings consumed by a merge (the SECR pre-merge). Ignored when `replaceAll`. */
  removedUids: string[];
  counts: ImportCounts;
  /** Every raw node this run saw (memory carry-forward: unmatched entries are computed from them). */
  seenNodes: WizItem[];
}

export const EMPTY_IMPORT_COUNTS: ImportCounts = { imported: 0, consolidated: 0, updated: 0, skipped: 0, filteredBuiltin: 0, filteredRule: 0 };

/* ------------------------------------------------------------------ what a table row shows */
/** One type-specific fact of a row (the "detail line"); the screen translates the key. */
export type WizDetailKey = 'cvss' | 'exploit' | 'fix' | 'fixedVersion' | 'package' | 'region' | 'cloud' | 'result' | 'principal' | 'remediation' | 'portRange' | 'eolDate' | 'classifier' | 'path';
export interface WizDetail {
  key: WizDetailKey;
  value: string;
}

/**
 * A result-table row derived from a RAW item (P4 `rows.ts`; the mock `WizRow` is its fixture-era twin). Everything is read from the node,
 * nothing is invented: a field the node lacks is `''` / undefined.
 */
export interface WizRowView {
  /** Wiz node id = the `_wizSourceId` of the finding it becomes. Unique within a fetch. */
  id: string;
  typeId: WizQueryTypeId;
  title: string;
  severity: WizSeverity;
  /** Wiz status; CSPM rows have `result` instead (and may have no status). */
  status: string;
  result?: string | undefined;
  /** Category the finding gets at import (`issues` resolves per node). */
  category: WizCategory;
  resource: string;
  subscription: string;
  path?: string | undefined;
  namespace?: string | undefined;
  principal?: string | undefined;
  remediation?: string | undefined;
  /** Native rule / control id (by-id mode matches it too). */
  ruleId: string;
  /** ISO instant, or '' when the node has no date. */
  createdAt: string;
  details: WizDetail[];
  /** Set by `classify()` (lib/wiz/filters.ts) with the active rules: an excluded row is flagged and unselectable in every path (decision D2). */
  exclusion: WizExclusion | null;
  /** The raw node the row was derived from (what the import consumes). */
  item: WizItem;
}
