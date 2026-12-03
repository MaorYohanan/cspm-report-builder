import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useHrefFor } from '../../app/hrefFor';
import { useI18n } from '../../i18n';
import { Badge } from '../../kit/data';
import { Button, ChipGroup, DatePicker, Field, FileDropZone, FormSection, FORM_SPAN_FULL, Input, Select, Textarea } from '../../kit/forms';
import { AppLink, SaveStatus, type SaveState } from '../../kit/layout';
import { confirm, DropdownMenu, toast, type MenuEntry } from '../../kit/overlays';
import { ENVS, FINDINGS, REPORT, type Env } from '../../mocks';
import { ReportLayout } from '../_layouts';
import { StateGate, useExportOptions, useReportStore, useScreenState } from '../_lib';
import { CoverPreview } from './_parts/CoverPreview';
import {
  FIELD_IDS,
  INITIAL_DEFAULTS,
  blankDetails,
  cloudOptions,
  completeness,
  initialDetails,
  parseDetails,
  pickDefaults,
  serializeDetails,
  today,
  validateDetails,
  type DefaultsBag,
  type DetailsValues,
  type FieldKey,
  type OverallRisk,
} from './_parts/detailsModel';
import { LIcon } from './_parts/icons';
import { TagInput } from './_parts/TagInput';
import { APP_TIME_ZONE } from '../../lib/tz';

function Group({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-hairline bg-surface p-6 shadow-1">
      <FormSection title={title} description={description} columns={2} headingLevel={2}>
        {children}
      </FormSection>
    </div>
  );
}

function DetailsSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" data-testid="state-loading" className="flex flex-col gap-6">
      <span className="sr-only">{t('scr.state.loading')}</span>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden="true" className="flex flex-col gap-4 rounded-lg border border-hairline bg-surface p-6">
          <div className="h-5 w-40 animate-pulse rounded-sm bg-sunken" />
          <div className="grid grid-cols-2 gap-4">
            {[0, 1, 2, 3].map((j) => (
              <div key={j} className="h-10 animate-pulse rounded-md bg-sunken" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Step 1: the report's client, dates and branding, grouped; completeness feeds the stepper; the cover preview updates live. */
export function Details() {
  const { t, n, date } = useI18n();
  const hrefFor = useHrefFor();
  const { canWrite } = useScreenState();
  const [v, setV] = useState<DetailsValues>(() => parseDetails(useReportStore.getState().detailsDraft) ?? initialDetails());
  const [touched, setTouched] = useState<ReadonlySet<FieldKey>>(new Set());
  const [defaults, setDefaults] = useState<DefaultsBag | null>(INITIAL_DEFAULTS);
  // The report language is an EXPORT option (one setting for Details, Review and Export); Details only shows it.
  const [exportOptions] = useExportOptions();
  const [save, setSave] = useState<{ state: SaveState; at: string }>({ state: 'saved', at: date(REPORT.savedAt, { timeStyle: 'short', timeZone: APP_TIME_ZONE }) });
  const timer = useRef<number | undefined>(undefined);
  const cancelTimer = useCallback(() => window.clearTimeout(timer.current), []);
  useEffect(() => cancelTimer, [cancelTimer]);

  const touch = (k: FieldKey) => setTouched((s) => (s.has(k) ? s : new Set([...s, k])));
  const set = (patch: Partial<DetailsValues>) => {
    setV((cur) => ({ ...cur, ...patch }));
    setSave((s) => ({ ...s, state: 'saving' }));
    cancelTimer();
    timer.current = window.setTimeout(() => setSave({ state: 'saved', at: date(new Date(), { timeStyle: 'short' }) }), 700);
  };

  const errors = validateDetails(v, touched);
  const { missing } = useMemo(() => completeness(v), [v]);
  const err = (k: FieldKey) => (errors[k] ? t(errors[k]) : undefined);

  // The report card (every step) reads completeness from the report store: Details only writes it.
  const setDetails = useReportStore((s) => s.setDetails);
  useEffect(() => {
    setDetails({ missing: missing.map(({ key, label }) => ({ key, label })), client: v.client, version: v.version, draft: serializeDetails(v) });
  }, [v, missing, setDetails]);

  /** Inline marker next to the label of a still-empty field (the same list the report card shows as "N fields missing"). */
  const mark = (k: FieldKey, label: string) =>
    missing.some((m) => m.key === k) && !errors[k] ? (
      <>
        {label}
        <span data-testid="missing-mark" className="ms-2 inline-flex items-center rounded-pill border border-warning-border bg-warning-tint px-1.5 text-xs font-semibold text-heading">
          {t('scr.report-details.field.missingMark')}
        </span>
      </>
    ) : (
      label
    );

  const defaultsItems: MenuEntry[] = [
    {
      id: 'save',
      label: t('scr.report-details.defaults.save'),
      onSelect: () => {
        setDefaults(pickDefaults(v));
        toast.success(t('scr.report-details.defaults.saved'));
      },
    },
    {
      id: 'load',
      label: t('scr.report-details.defaults.load'),
      disabled: !defaults,
      onSelect: () => {
        if (defaults) set(defaults);
        toast.success(t('scr.report-details.defaults.loaded'));
      },
    },
    {
      id: 'clear',
      label: t('scr.report-details.defaults.clear'),
      destructive: true,
      disabled: !defaults,
      onSelect: () => {
        setDefaults(null);
        toast.info(t('scr.report-details.defaults.cleared'));
      },
    },
  ];

  const newReport = async () => {
    const ok = await confirm({
      title: t('scr.report-details.new.title'),
      message: [t('scr.report-details.new.lose'), { list: [t('scr.report-details.new.loseDetails'), t('scr.report-details.new.loseFindings', { count: n(FINDINGS.length) }), t('scr.report-details.new.loseSummary')] }, t('scr.report-details.new.keep')],
      danger: true,
      confirmLabel: t('scr.report-details.new.confirm'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    setV(blankDetails());
    setTouched(new Set());
    toast.success(t('scr.report-details.new.done'));
  };

  const actions = canWrite ? (
    <>
      <SaveStatus state={save.state} savedAt={save.at} className="me-2" />
      <DropdownMenu
        align="end"
        aria-label={t('scr.report-details.defaults.label')}
        items={defaultsItems}
        trigger={
          <Button variant="secondary" iconEnd={<LIcon name="chevronDown" size={14} />}>
            {t('scr.report-details.defaults.label')}
          </Button>
        }
      />
      <Button variant="secondary" className="text-danger" iconStart={<LIcon name="trash" size={16} />} onClick={() => void newReport()}>
        {t('scr.report-details.new.button')}
      </Button>
    </>
  ) : (
    <SaveStatus state="saved" savedAt={save.at} />
  );

  const ro = !canWrite;

  return (
    <ReportLayout current="details" description={t('scr.report-details.description')} actions={actions} railSections={[{ id: 'cover', title: t('scr.report-details.rail.title'), content: <CoverPreview v={v} /> }]}>
      <StateGate skeleton={<DetailsSkeleton />} onRetry={() => window.location.reload()}>
        <div data-testid="details-form" className="flex min-w-0 flex-col gap-6">
            <Group title={t('scr.report-details.group.client')} description={t('scr.report-details.group.clientHint')}>
              <Field id={FIELD_IDS.client} label={mark('client', t('scr.report-details.field.client'))} required error={err('client')} className={FORM_SPAN_FULL}>
                <Input value={v.client} readOnly={ro} onChange={(e) => set({ client: e.target.value })} onBlur={() => touch('client')} dir="auto" />
              </Field>
              <Field label={mark('subscriptions', t('scr.report-details.field.subscriptions'))} required hint={t('scr.report-details.field.subscriptionsHint')} error={err('subscriptions')} className={FORM_SPAN_FULL}>
                {ro ? (
                  <p className="text-md text-ink">
                    <bdi dir="ltr" className="font-mono text-sm">
                      {v.subscriptions.join(', ')}
                    </bdi>
                  </p>
                ) : (
                  <TagInput id={FIELD_IDS.subscriptions} label={t('scr.report-details.field.subscriptions')} value={v.subscriptions} onChange={(subscriptions) => set({ subscriptions })} placeholder="acme-prod" removeLabel={t('scr.report-details.field.remove')} addLabel={t('scr.report-details.field.add')} invalid={!!errors.subscriptions} mono onBlur={() => touch('subscriptions')} />
                )}
              </Field>
              <Field label={t('scr.report-details.field.cloud')}>
                <Select value={v.cloud} disabled={ro} onValueChange={(c) => set({ cloud: c })} options={cloudOptions(v.cloud).map((c) => ({ value: c, label: c }))} />
              </Field>
              <div className="flex min-w-0 flex-col gap-1.5">
                <span id="rd-envs-label" className="text-sm font-medium text-heading">
                  {mark('envs', t('scr.report-details.field.envs'))}
                </span>
                <div id={FIELD_IDS.envs} tabIndex={-1} className="outline-none">
                  <ChipGroup
                    aria-label={t('scr.report-details.field.envs')}
                    options={ENVS.map((e) => ({ value: e, disabled: ro, label: <bdi dir="ltr" className="font-mono text-xs">{e}</bdi>, 'aria-label': e }))}
                    value={v.envs}
                    onValueChange={(envs) => set({ envs: ENVS.filter((e) => envs.includes(e)) as Env[] })}
                  />
                </div>
              </div>
              <Field id={FIELD_IDS.consultant} label={mark('consultant', t('scr.report-details.field.consultant'))} required error={err('consultant')}>
                <Input value={v.consultant} readOnly={ro} onChange={(e) => set({ consultant: e.target.value })} onBlur={() => touch('consultant')} />
              </Field>
              <Field id={FIELD_IDS.team} label={mark('team', t('scr.report-details.field.team'))} required error={err('team')}>
                <Input value={v.team} readOnly={ro} onChange={(e) => set({ team: e.target.value })} onBlur={() => touch('team')} />
              </Field>
              <Field id={FIELD_IDS.organization} label={mark('organization', t('scr.report-details.field.organization'))} required error={err('organization')} hint={t('scr.report-details.field.organizationHint')}>
                <Input value={v.organization} readOnly={ro} onChange={(e) => set({ organization: e.target.value })} onBlur={() => touch('organization')} />
              </Field>
            </Group>

            <Group title={t('scr.report-details.group.dates')} description={t('scr.report-details.group.datesHint')}>
              <Field id={FIELD_IDS.reportDate} label={mark('reportDate', t('scr.report-details.field.reportDate'))} required error={err('reportDate')}>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <DatePicker value={v.reportDate} onChange={(reportDate) => set({ reportDate })} disabled={ro} />
                  </div>
                  {!ro && (
                    <Button variant="secondary" onClick={() => set({ reportDate: today() })}>
                      {t('scr.report-details.field.today')}
                    </Button>
                  )}
                </div>
              </Field>
              <Field label={t('scr.report-details.field.overallRisk')} hint={t('scr.report-details.field.overallRiskHint')}>
                <Select
                  value={v.overallRisk}
                  disabled={ro}
                  onValueChange={(r) => set({ overallRisk: r as OverallRisk })}
                  options={[
                    { value: 'auto', label: t('scr.report-details.risk.auto') },
                    { value: '1', label: t('kit.data.tier.1') },
                    { value: '2', label: t('kit.data.tier.2') },
                    { value: '3', label: t('kit.data.tier.3') },
                    { value: '4', label: t('kit.data.tier.4') },
                  ]}
                />
              </Field>
              <Field id={FIELD_IDS.scanFrom} label={mark('scanFrom', t('scr.report-details.field.scanFrom'))} required error={err('scanFrom')}>
                <DatePicker value={v.scanFrom} onChange={(scanFrom) => set({ scanFrom })} disabled={ro} max={v.scanTo ?? undefined} />
              </Field>
              <Field id={FIELD_IDS.scanTo} label={mark('scanTo', t('scr.report-details.field.scanTo'))} required error={err('scanTo')}>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <DatePicker value={v.scanTo} onChange={(scanTo) => set({ scanTo })} disabled={ro} min={v.scanFrom ?? undefined} />
                  </div>
                  {!ro && (
                    <Button variant="secondary" onClick={() => set({ scanTo: today() })}>
                      {t('scr.report-details.field.endToday')}
                    </Button>
                  )}
                </div>
              </Field>
              <Field id={FIELD_IDS.version} label={mark('version', t('scr.report-details.field.version'))} required error={err('version')} hint={t('scr.report-details.field.versionHint')}>
                <Input value={v.version} readOnly={ro} onChange={(e) => set({ version: e.target.value })} onBlur={() => touch('version')} dir="ltr" className="font-mono" />
              </Field>
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-sm font-medium text-heading">{t('scr.report-details.field.systemVersion')}</span>
                <div className="flex min-h-[var(--control-h)] items-center gap-2">
                  <Badge tone="neutral" icon="lock">
                    <bdi dir="ltr" className="font-mono">
                      v{REPORT.systemVersion}
                    </bdi>
                  </Badge>
                  <span className="text-xs text-muted">{t('scr.report-details.field.systemVersionHint')}</span>
                </div>
              </div>
            </Group>

            <Group title={t('scr.report-details.group.branding')} description={t('scr.report-details.group.brandingHint')}>
              <Field id={FIELD_IDS.footer} label={mark('footer', t('scr.report-details.field.footer'))} required error={err('footer')} hint={t('scr.report-details.field.footerHint', { count: n(v.footer.length) })} className={FORM_SPAN_FULL}>
                <Input value={v.footer} readOnly={ro} onChange={(e) => set({ footer: e.target.value })} onBlur={() => touch('footer')} dir="auto" />
              </Field>
              <Field id={FIELD_IDS.coverNote} label={mark('coverNote', t('scr.report-details.field.coverNote'))} hint={t('scr.report-details.field.coverNoteHint')} className={FORM_SPAN_FULL}>
                <Textarea rows={3} value={v.coverNote} readOnly={ro} maxLength={300} showCounter onChange={(e) => set({ coverNote: e.target.value })} dir="auto" />
              </Field>
              <div className="flex min-w-0 flex-col gap-1.5" data-testid="language-readonly">
                <span id="rd-lang-label" className="text-sm font-medium text-heading">
                  {t('scr.report-details.field.language')}
                </span>
                <p className="flex min-h-[var(--control-h)] items-center gap-2 text-md text-ink">
                  <Badge tone="neutral" icon="globe">
                    {exportOptions.language === 'he' ? t('scr.report-details.lang.he') : t('scr.report-details.lang.en')}
                  </Badge>
                  <AppLink to={hrefFor('report-export')} className="kit-focus rounded-xs text-sm font-medium text-accent underline underline-offset-2">
                    {t('scr.report-details.field.languageChange')}
                  </AppLink>
                </p>
                <p className="text-xs text-muted">{t('scr.report-details.field.languageHint')}</p>
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-sm font-medium text-heading">{t('scr.report-details.field.coverImage')}</span>
                {ro ? (
                  <p className="text-sm text-muted">{v.coverImage ? v.coverImage.name : t('scr.report-details.field.noImage')}</p>
                ) : (
                  <FileDropZone value={v.coverImage ? [v.coverImage] : []} onChange={(files) => set({ coverImage: files[0] ?? null })} accept={['image/png', 'image/jpeg']} maxSize={5 * 1024 * 1024} hint={t('scr.report-details.field.coverImageHint')} pasteScope="zone" />
                )}
              </div>
            </Group>
        </div>
      </StateGate>
    </ReportLayout>
  );
}
