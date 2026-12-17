import type { LegacyFinding } from '../report/legacy';
import type { EolRow } from './eolRows';
import type { ImportPath, WizItem, WizNode, WizQueryTypeId, WizResolvedSubscription } from './types';

/**
 * THE CONTRACT between the pipeline (`pipeline.ts`, P1a) and the finding builders / mergers (`lib/wiz/build/*`, `merge.ts`, P1b).
 *
 * The pipeline owns ORCHESTRATION: which nodes are filtered, how they are grouped, which aggregate a group gets, what is skipped as already imported,
 * which existing finding a group merges into, the counters, and the post-processing of the created findings. A `BuildApi` owns CONSTRUCTION: given nodes
 * (already filtered, already grouped) it produces or updates ONE legacy-shaped finding (`LegacyFinding`: `technical` is a line array, severity is
 * `critical|high|medium|low|info`). The pipeline never builds a technical line; a builder never decides what is imported.
 *
 * Rules every implementation must follow:
 *  - PURE: no store, no network, no clock-dependent state beyond the arguments; no mutation of the NODES. Findings it is handed to update
 *    (`mergeIntoExisting`, `mergeEol`, `premergeSecr`) are WORKING COPIES the pipeline already cloned: mutate them in place.
 *  - The `id` of a built finding is a PROVISIONAL placeholder (the category prefix is enough): `applyImport` gives every new finding its final unique id.
 *  - Do NOT set `_ruleKey`, `_wizSourceId` or `_sourceSubscription` (the pipeline stamps them, only where the legacy path did), do not call `fillPriorityDefaults`
 *    or `capResourceLines` (post-processing of CREATED findings, in the pipeline), and do not write the Namespace line of a CONSOLIDATED new finding
 *    (`buildGroup` writes the first node's namespace like `importConfigFinding` does; the pipeline then calls `syncNamespaceLine` for the whole group).
 *    `mergeIntoExisting` DOES call `syncNamespaceLine(target, nodes, queryType, true, hadResources)` itself (it knows `hadResources`).
 *  - The Wiz portal link (`attachWizRef`, legacy 4431) is attached as `_wizRef` / `_wizRefAlways` on the finding; `capResourceLines` turns it into a `Reference:`
 *    line later. The account ids it needs come from the nodes first (`@legacy/wiz-reference` `itemAccounts`), then `ctx.resolved` (matched BY NAME to the
 *    finding's subscription names), never invented.
 *
 * What the pipeline passes is always a plain object of `WizNode`s of ONE query type, in the order the user / fetch gave them.
 */

/** What every builder may read besides the nodes (legacy: `wiziSubscriptions`, `selectedSub*`, the subscription field). */
export interface BuildContext {
  path: ImportPath;
  /** The subscription field text, trimmed (may be ''). */
  subscription: string;
  /** What the server resolved for that text (names matched to account ids for the Reference link), null before any fetch. */
  resolved: WizResolvedSubscription | null;
}

/** The result of an EOL aggregation: the combined finding plus the pieces `mergeEol` needs to fold it into an existing "End of Life" finding. */
export interface EolAggregate {
  /** A complete finding, title `רכיבים בסוף חיים (End of Life)` (legacy 1250 / 3865), category `EOLM`. */
  finding: LegacyFinding;
  /** One row per component and version (what `_eolRows` holds), in report order. */
  rows: EolRow[];
  /** The subscription names (deduplicated, in node order). */
  subscriptions: string[];
}

export interface BuildApi {
  /**
   * ONE node -> ONE finding: the legacy `importIssueFinding` / `importConfigFinding` / `importVulnFinding` / `importHostConfigFinding` / `importMalwareFinding` /
   * `importDataFinding` / `importSecretFinding` / `importExcessiveAccessFinding` / `importNetworkExposureFinding` / `importInventoryFinding` /
   * `importEndOfLifeFinding` / `importSscFinding` (wizi.js 2583-3237), dispatched by `queryType`. Used by the by-ID path directly and by `buildGroup`.
   */
  buildSingle(queryType: WizQueryTypeId, node: WizNode, ctx: BuildContext): LegacyFinding;

  /**
   * A rule-id group (same rule, one or more nodes) -> ONE new finding. = `buildSingle(first)` + `owner` = the subscription names of all nodes + the consolidation
   * block when there are several nodes: Wiz reference (SECR always), resource line of all nodes (`itemListedResourceName`), the Subscription line, the SECR paths
   * and ` — N מופעים זוהו` (wizi.js 1463-1601 query path, 4301-4388 bulk). P1b correction: the two are identical EXCEPT that `Affected Packages` / `Versions` and
   * the VULN instance count (` — N מופעים זוהו` on the impact) exist only in the QUERY path (`ctx.path === 'query'`); the legacy bulk block has no such step.
   * Does not stamp ids and does not sync the Namespace line (see the rules above).
   */
  buildGroup(queryType: WizQueryTypeId, nodes: readonly WizNode[], ctx: BuildContext): LegacyFinding;

  /**
   * More than 5 `vulnerabilityFindings` nodes -> ONE finding "Multiple vulnerabilities with high and above severity" (wizi.js 1159-1210 query, 3915-3985 bulk;
   * `_wizRefAlways` set). The pipeline has already removed the duplicates of the bulk path, so `nodes` are all new.
   */
  aggregateVuln(nodes: readonly WizNode[], ctx: BuildContext): LegacyFinding;

  /**
   * `endOfLifeFindings` (query: only those; bulk: plus `inventoryFindings`) -> ONE finding (wizi.js 1214-1277 query, 3813-3906 bulk). `items` carry their own
   * query type because the technical line of an inventory node differs. Includes the `Reference:` line (`eolReferenceLine`, legacy 4487).
   */
  aggregateEol(items: readonly WizItem[], ctx: BuildContext): EolAggregate;

  /**
   * BULK ONLY: an "End of Life" finding already exists (matched by title): add the aggregate's `techLines` that are not in it yet, union the owner's
   * subscription names (wizi.js 3868-3878). Mutates `target`.
   */
  mergeEol(target: LegacyFinding, aggregate: EolAggregate, ctx: BuildContext): void;

  /**
   * BULK ONLY: two or more VPC firewall CSPM nodes (`isVpcFirewallItem`) on the SAME resource -> ONE finding "VPC firewall rules should restrict MULTIPLE
   * accesses" (wizi.js 4001-4067). A single VPC node goes the normal rule-id way (the pipeline decides).
   */
  aggregateVpcFirewall(nodes: readonly WizNode[], ctx: BuildContext): LegacyFinding;

  /**
   * `malwareFindings` nodes of the SAME malware name -> ONE finding listing every host and file path "Host-A,[/a,/b],Host-B,/c" (wizi.js 4083-4172).
   * Decision D4: the manual query path routes malware here as well (legacy built an issue-shaped finding there).
   */
  aggregateMalware(nodes: readonly WizNode[], ctx: BuildContext): LegacyFinding;

  /**
   * The SECR pre-merge (wizi.js 1301-1319 query, 3784-3802 bulk): `findings` are the working copies of the EXISTING findings whose category is `SECR`, in report
   * order. Findings that share a lower-cased title are folded into the first of them (their paths unioned, `getSecrPaths` / `writeSecrPaths`, legacy 1928-1958).
   * Mutates the kept ones in place and returns the indexes (ascending, into `findings`) of the findings that were consumed.
   */
  premergeSecr(findings: LegacyFinding[]): number[];

  /**
   * A group whose first node's title matches an existing finding (or one this import already created): the nodes' resources, owner / Subscription line, SECR
   * paths and Reference join that finding instead of a new one (wizi.js 1338-1445 query, 4200-4298 bulk; includes `capResourceLine`, `reconcileProjectLine`,
   * `mergeSecretReference` and `syncNamespaceLine(..., true, ...)`). Mutates `target`.
   */
  mergeIntoExisting(target: LegacyFinding, queryType: WizQueryTypeId, nodes: readonly WizNode[], ctx: BuildContext): void;
}
