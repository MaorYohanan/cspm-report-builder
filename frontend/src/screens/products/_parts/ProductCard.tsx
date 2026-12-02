import type { ProductSummary } from '../../../api/domain';
import { useI18n } from '../../../i18n';
import { Badge, Card, DistributionBar, EnvChip, RiskTierBadge, Sparkline } from '../../../kit/data';
import { IconButton } from '../../../kit/forms';
import { KitIcon } from '../../../kit/forms/icons';
import { AppLink, Icon } from '../../../kit/layout';
import { DropdownMenu, type MenuEntry } from '../../../kit/overlays';
import type { ProductVersion } from '../../../mocks';
import { LocalIcon, MoreIcon, ScanStatusChip, VersionStatusBadge } from './common';
import { severityData, useRelativeDay, useTimelineHref } from './helpers';

export interface ProductRowModel {
  product: ProductSummary;
  /** Latest version of the product (draft or published). */
  latest: Pick<ProductVersion, 'version' | 'status'> | undefined;
  /** Risk of every version, oldest first. */
  trend: number[];
}

export interface ProductActions {
  canWrite: boolean;
  isAdmin: boolean;
  onEdit: (p: ProductSummary) => void;
  onDelete: (p: ProductSummary) => void;
}

/** Row/card overflow menu: open timeline, edit (writers), delete (admins, danger). */
export function ProductMenu({ product, actions }: { product: ProductSummary; actions: ProductActions }) {
  const { t } = useI18n();
  const items: MenuEntry[] = [
    { id: 'edit', label: t('scr.products-registry.action.edit'), icon: <Icon name="edit" width={16} height={16} />, onSelect: () => actions.onEdit(product), disabled: !actions.canWrite },
    ...(actions.isAdmin
      ? ([
          { id: 'sep', type: 'separator' },
          { id: 'delete', label: t('scr.products-registry.action.delete'), icon: <KitIcon name="trash" size={16} />, destructive: true, onSelect: () => actions.onDelete(product) },
        ] as MenuEntry[])
      : []),
  ];
  return (
    <DropdownMenu
      align="end"
      aria-label={t('scr.products-registry.action.menuFor', { name: product.name })}
      trigger={
        <IconButton size="sm" aria-label={t('scr.products-registry.action.menuFor', { name: product.name })} className="relative z-10">
          <MoreIcon />
        </IconButton>
      }
      items={actions.canWrite ? items : items.filter((i) => i.id !== 'edit')}
    />
  );
}

/** Registry grid card: tier edge, name (stretched link to the timeline), env, risk, trend, severity mix, version and scan. */
export function ProductCard({ model, actions }: { model: ProductRowModel; actions: ProductActions }) {
  const { t, n, date } = useI18n();
  const relDay = useRelativeDay();
  const timelineHref = useTimelineHref();
  const { product: p, latest, trend } = model;
  const nextDue = p.nextDue;
  return (
    <Card
      as="article"
      {...(latest ? { edge: { tier: p.tier } } : {})}
      className="group/card w-full transition-shadow focus-within:shadow-2 hover:shadow-2"
      title={
        <span className="flex min-w-0 items-center gap-2">
          <AppLink to={timelineHref(p.id)} className="kit-focus truncate rounded-sm after:absolute after:inset-0 after:content-[''] hover:text-accent"> 
            <bdi dir="ltr">{p.name}</bdi>
          </AppLink>
        </span>
      }
      subtitle={
        <span className="flex items-center gap-1.5">
          <Icon name="user" width={14} height={14} />
          <span className="truncate">{p.owner}</span>
        </span>
      }
      actions={<ProductMenu product={p} actions={actions} />}
    >
      <div className="flex flex-col gap-[calc(var(--gap-ui)+4px)]">
        <div className="flex items-center gap-2">
          <EnvChip env={p.env} />
          {p.cloud && <span className="text-xs text-muted">{p.cloud}</span>}
          <span className="ms-auto flex items-center gap-1.5 text-xs text-muted">
            {latest ? (
              <>
                <span className="mono-pill">v{latest.version}</span>
                <VersionStatusBadge status={latest.status} />
              </>
            ) : (
              <Badge tone="neutral" icon="minus">
                {t('scr.products-registry.card.noVersions')}
              </Badge>
            )}
          </span>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted">{t('scr.products-registry.card.risk')}</span>
            {latest ? (
              <div className="flex items-center gap-2">
                <span className="text-3xl leading-none font-bold text-heading tabular-nums">{n(p.risk)}</span>
                <RiskTierBadge tier={p.tier} />
              </div>
            ) : (
              <span className="text-3xl leading-none font-bold text-subtle" aria-label={t('scr.products-registry.card.noRisk')}>
                —
              </span>
            )}
          </div>
          {trend.length > 1 ? <Sparkline values={trend} label={t('scr.products-registry.card.trend', { name: p.name })} tone={`tier-${p.tier}`} width={96} height={32} /> : <span className="text-xs text-subtle">{t('scr.products-registry.card.noTrend')}</span>}
        </div>

        {/* The severity mix is not in the API (live mode): `severity` is then absent and nothing is claimed about the findings. */}
        {latest && p.severity && (p.openFindings ?? 0) > 0 ? (
          <DistributionBar data={severityData(p.severity, (s) => t(`severity.${s}`))} label={t('scr.products-registry.card.severityMix', { name: p.name })} legend="none" barHeight={8} />
        ) : !latest ? (
          <p className="text-xs text-muted">{t('scr.products-registry.card.noVersionsHint')}</p>
        ) : p.severity ? (
          <p className="text-xs text-muted">{t('scr.products-registry.card.noFindings')}</p>
        ) : null}

        <div className="flex items-center justify-between gap-2 border-t border-hairline pt-3 text-sm">
          <span className="flex min-w-0 items-center gap-1.5 text-muted">
            <LocalIcon name="history" size={14} />
            {p.lastPublishedAt ? (
              <span className="truncate" title={date(p.lastPublishedAt)}>
                {t('scr.products-registry.card.lastScan', { when: relDay(p.lastPublishedAt) })}
              </span>
            ) : (
              <span>{t('scr.products-registry.card.neverScanned')}</span>
            )}
          </span>
          <ScanStatusChip status={p.scanStatus} />
        </div>
        {nextDue && (
          <p className="-mt-1 text-xs text-muted">
            {t('scr.products-registry.card.nextDue', { date: date(nextDue) })}
          </p>
        )}
      </div>
    </Card>
  );
}
