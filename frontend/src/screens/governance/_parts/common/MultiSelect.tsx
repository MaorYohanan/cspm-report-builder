import { useI18n } from '../../../../i18n';
import { Checkbox, Button } from '../../../../kit/forms';
import { Popover } from '../../../../kit/overlays';
import { GIcon } from './GIcon';

export interface MultiOption {
  value: string;
  label: string;
  /** Optional group heading; options of one group should be adjacent. */
  group?: string;
}

export interface MultiSelectProps {
  /** Accessible name of the control and the popover. */
  label: string;
  /** Text of the trigger when nothing is selected. */
  placeholder: string;
  options: readonly MultiOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  /** Trigger text when something is selected (e.g. "3 actions"). */
  summary: (count: number) => string;
}

/**
 * Local wrapper (the kit has no multi-select): a popover of checkboxes with "clear". Gap reported in the screens
 * report; replace with a kit MultiSelect when one exists.
 */
export function MultiSelect({ label, placeholder, options, value, onChange, summary }: MultiSelectProps) {
  const { t } = useI18n();
  const toggle = (v: string, on: boolean) => onChange(on ? [...value, v] : value.filter((x) => x !== v));
  return (
    <Popover
      label={label}
      showClose
      className="w-[min(92vw,320px)] p-3"
      trigger={
        <button
          type="button"
          aria-label={`${label}: ${value.length > 0 ? summary(value.length) : placeholder}`}
          className="kit-focus flex min-h-[var(--control-h)] w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-control bg-input px-3 text-start text-[length:var(--fs-ui)] [--kit-radius:var(--radius-md)]"
        >
          <span className={value.length > 0 ? 'min-w-0 flex-1 truncate text-ink' : 'min-w-0 flex-1 truncate text-subtle'}>{value.length > 0 ? summary(value.length) : placeholder}</span>
          <GIcon name="chevron-down" size={16} className="text-muted" />
        </button>
      }
    >
      <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto pe-1">
        {options.map((o, i) => {
          const heading = o.group !== undefined && o.group !== options[i - 1]?.group ? o.group : null;
          return (
            <div key={o.value} className="flex flex-col">
              {heading && <p className="mt-2 mb-1 text-xs font-semibold text-muted first:mt-0">{heading}</p>}
              <Checkbox label={o.label} checked={value.includes(o.value)} onCheckedChange={(on) => toggle(o.value, on)} className="rounded-sm px-1 py-1 hover:bg-hover" />
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2">
        <span className="text-xs text-muted tabular-nums">{value.length > 0 ? summary(value.length) : ''}</span>
        <Button size="sm" variant="ghost" disabled={value.length === 0} onClick={() => onChange([])}>
          {t('scr.ga.multi.clear')}
        </Button>
      </div>
    </Popover>
  );
}
