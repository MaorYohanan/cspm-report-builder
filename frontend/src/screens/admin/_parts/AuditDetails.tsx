import { useState } from 'react';
import { useI18n } from '../../../i18n';
import { Button } from '../../../kit/forms';
import { toast } from '../../../kit/overlays';
import type { AuditEvent } from '../../../mocks';
import { auditDetails } from '../../../mocks/ext-governance-admin';
import { GIcon } from '../../governance/_parts/common/GIcon';
import { Mono } from '../../governance/_parts/common/bits';

/** Expanded row: the event summary and its pretty-printed JSON details with a copy button. */
export function AuditDetails({ event, id }: { event: AuditEvent; id: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const json = JSON.stringify(auditDetails(event), null, 2);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      /* clipboard unavailable (insecure context): the toast still confirms the intent in the mock */
    }
    setCopied(true);
    toast.success(t('scr.admin-audit.copied'));
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div id={id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-6">
      <div className="flex min-w-0 flex-col gap-2">
        <h4 className="text-sm font-semibold text-muted">{t('scr.admin-audit.details.summary')}</h4>
        <p className="text-md text-ink">
          <bdi dir="auto">{event.details}</bdi>
        </p>
        <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">{t('scr.admin-audit.details.eventId')}</dt>
          <dd>
            <Mono>{event.id}</Mono>
          </dd>
          <dt className="text-muted">{t('scr.admin-audit.col.entity')}</dt>
          <dd className="min-w-0">
            <Mono wrap>
              {event.entity.type}:{event.entity.id}
            </Mono>
          </dd>
        </dl>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-muted">{t('scr.admin-audit.details.json')}</h4>
          <Button size="sm" variant="secondary" iconStart={<GIcon name={copied ? 'check' : 'copy'} size={14} />} onClick={() => void copy()}>
            {copied ? t('scr.ga.copied') : t('scr.admin-audit.details.copy')}
          </Button>
        </div>
        <pre dir="ltr" className="max-h-64 overflow-auto rounded-md border border-hairline bg-surface p-3 text-start font-mono text-xs leading-5 text-ink" tabIndex={0} aria-label={t('scr.admin-audit.details.json')}>
          {json}
        </pre>
      </div>
    </div>
  );
}
