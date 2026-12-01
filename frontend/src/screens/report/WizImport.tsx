import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useI18n } from '../../i18n';
import { Skeleton } from '../../kit/data';
import { SegmentedControl } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { promptText, toast } from '../../kit/overlays';
import { WIZ_PROJECTS, type WizRow, type WizScope } from '../../mocks/ext-import-export';
import { ReportLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { BulkMode } from './_parts-import/BulkMode';
import { ByIdMode } from './_parts-import/ByIdMode';
import { CommonBar, ConnectionBanner } from './_parts-import/CommonBar';
import { useWizConnection } from './_parts-import/connection';
import { WizContext, type WizCtx } from './_parts-import/ctx';
import { EnrichmentCard, MemoryPanel, TemplateOfferDialog } from './_parts-import/ImportFlow';
import { useFindingsRailSections } from './_parts/useFindingsRailSections';
import { QueryMode } from './_parts-import/QueryMode';
import { Glyph } from './_parts-import/shared/icons';
import { useRetry } from './_parts-import/shared/useRetry';
import { useImportFlow } from './_parts-import/useImportFlow';

/** `?sub=` of the prefill link: a known project (by id or name) becomes a picked scope, other text stays a typed name. */
function scopeFromParam(raw: string | null): WizScope | null {
  const text = raw?.trim() ?? '';
  if (text === '') return null;
  const project = WIZ_PROJECTS.find((p) => p.id === text || p.name.toLowerCase() === text.toLowerCase());
  return project ? { name: project.name, pick: project } : { name: text, pick: null };
}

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
 * filtered query); the modes stay mounted while hidden so switching keeps their state. Honours ?mode= and ?wiz=.
 */
export function WizImport() {
  const { t } = useI18n();
  const { canWrite, isEmpty } = useScreenState();
  const retry = useRetry();
  const [search, setSearch] = useSearchParams();
  const rawMode = search.get('mode');
  const mode: WizMode = MODES.find((m) => m === rawMode) ?? 'bulk';
  const connection = useWizConnection({ restored: t('scr.report-wiz-import.conn.restored') });
  // "New check" from Products / Overview arrives with ?sub=<subscription id or name>: preselect it (a known project keeps its ids, anything else is free text).
  const [scope, setScope] = useState<WizScope | null>(() => scopeFromParam(search.get('sub')));
  const [imported, setImported] = useState<ReadonlySet<string>>(new Set());
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());

  const railSections = useFindingsRailSections();
  const flow = useImportFlow({ onImported: (rows) => setImported((prev) => new Set([...prev, ...rows.map((r) => r.id)])) });

  const ctx: WizCtx = {
      canWrite,
      connected: connection.status === 'connected',
      scope,
      setScope,
      imported,
      ignored,
      importRows: (rows, options) => flow.begin(rows, options),
      ignoreRow: async (row: WizRow) => {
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
        setIgnored((prev) => new Set([...prev, row.id]));
        toast.success(t('scr.report-wiz-import.ignore.done', { title: row.title }));
      },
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
              scope={scope}
              onScopeChange={setScope}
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
