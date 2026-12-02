import { useState } from 'react';
import { useI18n } from '../../../i18n';
import { Banner } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { toast } from '../../../kit/overlays';
import type { AuditEventLive } from '../../../api/domain';
import { GIcon } from '../../governance/_parts/common/GIcon';
import { Mono } from '../../governance/_parts/common/bits';
import { detailsView, hasFindingDeleteCaveat } from './audit';
import { useActionLabel, useEntityLabel } from './auditLabels';

/**
 * Expanded row, like the legacy panel: the raw action key, the source IP (null for system events), the User-Agent
 * (inert text) and the details exactly as the API returns them (JSON, plain text or null), plus the `finding.delete` caveat.
 */
export function AuditDetails({ event, id }: { event: AuditEventLive; id: string }) {
  const { t } = useI18n();
  const actionLabel = useActionLabel();
  const entityLabel = useEntityLabel();
  const [copied, setCopied] = useState(false);
  const view = detailsView(event.details);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(view.text);
    } catch {
      /* clipboard unavailable (insecure context): the toast still confirms the intent in the mock */
    }
    setCopied(true);
    toast.success(t(view.kind === 'json' ? 'scr.admin-audit.copied' : 'scr.admin-audit.copiedText'));
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div id={id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-6">
      <div className="flex min-w-0 flex-col gap-2">
        <h4 className="text-sm font-semibold text-muted">{t('scr.admin-audit.details.summary')}</h4>
        <p className="text-md text-ink">
          <bdi dir="auto">{actionLabel(event.action)}</bdi>
        </p>
        <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">{t('scr.admin-audit.details.eventId')}</dt>
          <dd>
            <Mono>{event.id}</Mono>
          </dd>
          <dt className="text-muted">{t('scr.admin-audit.details.actionKey')}</dt>
          <dd>
            <Mono>{event.action}</Mono>
          </dd>
          <dt className="text-muted">{t('scr.admin-audit.col.entity')}</dt>
          <dd className="min-w-0">
            <span className="text-muted">{entityLabel(event.entity.type)}: </span>
            <Mono wrap>{event.entity.id ?? '–'}</Mono>
          </dd>
          <dt className="text-muted">{t('scr.admin-audit.col.ip')}</dt>
          <dd>{event.ip ? <Mono>{event.ip}</Mono> : <span className="text-muted">{t('scr.admin-audit.details.noIp')}</span>}</dd>
          <dt className="text-muted">{t('scr.admin-audit.details.userAgent')}</dt>
          <dd className="min-w-0">{event.userAgent ? <Mono wrap>{event.userAgent}</Mono> : <span className="text-muted">{t('scr.admin-audit.details.noUserAgent')}</span>}</dd>
        </dl>
        {hasFindingDeleteCaveat(event.action) && (
          <Banner tone="info">
            {t('scr.admin-audit.details.findingDeleteCaveat')}
          </Banner>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-muted">{t(view.kind === 'text' ? 'scr.admin-audit.details.text' : 'scr.admin-audit.details.json')}</h4>
          {view.kind !== 'none' && (
            <Button size="sm" variant="secondary" iconStart={<GIcon name={copied ? 'check' : 'copy'} size={14} />} onClick={() => void copy()}>
              {copied ? t('scr.ga.copied') : t(view.kind === 'json' ? 'scr.admin-audit.details.copy' : 'scr.admin-audit.details.copyText')}
            </Button>
          )}
        </div>
        {view.kind === 'none' ? (
          <p className="rounded-md border border-dashed border-hairline-strong px-3 py-2 text-sm text-muted">{t('scr.admin-audit.details.none')}</p>
        ) : (
          <pre
            dir={view.kind === 'json' ? 'ltr' : 'auto'}
            className="max-h-64 overflow-auto rounded-md border border-hairline bg-surface p-3 text-start font-mono text-xs leading-5 whitespace-pre-wrap text-ink"
            tabIndex={0}
            aria-label={t(view.kind === 'text' ? 'scr.admin-audit.details.text' : 'scr.admin-audit.details.json')}
          >
            {view.text}
          </pre>
        )}
      </div>
    </div>
  );
}
