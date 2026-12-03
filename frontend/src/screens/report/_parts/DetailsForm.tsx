import type { ReactNode } from 'react';
import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { Badge } from '../../../kit/data';
import { ChipGroup, DatePicker, Field, FileDropZone, FormSection, FORM_SPAN_FULL, Input, Select, Textarea, Button } from '../../../kit/forms';
import { AppLink } from '../../../kit/layout';
import { ENVS, type Env } from '../../../mocks';
import { useExportOptions } from '../../_lib';
import { useReportFacts } from '../../_lib/useReportFacts';
import { CLOUD_OTHER, REPORT_CLOUDS, cloudChoice, cloudOptions, type DetailsErrors, type DetailsValues, type FieldKey, FIELD_IDS, type OverallRisk } from './detailsModel';
import { TagInput } from './TagInput';

export function Group({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-hairline bg-surface p-6 shadow-1">
      <FormSection title={title} description={description} columns={2} headingLevel={2}>
        {children}
      </FormSection>
    </div>
  );
}

export function DetailsSkeleton() {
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

/** What only the LIVE form adds: the saved texts it keeps as they are, the "Other" cloud box, the report-target group, today's real date. */
export interface LiveDetailsProps {
  /** The stored scan range when it is not two dd/mm/yyyy dates (shown as a note, never rewritten by a read). */
  rawRange: string | null;
  /** The stored risk text when it is none of the four labels. */
  customRisk: string | null;
  /** The cloud text box is open (the user chose "Other", or the stored cloud is free text). */
  cloudOther: boolean;
  onCloudChoice: (choice: string) => void;
  /** The "Report target" group (the product picker). */
  target: ReactNode;
}

export interface DetailsFormProps {
  v: DetailsValues;
  set: (patch: Partial<DetailsValues>) => void;
  touch: (k: FieldKey) => void;
  errors: DetailsErrors;
  missing: ReadonlyArray<{ key: string }>;
  /** Read only (a viewer). */
  ro: boolean;
  today: () => Date;
  live?: LiveDetailsProps;
}

/** The three groups of the Details step. The mock screen and the live screen render the same form; `live` adds what only the real report has. */
export function DetailsForm({ v, set, touch, errors, missing, ro, today, live }: DetailsFormProps) {
  const { t, n } = useI18n();
  const hrefFor = useHrefFor();
  const [exportOptions] = useExportOptions();
  const facts = useReportFacts();
  const err = (k: FieldKey) => (errors[k] ? t(errors[k]) : undefined);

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

  const riskOptions = [
    ...(live ? [{ value: 'none', label: t('scr.report-live-a.risk.none') }] : []),
    { value: 'auto', label: t('scr.report-details.risk.auto') },
    { value: '1', label: t('kit.data.tier.1') },
    { value: '2', label: t('kit.data.tier.2') },
    { value: '3', label: t('kit.data.tier.3') },
    { value: '4', label: t('kit.data.tier.4') },
    ...(live?.customRisk ? [{ value: 'custom', label: live.customRisk }] : []),
  ];

  return (
    <div data-testid="details-form" className="flex min-w-0 flex-col gap-6">
      {live?.target}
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
        {live ? (
          <Field label={t('scr.report-details.field.cloud')} hint={live.cloudOther ? t('scr.report-live-a.cloud.otherHint') : undefined}>
            <div className="flex flex-col gap-2">
              <Select
                value={live.cloudOther ? CLOUD_OTHER : cloudChoice(v.cloud)}
                placeholder={t('scr.report-live-a.cloud.placeholder')}
                disabled={ro}
                onValueChange={live.onCloudChoice}
                options={REPORT_CLOUDS.map((c) => ({ value: c, label: c === CLOUD_OTHER ? t('scr.report-live-a.cloud.other') : c }))}
              />
              {live.cloudOther && <Input aria-label={t('scr.report-live-a.cloud.otherLabel')} value={v.cloud} readOnly={ro} onChange={(e) => set({ cloud: e.target.value })} dir="auto" />}
            </div>
          </Field>
        ) : (
          <Field label={t('scr.report-details.field.cloud')}>
            <Select value={v.cloud} disabled={ro} onValueChange={(c) => set({ cloud: c })} options={cloudOptions(v.cloud).map((c) => ({ value: c, label: c }))} />
          </Field>
        )}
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
        <Field label={t('scr.report-details.field.overallRisk')} hint={live ? t('scr.report-live-a.risk.hint') : t('scr.report-details.field.overallRiskHint')}>
          <Select value={v.overallRisk} disabled={ro} onValueChange={(r) => set({ overallRisk: r as OverallRisk })} options={riskOptions} />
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
        {live?.rawRange && (
          <p role="note" data-testid="range-legacy-note" className={`${FORM_SPAN_FULL} rounded-md border border-hairline bg-sunken px-3 py-2 text-sm text-muted`}>
            {t('scr.report-live-a.range.legacy', { range: live.rawRange })}
          </p>
        )}
        <Field id={FIELD_IDS.version} label={mark('version', t('scr.report-details.field.version'))} required error={err('version')} hint={t('scr.report-details.field.versionHint')}>
          <Input value={v.version} readOnly={ro} onChange={(e) => set({ version: e.target.value })} onBlur={() => touch('version')} dir="ltr" className="font-mono" />
        </Field>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-sm font-medium text-heading">{t('scr.report-details.field.systemVersion')}</span>
          <div className="flex min-h-[var(--control-h)] items-center gap-2">
            <Badge tone="neutral" icon="lock">
              <bdi dir="ltr" className="font-mono">
                {facts.systemVersion ? `v${facts.systemVersion}` : '—'}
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
  );
}
