import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { KitIcon } from './icons';

export type ChipTone = 'neutral' | 'critical' | 'high' | 'medium' | 'low' | 'info' | 'accent';

/** Static maps so Tailwind sees the literal class names. `on` = pressed state, `dot` = decorative colour marker. */
const TONES: Record<ChipTone, { on: string; dot: string }> = {
  neutral: { on: 'border-accent bg-accent-tint text-heading', dot: 'bg-muted' },
  accent: { on: 'border-accent bg-accent-tint text-heading', dot: 'bg-accent' },
  critical: { on: 'border-sev-critical-border bg-sev-critical-tint text-sev-critical', dot: 'bg-sev-critical-solid' },
  high: { on: 'border-sev-high-border bg-sev-high-tint text-sev-high', dot: 'bg-sev-high-solid' },
  medium: { on: 'border-sev-medium-border bg-sev-medium-tint text-sev-medium', dot: 'bg-sev-medium-solid' },
  low: { on: 'border-sev-low-border bg-sev-low-tint text-sev-low', dot: 'bg-sev-low-solid' },
  info: { on: 'border-sev-info-border bg-sev-info-tint text-sev-info', dot: 'bg-sev-info-solid' },
};

export interface ChipFilterProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children'> {
  pressed: boolean;
  onPressedChange?: (pressed: boolean) => void;
  label: ReactNode;
  count?: number;
  tone?: ChipTone;
  /** Replaces the default tone dot (e.g. an icon). Decorative. */
  marker?: ReactNode;
}

/** Toggleable filter chip (aria-pressed). Colour is never the only signal: label text + marker + count. */
export const ChipFilter = forwardRef<HTMLButtonElement, ChipFilterProps>(function ChipFilter(
  { pressed, onPressedChange, label, count, tone = 'neutral', marker, className, onClick, ...rest },
  ref,
) {
  const { n } = useI18n();
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={pressed}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) onPressedChange?.(!pressed);
      }}
      className={cx(
        'kit-focus inline-flex min-h-[var(--control-h-sm)] cursor-pointer items-center gap-1.5 rounded-pill border px-3 text-sm font-medium whitespace-nowrap [--kit-radius:var(--radius-pill)] transition-colors duration-[var(--dur-fast)]',
        pressed ? TONES[tone].on : 'border-control bg-surface text-ink hover:border-row-hover-bar hover:bg-hover',
        'disabled:cursor-not-allowed disabled:border-hairline disabled:bg-sunken disabled:text-subtle',
        className,
      )}
      {...rest}
    >
      {marker ?? <span aria-hidden="true" className={cx('size-2 shrink-0 rounded-pill', TONES[tone].dot)} />}
      {label}
      {count !== undefined && <span className="text-xs font-semibold tabular-nums">{n(count)}</span>}
      {pressed && <KitIcon name="check" size={13} strokeWidth={2.4} />}
    </button>
  );
});

export interface ChipOption {
  value: string;
  label: ReactNode;
  count?: number;
  tone?: ChipTone;
  marker?: ReactNode;
  disabled?: boolean;
  /** Plain-text name when `label` is not text (used as aria-label). */
  'aria-label'?: string;
}

export interface ChipGroupProps {
  options: readonly ChipOption[];
  value: readonly string[];
  onValueChange: (value: string[]) => void;
  /** 'single' keeps at most one chip pressed (click the active chip to clear). Default 'multiple'. */
  selection?: 'single' | 'multiple';
  'aria-label': string;
  /** Show "n selected" and a clear-all button after the chips while something is selected. */
  showSummary?: boolean;
  className?: string;
}

/** Group of ChipFilter buttons with an optional "n selected / clear all" summary (announced politely). */
export function ChipGroup({ options, value, onValueChange, selection = 'multiple', showSummary, className, ...rest }: ChipGroupProps) {
  const { t, tp } = useI18n();
  const toggle = (v: string, pressed: boolean) => {
    if (selection === 'single') onValueChange(pressed ? [v] : []);
    else onValueChange(pressed ? [...value, v] : value.filter((x) => x !== v));
  };
  return (
    <div role="group" aria-label={rest['aria-label']} className={cx('flex flex-wrap items-center gap-2', className)}>
      {options.map((o) => (
        <ChipFilter
          key={o.value}
          pressed={value.includes(o.value)}
          onPressedChange={(p) => toggle(o.value, p)}
          label={o.label}
          count={o.count}
          tone={o.tone}
          marker={o.marker}
          disabled={o.disabled}
          aria-label={o['aria-label']}
        />
      ))}
      {showSummary && (
        <span aria-live="polite" className="flex items-center gap-2 text-sm text-muted">
          {value.length > 0 && (
            <>
              <span>{tp('kit.forms.chips.selected', value.length)}</span>
              <button
                type="button"
                onClick={() => onValueChange([])}
                className="kit-focus rounded-sm font-medium text-accent underline underline-offset-2 hover:text-accent-hover"
              >
                {t('kit.forms.chips.clearAll')}
              </button>
            </>
          )}
        </span>
      )}
    </div>
  );
}
