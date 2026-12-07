import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { useHrefFor } from '../../app/hrefFor';
import { useAiCapabilities } from '../../data/ai';
import { useFilterRules } from '../../data/filterRules';
import { useProductInput } from '../../data/products';
import { useReportDoc, useReportDocStore } from '../../data/report/hooks';
import { useWizActions, useWizSubscriptions, wizErrorMessageKey } from '../../data/wiz';
import { useI18n } from '../../i18n';
import { Skeleton } from '../../kit/data';
import { SegmentedControl } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { promptText, toast } from '../../kit/overlays';
import { todayDDMMYYYY } from '../../lib/report/defaults';
import { canIgnoreInWiz } from '../../lib/wiz/rowView';
import type { WizResolvedSubscription, WizRowView } from '../../lib/wiz/types';
import { ReportLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { autoFillPatch, buildAutoFill, shouldOfferAutoFill, type AutoFillData } from './_parts-import/autofill';
import { BulkMode } from './_parts-import/BulkMode';
import { ByIdMode } from './_parts-import/ByIdMode';
import { CommonBar, ConnectionBanner } from './_parts-import/CommonBar';
import { useWizConnection } from './_parts-import/connection';
import { WizContext, type WizLiveCtx } from './_parts-import/ctx';
import { AutoFillBanner, EnrichmentCard, MemoryPanel, TemplateOfferDialog } from './_parts-import/ImportFlow';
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
 * and on the real routes. S1 owns the connection, the scope, the rules gate, the query and by-id modes and ignore-in-Wiz; S2 the bulk runner, the import flow (`useImportFlow`:
 * pipeline, smart-template offer, product memory, ONE store commit, opt-in AI enrichment) and the auto-fill banner. Everything an import writes goes into the report store of
 * the current data mode (the mock instance in mock mode), so the live page never touches fixtures.
 */
export function WizImport() {
  const { t } = useI18n();
  const { canWrite, isEmpty } = useScreenState();
  const live = useDataMode() === 'live';
  const navigate = useNavigate();
  const href = useHrefFor();
  const reportStore = useReportDocStore();
  const reportClient = useReportDoc((s) => s.meta.client);
  useAiCapabilities(); // the AI flag of /api/health gates the opt-in enrichment card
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

  // A report that belongs to a product (a "new check" from the product page sets it at Details) defaults the scope to the product's first subscription,
  // once, and only while no scope was given by the link or typed. User request 2026-12-07, items d and g.
  const reportProductId = useReportDoc((s) => s.ctx.productId);
  const reportProduct = useProductInput(live && canWrite && !subParam ? reportProductId : null);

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
  const scopeRef = useRef(scope);
  useEffect(() => {
    scopeRef.current = scope;
  }, [scope]);
  const productScopeApplied = useRef(false);
  // The subscriptions the report is about (the "new check" dialog sets them in Details): exactly one scopes the import to it, SEVERAL leave the scope
  // open (a scope is one subscription; the imported findings still name their subscription), none falls back to the product's first one.
  const reportSubIds = useReportDoc((s) => s.meta.subscriptionIds);
  const chosenSubs = reportSubIds.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
  const productFirstSub = chosenSubs.length > 1 ? undefined : (chosenSubs[0] ?? reportProduct.data?.subscriptionIds[0]);
  useEffect(() => {
    if (productScopeApplied.current || !productFirstSub || scopeRef.current !== null) return;
    productScopeApplied.current = true;
    setScope(scopeFromParam(productFirstSub, accounts));
  }, [productFirstSub, accounts, setScope]);

  const [imported, setImported] = useState<ReadonlySet<string>>(new Set());
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());

  // The rules the filters use. Decision D1: while they load or failed to load, query and bulk import are blocked (the modes read `rules.status`).
  const rulesData = useFilterRules();
  const wizRules = useMemo(() => rulesData.data?.map(toWizRule), [rulesData.data]);
  const rules = rulesStateOf(wizRules, rulesData.status, rulesData.refetch);

  const { actions: liveActions } = useWizActions();
  const fetchHook = search.get('fetch');
  const bulkHook = search.get('bulk');
  const actions = useMemo(() => (live ? liveActions : withMockOutcomes(liveActions, { fetch: fetchHook, bulk: bulkHook })), [live, liveActions, fetchHook, bulkHook]);

  const railSections = useFindingsRailSections();
  const flow = useImportFlow({
    canWrite,
    rules,
    scope,
    resolved,
    onImported: (ids) => setImported((prev) => new Set([...prev, ...ids])),
    onUndone: (ids) => setImported((prev) => new Set([...prev].filter((id) => !ids.includes(id)))),
    goToFindings: () => navigate(href('report-findings')),
  });

  // Auto-fill of the report details (legacy banner): offered after a fetch, only while the report client is empty; only EMPTY fields are written, after the user accepts.
  const [autofill, setAutofill] = useState<AutoFillData | null>(null);
  const fetched = useCallback<WizLiveCtx['fetched']>(
    (info) => {
      if (!canWrite) return;
      reportStore.getState().hydrate();
      if (!shouldOfferAutoFill(reportStore.getState().meta)) {
        setAutofill(null);
        return;
      }
      setAutofill(buildAutoFill({ path: info.path, items: info.items, subscriptionText: scopeRef.current?.subscription ?? '', resolved: info.resolved }));
    },
    [canWrite, reportStore],
  );
  const acceptAutofill = () => {
    if (!autofill) return;
    const state = reportStore.getState();
    const patch = autoFillPatch(state.meta, autofill, todayDDMMYYYY());
    if (Object.keys(patch).length > 0) {
      state.setMeta(patch);
      toast.success(t('scr.report-wiz-d.autofill.done'));
    }
    setAutofill(null);
  };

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
    fetched,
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
            <AutoFillBanner data={reportClient.trim() === '' ? autofill : null} onAccept={acceptAutofill} onDismiss={() => setAutofill(null)} />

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
          <TemplateOfferDialog offer={flow.offer} onAnswer={flow.answerOffer} />
          <EnrichmentCard state={flow.enrich} onStart={flow.startEnrich} onClose={flow.closeEnrich} />
        </WizContext.Provider>
      </StateGate>
    </ReportLayout>
  );
}
