import type { ReactNode } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import type { FindingState, Severity } from '../../lib/syntheticFindings';
import { Icon, type IconName } from '../layout/Icon';
import { SEV_BAR, SEV_CHIP, SEV_FILL, SEV_TEXT_KEY, STATUS_CHIP, STATUS_DOT, TIER_BAR, TIER_CHIP, TIER_KEY, type StatusTone, type Tier } from './badgeClasses';
import { cx } from '../shared/cx';

export type BadgeTone = Severity | StatusTone | `tier-${Tier}`;

const SEVERITIES = new Set<string>(['critical', 'high', 'medium', 'low', 'info']);

function toneClasses(tone: BadgeTone): { chip: string; dot: string } {
  if (tone.startsWith('tier-')) {
    const tier = Number(tone.slice(5)) as Tier;
    return { chip: TIER_CHIP[tier], dot: TIER_BAR[tier] };
  }
  if (SEVERITIES.has(tone)) return { chip: SEV_CHIP[tone as Severity], dot: SEV_BAR[tone as Severity] };
  return { chip: STATUS_CHIP[tone as StatusTone], dot: STATUS_DOT[tone as StatusTone] };
}

export interface BadgeProps {
  tone?: BadgeTone;
  /** Leading coloured dot (never the only signal: always render a text label as children). */
  dot?: boolean;
  /** Leading line icon. */
  icon?: IconName;
  /** Leading arbitrary node (e.g. a signal glyph). */
  leading?: ReactNode;
  className?: string;
  title?: string;
  children: ReactNode;
}

/** One base for every badge/chip: pill, tinted background, text label required. */
export function Badge({ tone = 'neutral', dot, icon, leading, className, title, children }: BadgeProps) {
  const { chip, dot: dotClass } = toneClasses(tone);
  return (
    <span title={title} className={cx('inline-flex items-center gap-1.5 rounded-pill border px-2 py-px text-xs font-medium whitespace-nowrap', chip, className)}>
      {dot && <span aria-hidden="true" className={cx('size-2 shrink-0 rounded-pill', dotClass)} />}
      {icon && <Icon name={icon} width={13} height={13} />}
      {leading}
      {children}
    </span>
  );
}

const SIGNAL_STEPS: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 1 };

/** 4-step signal glyph (Command): filled steps = severity level. Decorative (the label carries the meaning). */
export function SeveritySignal({ severity, className }: { severity: Severity; className?: string }) {
  const filled = SIGNAL_STEPS[severity];
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false" className={cx('shrink-0', className)}>
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 3} y={9 - i * 3} width="2" height={3 + i * 3} rx="0.5" className={i < filled ? SEV_FILL[severity] : 'fill-hairline-strong'} />
      ))}
    </svg>
  );
}

/** Severity is never colour-only: dot (or signal glyph) + text label + tint. */
export function SeverityBadge({ severity, signal, className }: { severity: Severity; signal?: boolean; className?: string }) {
  const { t } = useI18n();
  return (
    <Badge tone={severity} dot={!signal} leading={signal ? <SeveritySignal severity={severity} /> : undefined} className={className}>
      {t(SEV_TEXT_KEY[severity])}
    </Badge>
  );
}

export type StateKind = 'temporary' | 'acknowledged' | 'excluded' | 'looseMatch';
/** Accepts the legacy spike aliases (`temp`, `ack`). */
export type StateInput = StateKind | Exclude<FindingState, ''>;

const STATE_META: Record<StateKind, { tone: BadgeTone; icon: IconName; key: MessageKey }> = {
  temporary: { tone: 'accent', icon: 'hourglass', key: 'kit.data.state.temporary' },
  acknowledged: { tone: 'info', icon: 'check-circle', key: 'kit.data.state.acknowledged' },
  excluded: { tone: 'neutral', icon: 'ban', key: 'kit.data.state.excluded' },
  looseMatch: { tone: 'warning', icon: 'link', key: 'kit.data.state.looseMatch' },
};

export function StateBadge({ state, className }: { state: StateInput; className?: string }) {
  const { t } = useI18n();
  const kind: StateKind = state === 'temp' ? 'temporary' : state === 'ack' ? 'acknowledged' : state;
  const meta = STATE_META[kind];
  return (
    <Badge tone={meta.tone} icon={meta.icon} className={className}>
      {t(meta.key)}
    </Badge>
  );
}

export type ScanStatus = 'overdue' | 'dueThisMonth' | 'ok' | 'noScans';

const STATUS_META: Record<ScanStatus, { tone: BadgeTone; icon: IconName; key: MessageKey }> = {
  overdue: { tone: 'danger', icon: 'alert-triangle', key: 'kit.data.status.overdue' },
  dueThisMonth: { tone: 'warning', icon: 'clock', key: 'kit.data.status.dueThisMonth' },
  ok: { tone: 'success', icon: 'check-circle', key: 'kit.data.status.ok' },
  noScans: { tone: 'neutral', icon: 'minus', key: 'kit.data.status.noScans' },
};

export function StatusBadge({ status, className }: { status: ScanStatus; className?: string }) {
  const { t } = useI18n();
  const meta = STATUS_META[status];
  return (
    <Badge tone={meta.tone} icon={meta.icon} className={className}>
      {t(meta.key)}
    </Badge>
  );
}

/** Category code pill (CSPM, EAPM ...): technical code, rendered LTR and isolated. */
export function CategoryBadge({ code, className }: { code: string; className?: string }) {
  return (
    <span className={cx('inline-flex items-center rounded-sm border border-hairline-strong bg-surface px-1.5 py-px font-mono text-xs font-semibold whitespace-nowrap text-ink', className)}>
      <bdi dir="ltr">{code}</bdi>
    </span>
  );
}

export type Env = 'prod' | 'preprod' | 'dev' | 'test';

const ENV_CLASS: Record<Env, string> = {
  prod: 'bg-heading text-base border-heading',
  preprod: 'bg-warning-tint text-warning border-warning-border',
  dev: 'bg-info-tint text-info border-info-border',
  test: 'bg-sunken text-muted border-hairline',
};

/** `env` is free text on a product ("AWS Production"): the four known names get their own tint, anything else is neutral. */
export function EnvChip({ env, className }: { env: Env | (string & {}); className?: string }) {
  return (
    <span className={cx('inline-flex items-center rounded-sm border px-1.5 py-px font-mono text-xs font-medium whitespace-nowrap', ENV_CLASS[env as Env] ?? ENV_CLASS.test, className)}>
      <bdi dir="ltr">{env}</bdi>
    </span>
  );
}

/** Risk tier 1..4 (+ optional score): tint, tier-coloured dot, ink text (tier colours are only 3:1). */
export function RiskTierBadge({ tier, score, className }: { tier: Tier; score?: number; className?: string }) {
  const { t, n } = useI18n();
  return (
    <Badge tone={`tier-${tier}`} dot className={className}>
      {t(TIER_KEY[tier])}
      {score !== undefined && (
        <>
          <span aria-hidden="true">·</span>
          <bdi dir="ltr" className="font-mono">
            {n(score)}
          </bdi>
        </>
      )}
    </Badge>
  );
}

/** Identifier (finding id, product id): mono LTR pill, isolated from surrounding RTL text. */
export function IdPill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx('mono-pill', className)}>
      <bdi dir="ltr">{children}</bdi>
    </span>
  );
}

/** Keyboard key cap (J, Ctrl, Enter ...). */
export function Keycap({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cx('inline-flex min-w-5 items-center justify-center rounded-xs border border-hairline-strong border-b-2 bg-hover px-1.5 font-mono text-xs leading-5 whitespace-nowrap text-muted', className)} dir="ltr">
      {children}
    </kbd>
  );
}
