import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { DropdownMenu, type MenuEntry } from '../overlays/DropdownMenu';
import { Button, IconButton, type ButtonSize, type ButtonVariant } from './Button';
import { cx } from '../shared/cx';
import { KitIcon } from './icons';

export interface SplitButtonProps {
  /** The default action, run when the main part is pressed. */
  label: string;
  onClick: () => void;
  /** Alternative actions behind the chevron (e.g. exclude / acknowledge / temporary). */
  items: readonly MenuEntry[];
  variant?: Exclude<ButtonVariant, 'ghost'>;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  /** Accessible name for the chevron button; defaults to the "more options" catalogue string. */
  menuLabel?: string;
  iconStart?: ReactNode;
  className?: string;
}

/** Main action + chevron menu. The two halves are separate tab stops; the menu opens with Enter/Space/ArrowDown. */
export function SplitButton({ label, onClick, items, variant = 'secondary', size = 'md', loading, disabled, menuLabel, iconStart, className }: SplitButtonProps) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={label} className={cx('inline-flex', className)}>
      <Button variant={variant} size={size} loading={loading} disabled={disabled} iconStart={iconStart} onClick={onClick} className="[--kit-radius-se:0px] [--kit-radius-ee:0px] rounded-e-none">
        {label}
      </Button>
      <DropdownMenu
        items={items}
        align="end"
        trigger={
          <IconButton
            variant={variant}
            size={size}
            disabled={disabled || loading}
            aria-label={menuLabel ?? t('kit.forms.splitButton.more')}
            className={cx('[--kit-radius-ss:0px] [--kit-radius-es:0px] rounded-s-none', variant === 'secondary' ? 'border-s-0' : 'border-s-surface')}
          >
            <KitIcon name="chevronDown" size={16} />
          </IconButton>
        }
      />
    </div>
  );
}
