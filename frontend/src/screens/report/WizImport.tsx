import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { useFilterRules } from '../../data/filterRules';
import { useWizActions, useWizSubscriptions, wizErrorMessageKey } from '../../data/wiz';
import { useI18n } from '../../i18n';
import { Skeleton } from '../../kit/data';
import { SegmentedControl } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { promptText, toast } from '../../kit/overlays';
import { canIgnoreInWiz } from '../../lib/wiz/rowView';
import type { WizResolvedSubscription, WizRowView } from '../../lib/wiz/types';
import { ReportLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { BulkMode } from './_parts-import/BulkMode';
import { ByIdMode } from './_parts-import/ByIdMode';
import { CommonBar, ConnectionBanner } from './_parts-import/CommonBar';
import { useWizConnection } from './_parts-import/connection';
import { WizContext, type WizLiveCtx } from './_parts-import/ctx';
import { EnrichmentCard, MemoryPanel, TemplateOfferDialog } from './_parts-import/ImportFlow';
import { withMockOutcomes } from './_parts-import/mockHooks';
import { useFindingsRailSections } from './_parts/useFindingsRailSections';
import { QueryMode } from './_parts-import/QueryMode';
import { rulesStateOf, toWizRule } from './_parts-import/rules';
import { scopeFromParam, type WizScope } from './_parts-import/scope';
import { Glyph } from './_parts-import/shared/icons';
import { useRetry } from './_parts-import/shared/useRetry';
import { useImportFlow } from './_parts-import/useImportFlow';

export type WizMode = 'bulk' | 'by-id' | 'query';
const MODES: readonly WizMode[] = ['bulk', 'by-id', 'query'];

function WizSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" aria-label={t('scr.state.loading')} className="flex flex-col gap-5" data-testid="state-loading">
      <Skeleton className="h-10 w-80" />
      <Skeleton className="h-24 w-full rounded-lg" />
      <div className="grid grid-cols-[minmax(0,1fr)_320px] gap-6">
        <Skeleton className="h-96 rounded-lg" />
        <Skeleton className="h-72 rounded-lg" />
      </div>
    </div>
  );
}

/**
 * Step 2 side page of the report flow: import findings from Wiz. One registry drives the three modes (bulk, by id,
 * filtered query); the modes stay mounted while hidden so switching keeps their state. Honours ?mode= and ?sub= (both data modes) and, in MOCK mode only,
 * the design hooks ?wiz= (connection state) and ?fetch=error (the first query / lookup fails).
 *
 * It provides the LIVE contract (`WizLiveCtx`, see `_parts-import/ctx.ts`) to every mode: the same screen components run on the mock source (synthetic raw nodes)
 * and on the real routes. Package S1 owns the connection, the scope, the rules gate, the query and by-id modes, ignore-in-Wiz; the bulk mode and the import flow
 * (still the fixture-era ones, bridged by `legacyBridge.ts`) are rewritten by package S2.
 */
export function WizImport() {
  const { t } = useI18n();
  const { canWrite, isEmpty } = useScreenState();
  const live = useDataMode() === 'live';
  const retry = useRetry();
  const [search, setSearch] = useSearchParams();
  const rawMode = search.get('mode');
  const mode: WizMode = MODES.find((m) => m === rawMode) ?? 'bulk';
  const connection = useWizConnection({ restored: t('scr.report-wiz-import.conn.restored') });
  const connected = connection.status === 'connected';

  // The account list (editor only; read once per session). A viewer, or a server that is not connected, never fetches it.
  const subscriptions = useWizSubscriptions({ enabled: canWrite && connected });
  const accounts = subscriptions.status === 'ready' ? (subscriptions.data ?? null) : null;

  // "New check" from Products / Overview arrives with ?sub=<account id, name or external id>: a known account becomes a picked scope, anything else stays free text.
  const subParam = search.get('sub');
  const [scope, setScopeState] = useState<WizScope | null>(() => scopeFromParam(subParam, accounts));
  const [subMatched, setSubMatched] = useState(accounts !== null);
  const [resolved, setResolvedState] = useState<WizResolvedSubscription | null>(null);
  if (!subMatched && accounts !== null) {
    // The list arrived after the first render (live): match the link's text against it, unless the user has already typed something else.
    setSubMatched(true);
    if (scope !== null && scope.pick === null && scope.subscription === subParam?.trim()) setScopeState(scopeFromParam(subParam, accounts));
  }
  const setScope = useCallback((next: WizScope | null) => {
    setScopeState(next);
    setResolvedState(null); // what the server resolved belonged to the previous text
  }, []);

  const [imported, setImported] = useState<ReadonlySet<string>>(new Set());
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());

  // The rules the filters use. Decision D1: while they load or failed to load, query and bulk import are blocked (the modes read `rules.status`).
  const rulesData = useFilterRules();
  const wizRules = useMemo(() => rulesData.data?.map(toWizRule), [rulesData.data]);
  const rules = rulesStateOf(wizRules, rulesData.status, rulesData.refetch);

  const { actions: liveActions } = useWizActions();
  const fetchHook = search.get('fetch');
  const actions = useMemo(() => (live ? liveActions : withMockOutcomes(liveActions, fetchHook)), [live, liveActions, fetchHook]);

  const railSections = useFindingsRailSections();
  const flow = useImportFlow({ onImported: (rows) => setImported((prev) => new Set([...prev, ...rows.map((r) => r.id)])) });

  const ignoreRow = async (row: WizRowView): Promise<void> => {
    if (!canIgnoreInWiz(row.typeId)) return; // the registry decides (never network exposures or malware)
    // Legacy asked for an optional reason with a prompt; cancelling aborts. The reason goes to Wiz with the ignore request.
    const reason = await promptText({
      title: t('scr.report-wiz-import.ignore.title'),
      message: [t('scr.report-wiz-import.ignore.body', { title: row.title }), t('scr.report-wiz-import.ignore.hint')],
      label: t('scr.report-wiz-import.ignore.reasonLabel'),
      placeholder: t('scr.report-wiz-import.ignore.reasonPlaceholder'),
      multiline: true,
      confirmLabel: t('scr.report-wiz-import.ignore.confirm'),
    });
    if (reason === null) return;
    const issueId = typeof row.item.node.id === 'string' ? row.item.node.id : row.id;
    try {
      const answer = await actions.ignore({ issueId, queryType: row.typeId, ...(reason.trim() ? { reason: reason.trim() } : {}) });
      if (answer.kind === 'not-supported') {
        toast.info(t('scr.report-wiz-a.ignore.notSupported')); // an answer, not a success: nothing changed in Wiz
        return;
      }
      setIgnored((prev) => new Set([...prev, row.id]));
      toast.success(t('scr.report-wiz-import.ignore.done', { title: row.title }));
    } catch (e) {
      const key = wizErrorMessageKey(e);
      if (key !== null) toast.error(t('scr.report-wiz-a.ignore.failed', { title: row.title }), { description: t(key) });
    }
  };

  const ctx: WizLiveCtx = {
    canWrite,
    connected,
    scope,
    setScope,
    imported,
    ignored,
    importRows: (rows, options) => flow.begin(rows, options),
    ignoreRow,
    rules,
    resolved,
    setResolved: setResolvedState,
    actions,
  };

  const setMode = (next: string) =>
    setSearch(
      (prev) => {
        const copy = new URLSearchParams(prev);
        copy.set('mode', next);
        return copy;
      },
      { replace: true },
    );

  return (
    <ReportLayout
      current="findings"
      bar="back-to-findings"
      description={t('scr.report-wiz-import.description')}
      railSections={railSections}
    >
      <StateGate onRetry={retry} skeleton={<WizSkeleton />} empty={false}>
        <WizContext.Provider value={ctx}>
          <div className="flex flex-col gap-5">
            <CommonBar
              connection={connection}
              subscriptions={subscriptions}
              leading={
                <SegmentedControl
                  aria-label={t('scr.report-wiz-import.mode.label')}
                  value={mode}
                  onValueChange={setMode}
                  options={[
                    { value: 'bulk', label: t('scr.report-wiz-import.mode.bulk'), icon: <Glyph name="layers" size={16} /> },
                    { value: 'by-id', label: t('scr.report-wiz-import.mode.byId'), icon: <Glyph name="code" size={16} /> },
                    { value: 'query', label: t('scr.report-wiz-import.mode.query'), icon: <Icon name="sliders" width={16} height={16} /> },
                  ]}
                />
              }
            />
            <ConnectionBanner connection={connection} />

            {/* All three modes stay mounted so their inputs, results and selection survive a mode switch. */}
            <div hidden={mode !== 'bulk'} data-mode="bulk">
              <BulkMode startDone={isEmpty} />
            </div>
            <div hidden={mode !== 'by-id'} data-mode="by-id">
              <ByIdMode startNotFound={isEmpty} />
            </div>
            <div hidden={mode !== 'query'} data-mode="query">
              <QueryMode startEmpty={isEmpty} />
            </div>

            <MemoryPanel report={flow.memory} />
          </div>
          <TemplateOfferDialog offer={flow.offer} onApply={(rows, applied) => flow.commit(rows, applied)} onCancel={flow.cancelOffer} />
          <EnrichmentCard state={flow.enrich} onStart={flow.startEnrich} onClose={flow.closeEnrich} />
        </WizContext.Provider>
      </StateGate>
    </ReportLayout>
  );
}
