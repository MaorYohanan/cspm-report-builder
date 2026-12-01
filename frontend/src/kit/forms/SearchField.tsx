import { forwardRef, useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { useControllable } from '../shared/useControllable';
import { mergeRefs } from './hooks';
import { KitIcon } from './icons';
import { Input } from './Input';
import { useHotkeys } from './useHotkeys';

export interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'value' | 'defaultValue' | 'onChange' | 'type'> {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Fired when the clear button or Escape empties the field. */
  onClear?: () => void;
  /** Slot at the end while the field is empty, e.g. <Kbd>/</Kbd>. */
  shortcutHint?: ReactNode;
  /** Global key that focuses the field (ignored while typing elsewhere), e.g. "/". */
  focusHotkey?: string;
  inputSize?: 'md' | 'sm';
  wrapperClassName?: string;
}

export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { value, defaultValue = '', onValueChange, onClear, shortcutHint, focusHotkey, inputSize, wrapperClassName, className, onKeyDown, ...rest },
  ref,
) {
  const { t } = useI18n();
  const [text, setText] = useControllable(value, defaultValue, onValueChange);
  const innerRef = useRef<HTMLInputElement>(null);

  useHotkeys(
    focusHotkey ?? '/',
    (e) => {
      e.preventDefault();
      innerRef.current?.focus();
    },
    { enabled: !!focusHotkey },
  );

  const clear = () => {
    setText('');
    onClear?.();
    innerRef.current?.focus();
  };

  return (
    <Input
      ref={mergeRefs(ref, innerRef)}
      type="search"
      role="searchbox"
      enterKeyHint="search"
      autoComplete="off"
      inputSize={inputSize}
      {...rest}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (!e.defaultPrevented && e.key === 'Escape' && text) {
          e.preventDefault();
          e.stopPropagation();
          clear();
        }
      }}
      startAdornment={<KitIcon name="search" size={16} />}
      endAdornment={
        text ? (
          <button
            type="button"
            onClick={clear}
            aria-label={t('kit.forms.clear')}
            className="kit-focus-inset grid size-6 place-items-center rounded-sm text-muted [--kit-radius:var(--radius-sm)] hover:bg-hover hover:text-ink"
          >
            <KitIcon name="x" size={14} />
          </button>
        ) : (
          shortcutHint
        )
      }
      className={cx('kit-search', className)}
      wrapperClassName={wrapperClassName}
    />
  );
});
