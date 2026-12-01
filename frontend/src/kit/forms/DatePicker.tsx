import * as Popover from '@radix-ui/react-popover';
import { useId, useRef, useState } from 'react';
import { DayPicker, type ChevronProps } from 'react-day-picker';
import { enGB, he } from 'react-day-picker/locale';
import { useI18n } from '../../i18n';
import { Button } from './Button';
import { cx } from '../shared/cx';
import { useFieldControl } from './fieldContext';
import { KitIcon } from './icons';
import { Input } from './Input';
import { formatDateInput, parseDateInput } from './dateInput';
import { POPUP } from './styles';

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export interface DatePickerProps {
  value: Date | null;
  onChange: (value: Date | null) => void;
  min?: Date;
  max?: Date;
  id?: string;
  invalid?: boolean;
  required?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-describedby'?: string;
  className?: string;
}

function CalendarChevron({ orientation = 'up', className }: ChevronProps) {
  const name = orientation === 'up' ? 'chevronUp' : orientation === 'down' ? 'chevronDown' : null;
  if (name) return <KitIcon name={name} size={16} className={className} />;
  // DayPicker already passes the orientation it wants for the current dir, so draw it literally (no RTL flip).
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={orientation.startsWith('r') ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'} />
    </svg>
  );
}

const CLASS_NAMES = {
  root: 'text-[length:var(--fs-ui)] text-ink',
  months: 'relative flex flex-col',
  month: 'flex flex-col gap-2',
  month_caption: 'flex h-8 items-center justify-center text-md font-semibold text-heading',
  caption_label: 'text-md font-semibold',
  nav: 'absolute inset-x-0 top-0 z-base flex h-8 items-center justify-between',
  button_previous: 'kit-focus grid size-8 cursor-pointer place-items-center rounded-md text-muted hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:text-subtle',
  button_next: 'kit-focus grid size-8 cursor-pointer place-items-center rounded-md text-muted hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:text-subtle',
  month_grid: 'border-collapse',
  weekday: 'size-9 text-center text-xs font-medium text-muted',
  day: 'p-0 text-center',
  day_button: 'kit-focus-inset size-9 cursor-pointer rounded-md tabular-nums hover:bg-hover',
  today: '[&>button]:border [&>button]:border-accent [&>button]:font-bold [&>button]:text-accent',
  selected: '[&>button]:bg-accent [&>button]:text-on-accent [&>button]:hover:bg-accent-hover [&>button]:hover:text-on-accent',
  outside: '[&>button]:text-subtle',
  disabled: '[&>button]:cursor-not-allowed [&>button]:text-subtle [&>button]:line-through [&>button]:hover:bg-transparent',
  hidden: 'invisible',
} as const;

/**
 * Typed dd/mm/yyyy input (the always-available fallback) plus a calendar popover (react-day-picker, he/en locale,
 * mirrored in RTL, keyboard: arrows, PageUp/PageDown, Home/End, Enter). The value is a local-midnight Date.
 */
export function DatePicker({ value, onChange, min, max, className, ...rest }: DatePickerProps) {
  const { t, dir, lang } = useI18n();
  const f = useFieldControl({ id: rest.id, invalid: rest.invalid, required: rest.required, disabled: rest.disabled, 'aria-describedby': rest['aria-describedby'] });
  const errorId = useId();
  const anchorRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value ? formatDateInput(value) : '');
  const [badFormat, setBadFormat] = useState(false);
  const [prevTime, setPrevTime] = useState<number | null>(value ? value.getTime() : null);

  // Derived state: when the parent changes the date, mirror it into the text box.
  const time = value ? value.getTime() : null;
  if (time !== prevTime) {
    setPrevTime(time);
    setText(value ? formatDateInput(value) : '');
    setBadFormat(false);
  }

  const inRange = (d: Date) => (!min || d >= startOfDay(min)) && (!max || d <= startOfDay(max));

  const commitText = () => {
    if (text.trim() === '') {
      setBadFormat(false);
      if (value) onChange(null);
      return;
    }
    const d = parseDateInput(text);
    if (!d || !inRange(d)) {
      setBadFormat(true);
      return;
    }
    setBadFormat(false);
    setText(formatDateInput(d));
    if (!value || value.getTime() !== d.getTime()) onChange(d);
  };

  const pick = (d: Date | null) => {
    onChange(d);
    setBadFormat(false);
    setOpen(false);
  };

  const invalid = f.invalid || badFormat;
  const describedBy = [f.describedBy, badFormat ? errorId : null].filter(Boolean).join(' ') || undefined;
  const today = startOfDay(new Date());

  return (
    <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Anchor asChild>
          <div ref={anchorRef}>
            <Input
              ref={inputRef}
              id={f.id}
              inputMode="numeric"
              autoComplete="off"
              placeholder={t('kit.forms.date.placeholder')}
              aria-label={rest['aria-label']}
              aria-describedby={describedBy}
              invalid={invalid}
              required={f.required}
              disabled={f.disabled}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (badFormat) setBadFormat(false);
              }}
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitText();
                } else if (e.key === 'ArrowDown' && e.altKey) {
                  e.preventDefault();
                  setOpen(true);
                }
              }}
              endAdornment={
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    disabled={f.disabled}
                    aria-label={t('kit.forms.date.open')}
                    className="kit-focus-inset grid size-7 place-items-center rounded-sm text-muted [--kit-radius:var(--radius-sm)] hover:bg-hover hover:text-ink disabled:hover:bg-transparent"
                  >
                    <KitIcon name="calendar" size={16} />
                  </button>
                </Popover.Trigger>
              }
            />
          </div>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            ref={contentRef}
            role="dialog"
            aria-label={t('kit.forms.date.dialog')}
            align="start"
            sideOffset={6}
            collisionPadding={8}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              const btn = contentRef.current?.querySelector<HTMLButtonElement>('[role="grid"] button:not([tabindex="-1"]):not(:disabled)');
              btn?.focus();
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              inputRef.current?.focus();
            }}
            onInteractOutside={(e) => {
              if (e.target instanceof Node && anchorRef.current?.contains(e.target)) e.preventDefault();
            }}
            className={cx(POPUP, 'kit-anim-pop z-dropdown w-fit p-3')}
          >
            <DayPicker
              mode="single"
              required
              selected={value ?? undefined}
              onSelect={(d) => d && pick(d)}
              defaultMonth={value ?? today}
              locale={lang === 'he' ? he : enGB}
              dir={dir}
              showOutsideDays
              fixedWeeks
              disabled={[...(min ? [{ before: startOfDay(min) }] : []), ...(max ? [{ after: startOfDay(max) }] : [])]}
              startMonth={min}
              endMonth={max}
              classNames={CLASS_NAMES}
              components={{ Chevron: CalendarChevron }}
              labels={{ labelPrevious: () => t('kit.forms.date.prevMonth'), labelNext: () => t('kit.forms.date.nextMonth') }}
            />
            <div className="mt-2 flex items-center justify-between border-t border-hairline pt-2">
              <Button size="sm" variant="ghost" disabled={!inRange(today)} onClick={() => pick(today)}>
                {t('kit.forms.date.today')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => pick(null)}>
                {t('kit.forms.clear')}
              </Button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {badFormat && (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger">
          {t('kit.forms.date.invalid')}
        </p>
      )}
    </div>
  );
}
