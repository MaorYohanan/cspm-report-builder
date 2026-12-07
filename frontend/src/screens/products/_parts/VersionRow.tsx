import { useI18n } from '../../../i18n';
import { Badge, RiskTierBadge } from '../../../kit/data';
import { Button, IconButton } from '../../../kit/forms';
import { KitIcon } from '../../../kit/forms/icons';
import { Icon } from '../../../kit/layout';
import { DropdownMenu, type MenuEntry } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import type { VersionRow as VersionItem } from '../../../data';
import { LocalIcon, MoreIcon, VersionStatusBadge } from './common';
import { useVersionStamp } from './helpers';
import { RiskScoreInfo } from './RiskScoreInfo';

export interface VersionActions {
  canWrite: boolean;
  isAdmin: boolean;
  onLoad: (v: VersionItem) => void;
  onCompare: (v: VersionItem) => void;
  onJson: (v: VersionItem) => void;
  onPdf: (v: VersionItem) => void;
  /** LIVE: the PDF of this version is being made (the menu item is off and the row says so). */
  pdfBusy?: (version: string) => boolean;
  onPublish: (v: VersionItem) => void;
  onDelete: (v: VersionItem) => void;
}

const DOT: Record<number, string> = { 1: 'bg-tier-1', 2: 'bg-tier-2', 3: 'bg-tier-3', 4: 'bg-tier-4' };

/** One entry of the timeline: dot on the rail (tier colour), version + status + meta, risk, findings, notes, actions. */
export function VersionRow({ version: v, current, highlight, actions }: { version: VersionItem; current: boolean; highlight?: boolean; actions: VersionActions }) {
  const { t, n } = useI18n();
  const stamp = useVersionStamp();
  const pdfBusy = actions.pdfBusy?.(v.version) === true;
  const items: MenuEntry[] = [
    { id: 'json', label: t('scr.product-versions.row.json'), icon: <Icon name="download" width={16} height={16} />, onSelect: () => actions.onJson(v) },
    {
      id: 'pdf',
      label: t('scr.product-versions.row.pdf'),
      icon: <Icon name="file" width={16} height={16} />,
      // The PDF is rendered by the editor-only /api/render-pdf; a draft carries the draft watermark (legacy `isDraft`).
      disabled: !actions.canWrite || pdfBusy,
      ...(!actions.canWrite ? { description: t('scr.product-versions.row.pdfViewer') } : v.status === 'draft' ? { description: t('scr.product-versions.row.pdfDraft') } : {}),
      onSelect: () => actions.onPdf(v),
    },
    ...(actions.canWrite && v.status === 'draft' ? ([{ id: 'publish', label: t('scr.product-versions.row.publish'), icon: <LocalIcon name="rocket" />, onSelect: () => actions.onPublish(v) }] as MenuEntry[]) : []),
    ...(actions.isAdmin
      ? ([
          { id: 'sep', type: 'separator' },
          { id: 'delete', label: t('scr.product-versions.row.delete'), icon: <KitIcon name="trash" size={16} />, destructive: true, onSelect: () => actions.onDelete(v) },
        ] as MenuEntry[])
      : []),
  ];
  const name = `v${v.number}`;
  return (
    <li className="relative" data-testid={`version-${v.version}`}>
      <span aria-hidden="true" className={cx('absolute top-7 -start-[31px] size-3 rounded-pill ring-4 ring-base', DOT[v.tier])} />
      <div className={cx('relative grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-6 gap-y-3 overflow-hidden rounded-lg border bg-surface px-5 py-[calc(var(--pad-block)*1.33)] shadow-1', current ? 'border-accent' : 'border-hairline', highlight && 'ring-2 ring-focus')}>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-mono text-xl font-bold text-heading">
              <bdi dir="ltr">{name}</bdi>
            </h3>
            <VersionStatusBadge status={v.status} />
            {v.environment && <Badge tone="neutral">{v.environment}</Badge>}
            {current && <Badge tone="accent">{t('scr.product-versions.row.current')}</Badge>}
          </div>
          <p className="text-sm text-muted">{[stamp(v.savedAt), v.author].filter(Boolean).join(' · ')}</p>
          {pdfBusy && (
            <p role="status" data-testid={`version-pdf-busy-${v.version}`} className="text-sm font-medium text-accent">
              {t('scr.report-live-p7.versionpdf.preparing', { version: v.environment ? `${v.number} (${v.environment})` : v.number })}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <RiskTierBadge tier={v.tier} score={v.risk} />
          <RiskScoreInfo name={name} />
          {v.findingsCount !== undefined && <span className="text-sm whitespace-nowrap text-muted">{t('scr.product-versions.row.findings', { count: n(v.findingsCount) })}</span>}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" iconStart={<LocalIcon name="compare" />} onClick={() => actions.onCompare(v)} aria-label={t('scr.product-versions.row.compareNamed', { name })}>
            {t('scr.product-versions.row.compare')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => actions.onLoad(v)} aria-label={t('scr.product-versions.row.loadNamed', { name })}>
            {t('scr.product-versions.row.load')}
          </Button>
          <DropdownMenu
            align="end"
            aria-label={t('scr.product-versions.row.moreNamed', { name })}
            trigger={
              <IconButton size="sm" aria-label={t('scr.product-versions.row.moreNamed', { name })}>
                <MoreIcon />
              </IconButton>
            }
            items={items}
          />
        </div>
        {v.note && (
          <p dir="auto" className="col-span-full line-clamp-2 min-w-0 border-t border-hairline pt-3 text-md text-ink">
            {v.note}
          </p>
        )}
      </div>
    </li>
  );
}
