import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { useMediaQuery, useStoredString } from './hooks';
import { Icon } from './Icon';

export interface PreviewRailProps {
  title: string;
  children: ReactNode;
  /** Below this viewport width the rail starts folded to a strip (until the user opens it). Default 1440. */
  foldBelow?: number;
  width?: number;
  /** Storage id: the user's choice is remembered under `cspm2_rail_<id>`. */
  id?: string;
  className?: string;
}

/**
 * Collapsible container at the inline-end of a page (live report preview, details). Folds to a 44px strip on
 * viewports narrower than `foldBelow`; an explicit user choice (button) overrides the automatic behaviour.
 */
export function PreviewRail({ title, children, foldBelow = 1440, width = 320, id = 'preview', className }: PreviewRailProps) {
  const { t } = useI18n();
  const wide = useMediaQuery(`(min-width: ${foldBelow}px)`);
  const [choice, setChoice] = useStoredString(`cspm2_rail_${id}`, 'auto');
  const open = choice === 'open' ? true : choice === 'closed' ? false : wide;
  const bodyId = `rail-${id}`;

  if (!open) {
    return (
      <aside aria-label={title} className={cx('flex w-11 shrink-0 flex-col items-center gap-3 border-s border-hairline bg-surface py-3', className)}>
        <button
          type="button"
          onClick={() => setChoice('open')}
          aria-expanded={false}
          aria-label={t('kit.layout.rail.expand')}
          className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-heading"
        >
          <Icon name="panel-end" directional width={18} height={18} />
        </button>
        <span aria-hidden="true" className="text-sm font-semibold text-muted [writing-mode:vertical-rl]">
          {title}
        </span>
      </aside>
    );
  }
  return (
    <aside aria-label={title} className={cx('flex shrink-0 flex-col border-s border-hairline bg-surface', className)} style={{ inlineSize: width }}>
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-hairline px-4">
        <h2 className="truncate text-md font-semibold text-heading">{title}</h2>
        <button
          type="button"
          onClick={() => setChoice('closed')}
          aria-expanded
          aria-controls={bodyId}
          aria-label={t('kit.layout.rail.collapse')}
          className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-heading"
        >
          <Icon name="panel-end" directional width={18} height={18} />
        </button>
      </header>
      <div id={bodyId} className="min-h-0 flex-1 overflow-auto p-4">
        {children}
      </div>
    </aside>
  );
}
