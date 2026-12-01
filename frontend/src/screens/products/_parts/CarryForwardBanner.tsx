import { useI18n } from '../../../i18n';
import { Badge, StateBadge } from '../../../kit/data';
import { Icon, useStoredString } from '../../../kit/layout';
import { cx } from '../../../kit/shared/cx';

/**
 * Explains the carry-forward semantics once, in place: the four stored kinds (exclude, acknowledge, dropped, temporary), the
 * matching order (rule key first, title as fallback) and what removing an entry also does. Collapsible; the choice is remembered.
 */
export function CarryForwardBanner() {
  const { t } = useI18n();
  const [state, setState] = useStoredString('cspm2_memory_help', 'open');
  const open = state !== 'closed';
  const kinds = [
    { id: 'exclude', badge: <StateBadge state="excluded" />, body: t('scr.product-memory.help.exclude') },
    { id: 'acknowledge', badge: <StateBadge state="acknowledged" />, body: t('scr.product-memory.help.acknowledge') },
    {
      id: 'dropped',
      badge: (
        <Badge tone="neutral" icon="x-circle">
          {t('scr.product-memory.kind.dropped')}
        </Badge>
      ),
      body: t('scr.product-memory.help.dropped'),
    },
    { id: 'temporary', badge: <StateBadge state="temporary" />, body: t('scr.product-memory.help.temporary') },
  ];
  return (
    <section aria-labelledby="memory-help-title" className="rounded-lg border border-info-border bg-info-tint">
      <header className="flex items-center gap-3 px-4 py-3">
        <Icon name="info" className="text-info" />
        <h2 id="memory-help-title" className="flex-1 text-md font-semibold text-heading">
          {t('scr.product-memory.help.title')}
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="memory-help-body"
          onClick={() => setState(open ? 'closed' : 'open')}
          className="kit-focus inline-flex items-center gap-1 rounded-sm px-2 py-1 text-sm font-medium text-heading hover:bg-hover"
        >
          {open ? t('scr.product-memory.help.hide') : t('scr.product-memory.help.show')}
          <Icon name="chevron-down" width={16} height={16} className={cx('transition-transform', open && 'rotate-180')} />
        </button>
      </header>
      {open && (
        <div id="memory-help-body" className="flex flex-col gap-3 px-4 pb-4">
          <ul className="grid grid-cols-4 gap-3">
            {kinds.map((k) => (
              <li key={k.id} className="flex flex-col items-start gap-2 rounded-md bg-surface p-3">
                {k.badge}
                <p className="text-sm text-ink">{k.body}</p>
              </li>
            ))}
          </ul>
          <p className="flex items-start gap-2 text-sm text-ink">
            <Icon name="link" width={15} height={15} className="mt-0.5 text-info" />
            {t('scr.product-memory.help.matching')}
          </p>
          <p className="flex items-start gap-2 text-sm text-ink">
            <Icon name="info" width={15} height={15} className="mt-0.5 text-info" />
            {t('scr.product-memory.help.removal')}
          </p>
        </div>
      )}
    </section>
  );
}
