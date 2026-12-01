import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { useFieldControl } from './fieldContext';
import { KitIcon, Spinner } from './icons';
import { Input } from './Input';
import { POPUP } from './styles';

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface ComboboxProps {
  options: readonly ComboboxOption[];
  /** Selected option value, or null for none. */
  value: string | null;
  onValueChange: (value: string | null, option: ComboboxOption | null) => void;
  /** Fires on every keystroke. For async sources, fetch here (debounce in the caller), then pass new `options`. */
  onInputChange?: (query: string) => void;
  /** Local filter. Pass `false` when the options already come filtered from the server. */
  filter?: false | ((option: ComboboxOption, query: string) => boolean);
  /** Shows a loading row in the popup and aria-busy on the listbox. */
  loading?: boolean;
  /** Label to show for `value` when that option is not (yet) in `options`, e.g. before the first fetch. */
  selectedLabel?: string;
  clearable?: boolean;
  placeholder?: string;
  emptyText?: string;
  loadingText?: string;
  id?: string;
  invalid?: boolean;
  required?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-describedby'?: string;
  className?: string;
}

const defaultFilter = (o: ComboboxOption, q: string) => `${o.label} ${o.description ?? ''} ${o.value}`.toLowerCase().includes(q.trim().toLowerCase());

/**
 * Single-select typeahead (WAI-ARIA combobox with a listbox popup). Focus never leaves the input; the active option is
 * exposed through aria-activedescendant. Popup is a Radix Popover (portal, collision-aware, RTL-aware placement).
 */
export function Combobox(props: ComboboxProps) {
  const { options, value, onValueChange, onInputChange, filter, loading, selectedLabel, clearable, placeholder, emptyText, loadingText, className } = props;
  const { t } = useI18n();
  const f = useFieldControl({ id: props.id, invalid: props.invalid, required: props.required, disabled: props.disabled, 'aria-describedby': props['aria-describedby'] });
  const listboxId = `${useId()}-listbox`;
  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [cached, setCached] = useState<ComboboxOption | null>(null);

  const selected = options.find((o) => o.value === value) ?? (cached && cached.value === value ? cached : null);
  const displayLabel = selected?.label ?? (value !== null ? (selectedLabel ?? '') : '');

  const visible = useMemo(() => {
    if (filter === false || query === null || query.trim() === '') return options;
    return options.filter((o) => (filter ?? defaultFilter)(o, query));
  }, [options, filter, query]);

  const optionId = (i: number) => `${listboxId}-opt-${i}`;
  const activeValid = active >= 0 && active < visible.length;

  useEffect(() => {
    if (!open || !activeValid) return;
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' });
  });

  const close = () => {
    setOpen(false);
    setQuery(null);
    setActive(-1);
  };

  const commit = (o: ComboboxOption | null) => {
    setCached(o);
    onValueChange(o ? o.value : null, o);
    close();
    inputRef.current?.focus();
  };

  const openList = (startAt?: 'selected' | 'last') => {
    setOpen(true);
    if (!startAt) return;
    const sel = visible.findIndex((o) => o.value === value);
    setActive(startAt === 'last' ? visible.length - 1 : sel >= 0 ? sel : visible.findIndex((o) => !o.disabled));
  };

  const move = (delta: 1 | -1) => {
    let i = active;
    for (let step = 0; step < visible.length; step++) {
      i = i + delta;
      if (i < 0 || i >= visible.length) return;
      if (!visible[i]?.disabled) {
        setActive(i);
        return;
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) openList('selected');
      else move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) openList('last');
      else move(-1);
    } else if (e.key === 'Enter' && open && activeValid) {
      e.preventDefault();
      const o = visible[active];
      if (o && !o.disabled) commit(o);
    } else if (e.key === 'Tab') {
      close();
    }
  };

  const showClear = clearable && value !== null && !f.disabled;
  const popupVisible = open && !f.disabled;

  return (
    <Popover.Root
      open={popupVisible}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <Popover.Anchor asChild>
        <div ref={anchorRef} className={cx('relative min-w-0', className)}>
          <Input
            ref={inputRef}
            id={f.id}
            role="combobox"
            aria-expanded={popupVisible && visible.length > 0}
            aria-controls={popupVisible && visible.length > 0 ? listboxId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={popupVisible && activeValid ? optionId(active) : undefined}
            aria-label={props['aria-label']}
            aria-describedby={f.describedBy}
            autoComplete="off"
            invalid={f.invalid}
            required={f.required}
            disabled={f.disabled}
            placeholder={placeholder}
            value={query ?? displayLabel}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setActive(0);
              onInputChange?.(e.target.value);
            }}
            onKeyDown={onKeyDown}
            onClick={() => !f.disabled && setOpen(true)}
            onBlur={(e) => {
              // Options are not focusable, so any blur that leaves the control closes the popup.
              if (!(e.relatedTarget instanceof Node) || !anchorRef.current?.contains(e.relatedTarget)) close();
            }}
            endAdornment={
              <>
                {loading && <Spinner size={14} className="text-muted" />}
                {showClear && (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={t('kit.forms.clear')}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commit(null)}
                    className="kit-focus-inset grid size-6 place-items-center rounded-sm text-muted [--kit-radius:var(--radius-sm)] hover:bg-hover hover:text-ink"
                  >
                    <KitIcon name="x" size={14} />
                  </button>
                )}
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={t('kit.forms.combobox.toggle')}
                  disabled={f.disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (open) close();
                    else {
                      inputRef.current?.focus();
                      openList('selected');
                    }
                  }}
                  className="kit-focus-inset grid size-6 place-items-center rounded-sm text-muted [--kit-radius:var(--radius-sm)] hover:bg-hover hover:text-ink disabled:hover:bg-transparent"
                >
                  <KitIcon name="chevronDown" size={16} />
                </button>
              </>
            }
          />
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          role="presentation"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (e.target instanceof Node && anchorRef.current?.contains(e.target)) e.preventDefault();
          }}
          onMouseDown={(e) => e.preventDefault()}
          className={cx(POPUP, 'kit-anim-pop z-dropdown w-[var(--radix-popover-trigger-width)] overflow-hidden p-1')}
        >
          {visible.length > 0 && (
          <div
            id={listboxId}
            role="listbox"
            aria-label={props['aria-label'] ?? placeholder ?? t('kit.forms.combobox.toggle')}
            aria-busy={loading || undefined}
            className="max-h-[min(var(--radix-popover-content-available-height),280px)] overflow-y-auto"
          >
            {visible.map((o, i) => (
              <div
                key={o.value}
                id={optionId(i)}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                data-highlighted={i === active || undefined}
                data-chosen={o.value === value || undefined}
                onMouseMove={() => i !== active && !o.disabled && setActive(i)}
                onClick={() => !o.disabled && commit(o)}
                className="pick-item flex cursor-default items-center gap-2 rounded-sm px-2.5 py-2 text-[length:var(--fs-ui)] aria-disabled:text-subtle"
              >
                {o.icon}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{o.label}</span>
                  {o.description && <span className="truncate text-xs text-muted">{o.description}</span>}
                </span>
                {o.value === value && <KitIcon name="check" size={16} className="text-accent" />}
              </div>
            ))}
          </div>
          )}
          {loading && (
            <div role="status" className="flex items-center gap-2 px-2.5 py-2 text-sm text-muted">
              <Spinner size={14} />
              {loadingText ?? t('kit.forms.combobox.loading')}
            </div>
          )}
          {!loading && visible.length === 0 && (
            <div role="status" className="px-2.5 py-3 text-sm text-muted">
              {emptyText ?? t('kit.forms.combobox.empty')}
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
