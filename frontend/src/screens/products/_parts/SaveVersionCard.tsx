import { useState } from 'react';
import { useI18n } from '../../../i18n';
import { Card, RiskTierBadge, type Tier } from '../../../kit/data';
import { Button, Field, SegmentedControl, Textarea } from '../../../kit/forms';
import { nextVersionLabel } from '../../../mocks/ext-products';

export const NOTE_MAX = 300;

/** Major / Minor save with the next version number previewed before anything is written. */
export function SaveVersionCard({ labels, summary, onSave }: { labels: readonly string[]; summary: { findings: number; risk: number; tier: Tier }; onSave: (label: string, note: string) => void }) {
  const { t, n } = useI18n();
  const [kind, setKind] = useState<'major' | 'minor'>('minor');
  const [note, setNote] = useState('');
  const next = nextVersionLabel(labels, kind);
  const minorLabel = nextVersionLabel(labels, 'minor');
  const majorLabel = nextVersionLabel(labels, 'major');
  return (
    <Card title={t('scr.product-versions.save.title')} subtitle={t('scr.product-versions.save.subtitle')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(next, note.trim());
          setNote('');
        }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <SegmentedControl
            aria-label={t('scr.product-versions.save.kind')}
            value={kind}
            onValueChange={(v) => setKind(v as 'major' | 'minor')}
            options={[
              { value: 'minor', label: <span>{t('scr.product-versions.save.minor')} <bdi dir="ltr" className="font-mono text-xs">{minorLabel}</bdi></span> },
              { value: 'major', label: <span>{t('scr.product-versions.save.major')} <bdi dir="ltr" className="font-mono text-xs">{majorLabel}</bdi></span> },
            ]}
          />
          <p className="flex items-baseline gap-2 text-sm text-muted" aria-live="polite">
            {t('scr.product-versions.save.next')}
            <span className="font-mono text-2xl font-bold text-heading" data-testid="next-version">
              <bdi dir="ltr">v{next}</bdi>
            </span>
          </p>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-sunken px-3 py-2 text-sm text-muted" data-testid="save-summary">
          <span className="font-semibold text-heading">{t('scr.product-versions.save.contents')}</span>
          <span>{t('scr.product-versions.row.findings', { count: n(summary.findings) })}</span>
          <RiskTierBadge tier={summary.tier} score={summary.risk} />
        </p>
        <Field label={t('scr.product-versions.save.notes')} showOptional>
          <Textarea rows={2} maxLength={NOTE_MAX} showCounter value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('scr.product-versions.save.notesPlaceholder')} />
        </Field>
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary">
            {t('scr.product-versions.save.submit', { version: next })}
          </Button>
          <span className="text-xs text-muted">{t('scr.product-versions.save.draftNote')}</span>
        </div>
      </form>
    </Card>
  );
}
