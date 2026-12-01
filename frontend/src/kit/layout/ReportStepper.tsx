import { useRef, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { cx } from '../shared/cx';
import { AppLink } from './AppLink';
import { Icon } from './Icon';

/**
 * `done` / `current` / `attention` are reached steps; `todo` is a step not started yet that is still a link (the user
 * may jump ahead); `disabled` is locked and not a link. A `todo` step needs `stateLabel` (the spoken state).
 */
export type StepState = 'done' | 'current' | 'attention' | 'todo' | 'disabled';

export interface ReportStep {
  id: string;
  label: string;
  state: StepState;
  /** `attention` steps may also be the page the user is on. */
  isCurrent?: boolean;
  /** Number of warnings (shown inside the marker of an `attention` step). */
  warnings?: number;
  /** SHORT secondary text next to the label, e.g. "2 warnings". Defaults to the warning count text. Hidden when the strip is narrow. */
  detail?: ReactNode;
  /** Longer explanation shown as the native tooltip of the tab (e.g. "97 findings · 4 awaiting a decision"). */
  title?: string;
  /** Spoken state for assistive tech; required for `todo` (the kit has no generic text for it). */
  stateLabel?: string;
  /** Route of the step (used by the default link renderer). */
  to?: string;
}

export interface StepLinkProps {
  className: string;
  children: ReactNode;
  title?: string;
  'aria-current'?: 'step';
}

export interface ReportStepperProps {
  steps: ReportStep[];
  /** Accessible name of the nav landmark (e.g. "Report steps"). */
  label: string;
  /** Custom link element, e.g. a router NavLink. Default: a router Link / anchor to `step.to`. */
  renderLink?: (step: ReportStep, props: StepLinkProps) => ReactElement;
  /** No own border / background / padding: the host draws the band (ReportLayout aligns it with the page content). */
  bare?: boolean;
  className?: string;
}

const STATE_KEY: Record<Exclude<StepState, 'todo'>, MessageKey> = {
  done: 'kit.layout.stepper.state.done',
  current: 'kit.layout.stepper.state.current',
  attention: 'kit.layout.stepper.state.attention',
  disabled: 'kit.layout.stepper.state.disabled',
};

const MARKER: Record<StepState, string> = {
  done: 'border-heading bg-heading text-surface',
  current: 'border-accent bg-surface text-accent',
  attention: 'border-warning bg-warning-tint text-warning',
  todo: 'border-hairline-strong bg-surface text-muted',
  disabled: 'border-hairline-strong bg-sunken text-muted',
};

/** Status marker: done = check, current = dot, attention = the warning count, not started = hollow ring, locked = lock. */
function Marker({ step }: { step: ReportStep }) {
  const { n } = useI18n();
  return (
    <span aria-hidden="true" data-marker={step.state} className={cx('grid size-5 shrink-0 place-items-center rounded-pill border-[1.5px] text-xs leading-none font-bold tabular-nums', MARKER[step.state])}>
      {step.state === 'done' ? (
        <Icon name="check" width={12} height={12} strokeWidth={2.4} />
      ) : step.state === 'current' ? (
        <span className="size-2 rounded-pill bg-accent" />
      ) : step.state === 'attention' ? (
        step.warnings ? (
          <bdi dir="ltr">{n(step.warnings)}</bdi>
        ) : (
          <Icon name="alert-triangle" width={11} height={11} />
        )
      ) : step.state === 'disabled' ? (
        <Icon name="lock" width={11} height={11} />
      ) : null}
    </span>
  );
}

/**
 * The 4-step NAVIGATIONAL strip of a report (details / findings / review / export): one slim row of tabs, each a
 * full-height link. Not a wizard and not ARIA tabs: every non-disabled step is a plain link, aria-current="step" marks
 * the page the user is on and the state is also spoken (never colour-only). Left / Right arrows (mirrored in RTL) and
 * Home / End move focus between the tabs; the summary ("2/4 ready") sits at the inline-end.
 */
export function ReportStepper({ steps, label, renderLink, bare, className }: ReportStepperProps) {
  const { t, tp, n, dir } = useI18n();
  const listRef = useRef<HTMLOListElement>(null);
  const ready = steps.filter((s) => s.state === 'done').length;

  const onKeyDown = (e: KeyboardEvent<HTMLOListElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const links = Array.from(listRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []);
    const at = links.findIndex((el) => el === document.activeElement || el.contains(document.activeElement));
    if (at < 0) return;
    // Visual order: the first step is at the inline-start, so "next" is the arrow that points toward the inline-end.
    const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const backward = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const target = e.key === forward ? links[Math.min(at + 1, links.length - 1)] : e.key === backward ? links[Math.max(at - 1, 0)] : e.key === 'Home' ? links[0] : e.key === 'End' ? links[links.length - 1] : undefined;
    if (!target) return;
    e.preventDefault();
    target.focus();
  };

  return (
    <nav aria-label={label} className={cx('@container flex h-11 items-stretch gap-4', !bare && 'border-b border-hairline bg-surface px-6', className)}>
      <ol ref={listRef} onKeyDown={onKeyDown} className="m-0 flex min-w-0 flex-1 list-none items-stretch gap-1 p-0">
        {steps.map((step) => {
          const current = step.state === 'current' || step.isCurrent === true;
          const stateText = step.stateLabel ?? (step.state === 'todo' ? '' : t(STATE_KEY[step.state]));
          const detail = step.detail ?? (step.state === 'attention' && step.warnings ? tp('kit.layout.stepper.warnings', step.warnings) : undefined);
          const body = (
            <>
              <Marker step={step} />
              <span className={cx('truncate text-md leading-tight', current ? 'font-bold text-heading' : 'font-medium')}>{step.label}</span>
              {stateText && <span className="sr-only">({stateText})</span>}
              {detail && (
                <span className={cx('hidden min-w-0 truncate text-xs @min-[44rem]:inline', step.state === 'attention' ? 'font-semibold text-warning' : 'text-muted')}>{detail}</span>
              )}
            </>
          );
          const cls = cx(
            'kit-focus-inset flex h-full min-w-0 items-center justify-center gap-2 border-b-[3px] px-3 whitespace-nowrap no-underline transition-colors duration-[var(--dur-fast)] [--kit-radius:var(--radius-sm)]',
            current ? 'border-accent text-heading' : 'border-transparent text-muted hover:border-hairline-strong hover:bg-hover hover:text-heading',
          );
          return (
            <li key={step.id} className="min-w-0 flex-1">
              {step.state === 'disabled' ? (
                <span aria-disabled="true" className={cx(cls, 'cursor-not-allowed')}>
                  {body}
                </span>
              ) : renderLink ? (
                renderLink(step, { className: cls, children: body, ...(step.title ? { title: step.title } : {}), ...(current ? { 'aria-current': 'step' as const } : {}) })
              ) : (
                <AppLink to={step.to ?? '#'} aria-current={current ? 'step' : undefined} title={step.title} className={cls}>
                  {body}
                </AppLink>
              )}
            </li>
          );
        })}
      </ol>
      <span data-testid="stepper-summary" className="flex shrink-0 items-center gap-1.5 border-s border-hairline ps-4 text-sm text-muted">
        <bdi dir="ltr" className="font-bold text-heading tabular-nums">
          {n(ready)}/{n(steps.length)}
        </bdi>{' '}
        {t('kit.layout.stepper.readyShort')}
      </span>
    </nav>
  );
}
