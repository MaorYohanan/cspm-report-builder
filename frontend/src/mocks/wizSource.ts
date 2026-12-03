import type { WizAccount, WizBulkSingleResult, WizFindByIdInput, WizFindByIdResult, WizIgnoreInput, WizIgnoreResult, WizIssuesInput, WizStatus } from '../api/domain';
import { adaptWizSubscriptions } from '../api/adapters';
import { ApiError } from '../api/errors';
import type { WizSource } from '../data/wiz';
import type { WizNode, WizQueryTypeId } from '../lib/wiz/types';
import issuesIssues from '../api/__fixtures__/wiz.issues.issues.json';
import issuesConfig from '../api/__fixtures__/wiz.issues.configurationFindings.json';
import issuesVuln from '../api/__fixtures__/wiz.issues.vulnerabilityFindings.json';
import issuesHost from '../api/__fixtures__/wiz.issues.hostConfigurationRuleAssessments.json';
import issuesData from '../api/__fixtures__/wiz.issues.dataFindingsV2.json';
import issuesSecret from '../api/__fixtures__/wiz.issues.secretInstances.json';
import issuesEapm from '../api/__fixtures__/wiz.issues.excessiveAccessFindings.json';
import issuesNexp from '../api/__fixtures__/wiz.issues.networkExposures.json';
import issuesInventory from '../api/__fixtures__/wiz.issues.inventoryFindings.json';
import issuesEol from '../api/__fixtures__/wiz.issues.endOfLifeFindings.json';
import issuesSsc from '../api/__fixtures__/wiz.issues.softwareSupplyChainFindings.json';
import issuesMalware from '../api/__fixtures__/wiz.issues.malwareFindings.json';
import subscriptionsFixture from '../api/__fixtures__/wiz.subscriptions.json';

/**
 * MOCK implementation of the Wiz data source (Phase 6 Foundation). It serves the SAME synthetic RAW nodes as the `wiz.*` contract fixtures
 * (`frontend/scripts/wiz_fixture_synth.py`, field lists = backend/graphql/queries.py), so mock mode and live mode feed the same import pipeline with the same node
 * shape. Deterministic, no network, no clock. A later package grows it (the `?fetch=` / `?bulk=` / `?wiz=` design hooks); the contract is only this interface.
 *
 * What it imitates of the route: severity / status lists narrow the nodes (CSPM reads `result`), a subscription text that matches no fixture account is
 * `unresolvedScope`, find-by-id matches a node id or a native rule id, and ignore answers like the route (network exposures not supported, malware a 400).
 */
const PAGES: Readonly<Record<WizQueryTypeId, WizNode[]>> = {
  issues: issuesIssues.body.issues.nodes as WizNode[],
  configurationFindings: issuesConfig.body.configurationFindings.nodes as WizNode[],
  vulnerabilityFindings: issuesVuln.body.vulnerabilityFindings.nodes as WizNode[],
  hostConfigurationRuleAssessments: issuesHost.body.hostConfigurationRuleAssessments.nodes as WizNode[],
  dataFindingsV2: issuesData.body.dataFindingsV2.nodes as WizNode[],
  secretInstances: issuesSecret.body.secretInstances.nodes as WizNode[],
  excessiveAccessFindings: issuesEapm.body.excessiveAccessFindings.nodes as WizNode[],
  networkExposures: issuesNexp.body.networkExposures.nodes as WizNode[],
  inventoryFindings: issuesInventory.body.inventoryFindings.nodes as WizNode[],
  endOfLifeFindings: issuesEol.body.endOfLifeFindings.nodes as WizNode[],
  softwareSupplyChainFindings: issuesSsc.body.softwareSupplyChainFindings.nodes as WizNode[],
  malwareFindings: issuesMalware.body.malwareFindings.nodes as WizNode[],
};

export const MOCK_WIZ_ACCOUNTS: readonly WizAccount[] = adaptWizSubscriptions(subscriptionsFixture.body);
export const MOCK_WIZ_STATUS: WizStatus = { kind: 'connected', totalIssues: 42 };

const clone = (nodes: readonly WizNode[]): WizNode[] => nodes.map((n) => structuredClone(n));

const ids = (node: WizNode): string[] => {
  const rule = (node.rule ?? {}) as { id?: unknown; shortId?: unknown };
  const sources = (Array.isArray(node.sourceRules) ? node.sourceRules : []) as Array<{ id?: unknown }>;
  return [node.id, rule.id, rule.shortId, ...sources.map((r) => r.id)].filter((v): v is string => typeof v === 'string');
};

/** Does the typed subscription text match a fixture account (case-insensitive substring of name or external id)? Blank = no scope. */
const resolves = (text: string): boolean => {
  const q = text.trim().toLowerCase();
  return q === '' || MOCK_WIZ_ACCOUNTS.some((a) => a.name.toLowerCase().includes(q) || a.externalId.toLowerCase().includes(q));
};

function narrow(queryType: WizQueryTypeId, input: Pick<WizIssuesInput, 'severity' | 'status'>): WizNode[] {
  const severity = new Set(input.severity ?? []);
  const status = new Set(input.status ?? []);
  return clone(PAGES[queryType]).filter((n) => {
    if (severity.size > 0 && typeof n.severity === 'string' && !severity.has(n.severity)) return false;
    const value = queryType === 'configurationFindings' ? n.result : n.status;
    return !(status.size > 0 && typeof value === 'string' && !status.has(value));
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string): ApiError => new ApiError({ status: 400, kind: 'validation', message });

export const mockWizSource: WizSource = {
  status: () => Promise.resolve(MOCK_WIZ_STATUS),
  subscriptions: () => Promise.resolve(MOCK_WIZ_ACCOUNTS.map((a) => ({ ...a }))),
  issues: (input) => {
    const nodes = narrow(input.queryType, input);
    return Promise.resolve({ queryType: input.queryType, nodes, totalCount: nodes.length, hasNextPage: false, unresolvedScope: !resolves(input.scope?.subscription ?? '') });
  },
  bulkSingle: (input): Promise<WizBulkSingleResult> => {
    const text = input.scope.subscription.trim();
    if (!text) return Promise.reject(bad('subscription is required'));
    const account = input.scope.pick ?? MOCK_WIZ_ACCOUNTS.find((a) => a.name.toLowerCase() === text.toLowerCase());
    const nodes = clone(PAGES[input.queryType]);
    const resolved = account ? { ids: [account.id], externalIds: [account.externalId], names: [account.name] } : { ids: [], externalIds: [], names: [] };
    return Promise.resolve({ queryType: input.queryType, nodes, totalCount: nodes.length, resolved, unresolvedScope: !account });
  },
  findById: (input: WizFindByIdInput): Promise<WizFindByIdResult> => {
    const id = input.id.trim();
    if (!id) return Promise.reject(bad('No finding ID provided'));
    for (const [queryType, nodes] of Object.entries(PAGES) as Array<[WizQueryTypeId, WizNode[]]>) {
      const hits = nodes.filter((n) => ids(n).includes(id));
      if (hits.length === 0) continue;
      const pageSize = Math.min(input.pageSize ?? 5, 500);
      const page = input.page ?? 0;
      const start = page * pageSize;
      return Promise.resolve({ kind: 'found', queryType, nodes: clone(hits.slice(start, start + pageSize)), total: hits.length, page, pageSize, hasMore: start + pageSize < hits.length });
    }
    return Promise.resolve({ kind: 'not-found' });
  },
  ignore: (input: WizIgnoreInput): Promise<WizIgnoreResult> => {
    if (!UUID.test(input.issueId.trim())) return Promise.reject(bad('issueId must be a valid UUID'));
    if (input.queryType === 'malwareFindings') return Promise.reject(bad(`Unknown queryType: ${input.queryType}`));
    if (input.queryType === 'networkExposures') return Promise.resolve({ kind: 'not-supported' });
    return Promise.resolve({ kind: 'ignored', issueId: input.issueId.trim() });
  },
};
