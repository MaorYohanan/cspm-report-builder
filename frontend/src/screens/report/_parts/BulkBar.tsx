import { useI18n } from '../../../i18n';
import { Button, IconButton } from '../../../kit/forms';
import { DropdownMenu, type MenuEntry } from '../../../kit/overlays';
import { Icon } from '../../../kit/layout';
import { CATEGORIES, SEVERITIES, type Category, type ExceptionKind, type Priority, type Severity } from '../../../mocks';
import { LIcon } from './icons';
import { PRIORITY_OPTIONS } from './model';

export interface BulkBarProps {
  count: number;
  risk: { before: number; after: number };
  owners: string[];
  onSeverity: (s: Severity) => void;
  onPriority: (p: Priority) => void;
  onCategory: (c: Category) => void;
  onOwner: (o: string) => void;
  onDismiss: (kind: ExceptionKind) => void;
  onEnrich: () => void;
  onDelete: () => void;
  onClear: () => void;
}

/** Appears only while rows are selected: field edits, dismiss, AI enrich, delete, and the "risk after excluding these N" what-if line. */
export function BulkBar({ count, risk, owners, onSeverity, onPriority, onCategory, onOwner, onDismiss, onEnrich, onDelete, onClear }: BulkBarProps) {
  const { t, tp, n } = useI18n();
  const editItems: MenuEntry[] = [
    { id: 'sev', type: 'submenu', label: t('scr.report-findings.bulk.severity'), items: SEVERITIES.map((s) => ({ id: s, label: t(`severity.${s}`), onSelect: () => onSeverity(s) })) },
    { id: 'pri', type: 'submenu', label: t('scr.report-findings.bulk.priority'), items: PRIORITY_OPTIONS.map((p) => ({ id: p, label: p, onSelect: () => onPriority(p) })) },
    { id: 'cat', type: 'submenu', label: t('scr.report-findings.bulk.category'), items: CATEGORIES.map((c) => ({ id: c, label: c, onSelect: () => onCategory(c) })) },
    { id: 'own', type: 'submenu', label: t('scr.report-findings.bulk.owner'), items: owners.map((o) => ({ id: o, label: o, onSelect: () => onOwner(o) })) },
  ];
  const dismissItems: MenuEntry[] = [
    { id: 'exclude', label: t('scr.report-findings.dismiss.exclude'), description: t('scr.report-findings.dismiss.excludeHint'), onSelect: () => onDismiss('exclude') },
    { id: 'acknowledge', label: t('scr.report-findings.dismiss.acknowledge'), description: t('scr.report-findings.dismiss.acknowledgeHint'), onSelect: () => onDismiss('acknowledge') },
    { id: 'temporary', label: t('scr.report-findings.dismiss.temporary'), description: t('scr.report-findings.dismiss.temporaryHint'), onSelect: () => onDismiss('temporary') },
  ];
  const delta = risk.after - risk.before;

  return (
    <div role="region" aria-label={t('scr.report-findings.bulk.label')} data-testid="bulk-bar" className="flex shrink-0 flex-col gap-2 border-t border-hairline bg-surface px-4 py-3 shadow-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="me-1 text-md font-semibold text-heading" aria-live="polite">
          {tp('findings.selected', count)}
        </span>
        <DropdownMenu aria-label={t('scr.report-findings.bulk.edit')} items={editItems} trigger={<Button size="sm" variant="secondary" iconEnd={<Icon name="chevron-down" width={14} height={14} />}>{t('scr.report-findings.bulk.edit')}</Button>} />
        <DropdownMenu aria-label={t('scr.report-findings.bulk.dismiss')} items={dismissItems} trigger={<Button size="sm" variant="secondary" iconStart={<LIcon name="eyeOff" size={14} />} iconEnd={<Icon name="chevron-down" width={14} height={14} />}>{t('scr.report-findings.bulk.dismiss')}</Button>} />
        <Button size="sm" variant="secondary" iconStart={<LIcon name="sparkle" size={14} />} onClick={onEnrich}>
          {t('scr.report-findings.bulk.enrich')}
        </Button>
        <Button size="sm" variant="secondary" iconStart={<LIcon name="trash" size={14} />} onClick={onDelete} className="text-danger">
          {t('scr.report-findings.bulk.delete')}
        </Button>
        <IconButton size="sm" aria-label={t('scr.report-findings.bulk.clear')} onClick={onClear} className="ms-auto">
          <Icon name="x" width={16} height={16} />
        </IconButton>
      </div>
      <p data-testid="what-if" className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
        <span>{t('scr.report-findings.bulk.whatIf', { count: n(count) })}</span>
        <bdi dir="ltr" className="inline-flex items-center gap-1.5 font-mono font-semibold text-heading tabular-nums">
          <span>{n(risk.before)}</span>
          <span aria-hidden="true">→</span>
          <span>{n(risk.after)}</span>
        </bdi>
        <span className={delta < 0 ? 'font-medium text-success' : 'text-muted'}>{delta < 0 ? `(${n(delta)})` : t('scr.report-findings.bulk.noChange')}</span>
      </p>
    </div>
  );
}
