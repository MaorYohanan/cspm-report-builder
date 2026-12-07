import { useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { Banner, Card, RiskTierBadge, type Tier } from '../../../kit/data';
import { Button, Field, SegmentedControl, Select, Textarea } from '../../../kit/forms';
import { ENVIRONMENTS, VERSION_NOTES_MAX, draftExists, planNextVersion, type VersionLike, type VersionSaveKind } from '../../../lib/versioning';

export const NOTE_MAX = VERSION_NOTES_MAX;

/** Select values cannot be ''. */
const NO_ENV = '__none__';

interface Props {
  /** The product's latest version (draft or published) or undefined when it has none: every preview is counted from it. */
  latest: (VersionLike & { note: string }) | undefined;
  /** What the report to be saved holds. Absent (live, no working report): the "Current report" line is not shown. */
  summary?: { findings: number; risk: number; tier: Tier };
  /** Resolve `false` when the save failed: the typed notes are kept. `environment` is passed only when the card shows the environment picker. */
  onSave: (kind: VersionSaveKind, note: string, environment?: string) => void | boolean | Promise<void | boolean>;
  /**
   * Live: the environment line the version joins (versions are numbered per (product, environment); '' = none). Given together with
   * `onEnvironmentChange`, the card shows the picker and `latest` must already be the newest version OF THAT environment.
   */
  environment?: string;
  onEnvironmentChange?: (environment: string) => void;
  /** Why saving is impossible right now (live: no working report): shown as a banner, the button is disabled. */
  blockedReason?: ReactNode;
}

const labelOf = (latest: Props['latest'], kind: VersionSaveKind): string => {
  const plan = planNextVersion(latest, kind);
  return plan.ok ? plan.version : '';
};

/**
 * Save the current report as a version. Always a DRAFT (publishing is a separate, confirmed action on the row).
 * With a draft open the server refuses a new Major/Minor (409), so the only legal save is "update the draft": Major / Minor
 * are hidden and the reason is stated. Otherwise the next number is previewed from the latest version with the x.9 -> (x+1).0 rollover.
 */
export function SaveVersionCard({ latest, summary, onSave, blockedReason, environment, onEnvironmentChange }: Props) {
  const { t, n } = useI18n();
  const [busy, setBusy] = useState(false);
  // A second submit before React re-renders the disabled button must not send a second save.
  const inFlight = useRef(false);
  const hasDraft = draftExists(latest);
  const [kind, setKind] = useState<'major' | 'minor'>('minor');
  // Updating the draft overwrites its notes, so the field starts with the current ones.
  const [note, setNote] = useState(hasDraft ? (latest?.note ?? '') : '');
  const saveKind: VersionSaveKind = hasDraft ? 'draft' : kind;
  const next = labelOf(latest, saveKind);
  const minorLabel = labelOf(latest, 'minor');
  const majorLabel = labelOf(latest, 'major');
  return (
    <Card title={t('scr.product-versions.save.title')} subtitle={hasDraft ? t('scr.product-versions.save.subtitleDraft') : t('scr.product-versions.save.subtitle')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || inFlight.current || blockedReason) return;
          inFlight.current = true;
          setBusy(true);
          void (async () => {
            try {
              const ok = environment !== undefined ? await onSave(saveKind, note.trim(), environment) : await onSave(saveKind, note.trim());
              if (ok !== false && !hasDraft) setNote('');
            } finally {
              inFlight.current = false;
              setBusy(false);
            }
          })();
        }}
      >
        {environment !== undefined && onEnvironmentChange && (
          <Field label={t('scr.product-versions.env.label')} hint={t('scr.product-versions.env.hint')}>
            <Select
              value={environment === '' ? NO_ENV : environment}
              onValueChange={(v) => onEnvironmentChange(v === NO_ENV ? '' : v)}
              options={[{ value: NO_ENV, label: t('scr.product-versions.env.none') }, ...ENVIRONMENTS.map((e) => ({ value: e, label: e }))]}
            />
          </Field>
        )}
        {hasDraft ? (
          <Banner tone="info" title={t('scr.product-versions.save.draftOpenTitle', { version: latest?.version ?? '' })}>
            {t('scr.product-versions.save.draftOpenBody')}
          </Banner>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            {latest && (
              <SegmentedControl
                aria-label={t('scr.product-versions.save.kind')}
                value={kind}
                onValueChange={(v) => setKind(v as 'major' | 'minor')}
                options={[
                  { value: 'minor', label: <span>{t('scr.product-versions.save.minor')} <bdi dir="ltr" className="font-mono text-xs">{minorLabel}</bdi></span> },
                  { value: 'major', label: <span>{t('scr.product-versions.save.major')} <bdi dir="ltr" className="font-mono text-xs">{majorLabel}</bdi></span> },
                ]}
              />
            )}
            <p className="flex items-baseline gap-2 text-sm text-muted" aria-live="polite">
              {latest ? t('scr.product-versions.save.next') : t('scr.product-versions.save.first')}
              <span className="font-mono text-2xl font-bold text-heading" data-testid="next-version">
                <bdi dir="ltr">v{next}</bdi>
              </span>
            </p>
          </div>
        )}
        {blockedReason && (
          <div data-testid="save-blocked">
            <Banner tone="warning">{blockedReason}</Banner>
          </div>
        )}
        {summary && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-sunken px-3 py-2 text-sm text-muted" data-testid="save-summary">
            <span className="font-semibold text-heading">{t('scr.product-versions.save.contents')}</span>
            <span>{t('scr.product-versions.row.findings', { count: n(summary.findings) })}</span>
            <RiskTierBadge tier={summary.tier} score={summary.risk} />
          </p>
        )}
        <Field label={t('scr.product-versions.save.notes')} showOptional>
          <Textarea rows={2} maxLength={NOTE_MAX} showCounter value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('scr.product-versions.save.notesPlaceholder')} />
        </Field>
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" loading={busy} disabled={!!blockedReason}>
            {hasDraft ? t('scr.product-versions.save.submitDraft', { version: next }) : t('scr.product-versions.save.submit', { version: next })}
          </Button>
          <span className="text-xs text-muted">{hasDraft ? t('scr.product-versions.save.draftUpdateNote') : t('scr.product-versions.save.draftNote')}</span>
        </div>
      </form>
    </Card>
  );
}
