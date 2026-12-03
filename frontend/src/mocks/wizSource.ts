import type { WizAccount, WizBulkSingleResult, WizFindByIdInput, WizFindByIdResult, WizIgnoreInput, WizIgnoreResult, WizIssuesInput, WizScopeInput, WizStatus } from '../api/domain';
import { ApiError } from '../api/errors';
import type { WizSource } from '../data/wiz';
import { WIZ_QUERY_TYPES } from '../lib/wiz/registry';
import type { WizNode, WizQueryTypeId } from '../lib/wiz/types';
import { WIZ_PROJECTS, bulkRowsFor, lookupWizId, queryWizRows, resolveScope, type WizProject, type WizScope } from './ext-import-export';
import { rowToNode } from './wizRawNodes';

/**
 * MOCK implementation of the Wiz data source. It serves SYNTHETIC RAW Wiz nodes derived from the fixture result rows (`ext-import-export` `WizRow`, through
 * `rowToNode`), in the shape of the real responses, so mock mode and live mode feed the same import pipeline (`lib/wiz`: classify, rowView, runImport).
 * Deterministic, no network, no clock. The mock-only design hooks (`?wiz=` connection states, `?fetch=` outcome) are NOT here: they live in the screen
 * (`screens/report/_parts-import/mockHooks.ts`, `connection.ts`), because they depend on the URL.
 *
 * What it imitates of the route: severity / status lists narrow the nodes (CSPM reads `result`), a subscription text that matches no account is
 * `unresolvedScope`, the bulk stage applies the fixed server-side filter, find-by-id matches a node id, short id or rule id first and free text second
 * (one query type answers, paged), and ignore answers like the route (network exposures not supported, malware a 400).
 */

/** The mock cloud accounts: the demo project list (`WIZ_PROJECTS`), in the shape of `GET /api/wizi/subscriptions`. */
export const MOCK_WIZ_ACCOUNTS: readonly WizAccount[] = WIZ_PROJECTS.map((p) => {
  const parts = p.detail.split(' · ');
  return { id: p.id, name: p.name, cloudProvider: parts[1] ?? '', externalId: parts[0] ?? '' };
}).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id));
export const MOCK_WIZ_STATUS: WizStatus = { kind: 'connected', totalIssues: 42 };

/** The fixture project of a pick (the mock rows carry the project NAME as their subscription). */
const projectOf = (pick: WizScopeInput['pick']): WizProject | null => (pick ? (WIZ_PROJECTS.find((p) => p.id === pick.id) ?? null) : null);

/** The wire scope as the fixture helpers know it (typed text + the picked project, only while the text still equals the picked name). */
function legacyScope(scope: WizScopeInput | null | undefined): WizScope | null {
  const name = scope?.subscription ?? '';
  if (name.trim() === '') return null;
  return { name, pick: projectOf(scope?.pick) };
}

const bad = (message: string): ApiError => new ApiError({ status: 400, kind: 'validation', message });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The query types find-by-id searches (the registry order). */
const BY_ID_TYPES = WIZ_QUERY_TYPES.filter((t) => t.findById).map((t) => t.id);

export const mockWizSource: WizSource = {
  status: () => Promise.resolve(MOCK_WIZ_STATUS),
  subscriptions: () => Promise.resolve(MOCK_WIZ_ACCOUNTS.map((a) => ({ ...a }))),
  issues: (input: WizIssuesInput) => {
    const scope = legacyScope(input.scope);
    const rows = queryWizRows({ typeId: input.queryType, severities: input.severity ?? [], statuses: input.status ?? [], scope });
    const nodes: WizNode[] = rows.map(rowToNode);
    return Promise.resolve({ queryType: input.queryType, nodes, totalCount: nodes.length, hasNextPage: false, unresolvedScope: resolveScope(scope).state === 'unresolved' });
  },
  bulkSingle: (input): Promise<WizBulkSingleResult> => {
    const scope = legacyScope(input.scope);
    if (!scope) return Promise.reject(bad('subscription is required'));
    const nodes: WizNode[] = bulkRowsFor(input.queryType, scope).map(rowToNode);
    const { state, subscriptions } = resolveScope(scope);
    const accounts = MOCK_WIZ_ACCOUNTS.filter((a) => subscriptions?.has(a.name) === true);
    const resolved = { ids: accounts.map((a) => a.id), externalIds: accounts.map((a) => a.externalId), names: accounts.map((a) => a.name) };
    return Promise.resolve({ queryType: input.queryType, nodes, totalCount: nodes.length, resolved, unresolvedScope: state === 'unresolved' });
  },
  findById: (input: WizFindByIdInput): Promise<WizFindByIdResult> => {
    if (input.id.trim() === '') return Promise.reject(bad('No finding ID provided'));
    const found = lookupWizId(input.id, legacyScope(input.scope));
    if (found.kind === 'not-found') return Promise.resolve({ kind: 'not-found' });
    // One query type answers, paged like the route (`pageSize` default 5, `page` 0-based). The real route answers with the FIRST type of its list that has hits; the
    // mock answers with the type that has the MOST (ties: the registry order), so a rule id that matches many findings shows the paging.
    const count = (id: WizQueryTypeId): number => found.rows.filter((r) => r.typeId === id).length;
    const queryType: WizQueryTypeId = BY_ID_TYPES.reduce<WizQueryTypeId>((best, id) => (count(id) > count(best) ? id : best), BY_ID_TYPES[0] ?? 'issues');
    const hits = found.rows.filter((r) => r.typeId === queryType);
    const pageSize = Math.min(input.pageSize ?? 5, 500);
    const page = input.page ?? 0;
    const start = page * pageSize;
    const nodes: WizNode[] = hits.slice(start, start + pageSize).map(rowToNode);
    if (nodes.length === 0) return Promise.resolve({ kind: 'not-found' });
    return Promise.resolve({ kind: 'found', queryType, nodes, total: hits.length, page, pageSize, hasMore: start + pageSize < hits.length });
  },
  ignore: (input: WizIgnoreInput): Promise<WizIgnoreResult> => {
    if (!UUID.test(input.issueId.trim())) return Promise.reject(bad('issueId must be a valid UUID'));
    if (input.queryType === 'malwareFindings') return Promise.reject(bad(`Unknown queryType: ${input.queryType}`));
    if (input.queryType === 'networkExposures') return Promise.resolve({ kind: 'not-supported' });
    return Promise.resolve({ kind: 'ignored', issueId: input.issueId.trim() });
  },
};
