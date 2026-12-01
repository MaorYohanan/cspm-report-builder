import type { FindingState, Severity } from '../../lib/syntheticFindings';
import type { MessageKey } from '../../i18n';

// Static class maps (Tailwind needs literal class names to generate utilities).
export const SEV_CHIP: Record<Severity, string> = {
  critical: 'bg-sev-critical-tint text-sev-critical border-sev-critical-border',
  high: 'bg-sev-high-tint text-sev-high border-sev-high-border',
  medium: 'bg-sev-medium-tint text-sev-medium border-sev-medium-border',
  low: 'bg-sev-low-tint text-sev-low border-sev-low-border',
  info: 'bg-sev-info-tint text-sev-info border-sev-info-border',
};

/** Solid severity colour for dots and edge bars (background). */
export const SEV_BAR: Record<Severity, string> = {
  critical: 'bg-sev-critical-solid',
  high: 'bg-sev-high-solid',
  medium: 'bg-sev-medium-solid',
  low: 'bg-sev-low-solid',
  info: 'bg-sev-info-solid',
};

/** Solid severity colour as an SVG fill. */
export const SEV_FILL: Record<Severity, string> = {
  critical: 'fill-sev-critical-solid',
  high: 'fill-sev-high-solid',
  medium: 'fill-sev-medium-solid',
  low: 'fill-sev-low-solid',
  info: 'fill-sev-info-solid',
};

export const SEV_TEXT_KEY: Record<Severity, MessageKey> = {
  critical: 'severity.critical',
  high: 'severity.high',
  medium: 'severity.medium',
  low: 'severity.low',
  info: 'severity.info',
};

/** Legacy spike states (kept for the `components/` shims). */
export const STATE_KEY: Record<Exclude<FindingState, ''>, MessageKey> = {
  excluded: 'findings.state.excluded',
  temp: 'findings.state.temp',
  ack: 'findings.state.ack',
};

export type Tier = 1 | 2 | 3 | 4;

/** Tinted background + text-safe ink for tier badges (tier colours are non-text: 3:1 only, so text stays ink). */
export const TIER_CHIP: Record<Tier, string> = {
  1: 'bg-tier-1-tint text-heading border-hairline',
  2: 'bg-tier-2-tint text-heading border-hairline',
  3: 'bg-tier-3-tint text-heading border-hairline',
  4: 'bg-tier-4-tint text-heading border-hairline',
};
export const TIER_BAR: Record<Tier, string> = { 1: 'bg-tier-1', 2: 'bg-tier-2', 3: 'bg-tier-3', 4: 'bg-tier-4' };
export const TIER_FILL: Record<Tier, string> = { 1: 'fill-tier-1', 2: 'fill-tier-2', 3: 'fill-tier-3', 4: 'fill-tier-4' };
export const TIER_STROKE: Record<Tier, string> = { 1: 'stroke-tier-1', 2: 'stroke-tier-2', 3: 'stroke-tier-3', 4: 'stroke-tier-4' };
export const TIER_KEY: Record<Tier, MessageKey> = {
  1: 'kit.data.tier.1',
  2: 'kit.data.tier.2',
  3: 'kit.data.tier.3',
  4: 'kit.data.tier.4',
};

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'neutral';

export const STATUS_CHIP: Record<StatusTone, string> = {
  success: 'bg-success-tint text-success border-success-border',
  warning: 'bg-warning-tint text-warning border-warning-border',
  danger: 'bg-danger-tint text-danger border-danger-border',
  info: 'bg-info-tint text-info border-info-border',
  accent: 'bg-accent-tint text-accent border-transparent',
  neutral: 'bg-sunken text-muted border-hairline',
};

export const STATUS_DOT: Record<StatusTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  accent: 'bg-accent',
  neutral: 'bg-subtle',
};
