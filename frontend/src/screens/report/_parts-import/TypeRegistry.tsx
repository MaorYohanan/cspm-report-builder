import { useI18n } from '../../../i18n';
import { Badge, Card, CategoryBadge } from '../../../kit/data';
import { Checkbox } from '../../../kit/forms';
import { cx } from '../../../kit/shared/cx';
import { WIZ_QUERY_TYPES, loc, wizTypesFor, type WizQueryType, type WizQueryTypeId } from '../../../mocks';
import { WIZ_UNSCOPED } from '../../../mocks/wiz';

/** Capability tags of one registry entry (the same flags the other modes read). Missing capabilities are flagged in amber. */
export function CapabilityTags({ type }: { type: WizQueryType }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap items-center gap-1">
      {type.ignoreInWiz ? <Badge tone="neutral">{t('scr.report-wiz-import.cap.ignore')}</Badge> : <Badge tone="warning">{t('scr.report-wiz-import.cap.noIgnore')}</Badge>}
      {!type.findById && <Badge tone="warning">{t('scr.report-wiz-import.cap.noById')}</Badge>}
      {type.supportsPath && <Badge tone="neutral">{t('scr.report-wiz-import.cap.path')}</Badge>}
      {WIZ_UNSCOPED.has(type.id) && <Badge tone="warning" title={t('scr.report-wiz-import.cap.unscopedHint')}>{t('scr.report-wiz-import.cap.unscoped')}</Badge>}
    </span>
  );
}

interface TypeRegistryProps {
  selected: ReadonlySet<WizQueryTypeId>;
  onChange: (next: ReadonlySet<WizQueryTypeId>) => void;
  disabled?: boolean;
}

/**
 * Bulk query-type selector. The list comes from the single Wiz registry (gap G5): a type that is not available in bulk
 * is shown disabled with the reason instead of being silently missing, so the three modes can never drift apart.
 */
export function TypeRegistry({ selected, onChange, disabled }: TypeRegistryProps) {
  const { t, n, lang } = useI18n();
  const available = new Set(wizTypesFor('bulk').map((x) => x.id));
  const pickable = WIZ_QUERY_TYPES.filter((x) => available.has(x.id));
  // "All" skips a type Wiz cannot scope to the chosen subscription (legacy bulk never ran it); it can still be ticked by hand.
  const scopedOnly = pickable.filter((x) => !WIZ_UNSCOPED.has(x.id));
  const toggle = (id: WizQueryTypeId, on: boolean) => onChange(on ? new Set([...selected, id]) : new Set([...selected].filter((x) => x !== id)));

  return (
    <Card headingLevel={2}
      title={t('scr.report-wiz-import.types.title')}
      subtitle={t('scr.report-wiz-import.types.subtitle', { count: n(selected.size), total: n(pickable.length) })}
      actions={
        <span className="flex gap-3 text-sm font-medium">
          <button type="button" disabled={disabled} className="text-accent hover:underline disabled:text-subtle disabled:no-underline" onClick={() => onChange(new Set(scopedOnly.map((x) => x.id)))}>
            {t('scr.report-wiz-import.types.all')}
          </button>
          <button type="button" disabled={disabled} className="text-accent hover:underline disabled:text-subtle disabled:no-underline" onClick={() => onChange(new Set())}>
            {t('scr.report-wiz-import.types.none')}
          </button>
        </span>
      }
    >
      <ul className="grid grid-cols-2 gap-2">
        {WIZ_QUERY_TYPES.map((x) => {
          const can = available.has(x.id);
          const on = selected.has(x.id);
          return (
            <li key={x.id} className={cx('rounded-md border px-3 py-2.5 transition-colors', on ? 'border-accent bg-accent-tint' : 'border-hairline bg-surface hover:bg-hover', !can && 'bg-sunken')}>
              <Checkbox
                checked={on}
                disabled={disabled || !can}
                onCheckedChange={(v) => toggle(x.id, v)}
                label={
                  <span className="flex items-center gap-2">
                    <CategoryBadge code={x.category} />
                    <span className="font-medium">{loc(x.label, lang)}</span>
                  </span>
                }
                description={can ? <CapabilityTags type={x} /> : <span className="text-dimmed">{t('scr.report-wiz-import.types.notBulk')}</span>}
              />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
