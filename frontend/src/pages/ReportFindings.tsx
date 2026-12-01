import { Link } from 'react-router';
import { Icon } from '../components/Icon';
import { useI18n, type MessageKey } from '../i18n';

const STEPS: { key: MessageKey; state: 'done' | 'current' | 'pending' }[] = [
  { key: 'steps.details', state: 'done' },
  { key: 'steps.findings', state: 'current' },
  { key: 'steps.review', state: 'pending' },
  { key: 'steps.export', state: 'pending' },
];

const BAR: Record<'done' | 'current' | 'pending', string> = {
  done: 'bg-heading',
  current: 'bg-accent',
  pending: 'bg-hairline-strong',
};

/** Placeholder for the stepper-driven report flow (real implementation: Phase 5). */
export function ReportFindings() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-6 p-8">
      <nav aria-label={t('steps.label')}>
        <ol className="grid grid-cols-4 gap-3">
          {STEPS.map((step, i) => (
            <li key={step.key} aria-current={step.state === 'current' ? 'step' : undefined}>
              <div className={`h-1 rounded-pill ${BAR[step.state]}`} />
              <div className="mt-2 flex items-center gap-2 text-md font-semibold text-heading">
                <span className="mono-pill">{i + 1}</span>
                {t(step.key)}
                {step.state === 'done' && <Icon name="check" width={16} height={16} className="text-accent" />}
              </div>
            </li>
          ))}
        </ol>
      </nav>
      <p className="rounded-lg border border-dashed border-hairline-strong bg-surface p-8 text-lg text-muted">
        {t('report.placeholder')}{' '}
        <Link to="/_spike" className="ltr font-medium text-accent underline">
          /_spike
        </Link>
      </p>
    </div>
  );
}
