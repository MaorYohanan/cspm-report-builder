import { useRef, useState } from 'react';
import { useI18n } from '../../../../i18n';
import { Badge, Card, EmptyState } from '../../../../kit/data';
import { Button } from '../../../../kit/forms';
import { AppLink, Icon } from '../../../../kit/layout';
import { promptText, toast } from '../../../../kit/overlays';
import { REPORT } from '../../../../mocks';
import { formatBytes } from '../shared/format';
import { Glyph } from '../shared/icons';
import { KindIcon } from '../shared/KindIcon';
import type { ExportEntry } from './model';

/** Recent outputs of this product, linked to the Library where retention is managed. */
export function HistoryCard({ entries }: { entries: readonly ExportEntry[] }) {
  const { t, tp, lang, date } = useI18n();
  const shown = entries.slice(0, 5);
  return (
    <Card
      title={t('scr.report-export.hist.title')}
      subtitle={t('scr.report-export.hist.subtitle')}
      actions={
        <AppLink to="/mock/library/files" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          {t('scr.report-export.hist.open')}
          <Icon name="chevron" directional width={14} height={14} />
        </AppLink>
      }
    >
      {shown.length === 0 ? (
        <EmptyState compact icon="inbox" title={t('scr.report-export.hist.emptyTitle')} hint={t('scr.report-export.hist.emptyHint')} />
      ) : (
        <ul className="flex flex-col divide-y divide-hairline" aria-label={t('scr.report-export.hist.title')}>
          {shown.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2.5">
              <KindIcon kind={e.kind} className="size-8" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm break-words text-ink" dir="ltr">
                  {e.name}
                </p>
                <p className="text-xs text-muted">
                  <time dateTime={e.at}>{date(e.at, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jerusalem' })}</time>
                  <span aria-hidden="true"> · </span>
                  <bdi dir="ltr">{formatBytes(e.sizeBytes, lang)}</bdi>
                </p>
              </div>
              <Badge tone={e.daysLeft < 7 ? 'warning' : 'neutral'} icon="clock">
                {tp('scr.report-export.hist.daysLeft', e.daysLeft)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface ServerCardProps {
  canWrite: boolean;
  onSaved: (entry: ExportEntry) => void;
}

/** Save to the server, import a CSV, load a baseline for comparison (all write actions, disabled for viewers). */
export function ServerCard({ canWrite, onSaved }: ServerCardProps) {
  const { t } = useI18n();
  const csvRef = useRef<HTMLInputElement>(null);
  const baseRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [baseline, setBaseline] = useState<string | null>(null);

  const saveToServer = async () => {
    const name = await promptText({
      title: t('scr.report-export.srv.promptTitle'),
      message: t('scr.report-export.srv.promptMessage'),
      label: t('scr.report-export.srv.promptLabel'),
      defaultValue: `${REPORT.productId}-${REPORT.version}${REPORT.status === 'draft' ? '-draft' : ''}.json`,
      required: true,
      validate: (v) => (/[\\/:*?"<>|]/.test(v) ? t('scr.report-export.srv.badName') : null),
      confirmLabel: t('common.save'),
    });
    if (!name) return;
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      onSaved({ id: `state-${Date.now()}`, name: name.trim(), kind: 'state', at: new Date().toISOString(), sizeBytes: 1_482_000, daysLeft: 30 });
      toast.success(t('scr.report-export.srv.saved', { name: name.trim() }));
    }, 800);
  };

  return (
    <Card title={t('scr.report-export.srv.title')} subtitle={t('scr.report-export.srv.subtitle')}>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={saving} disabled={!canWrite} iconStart={<Glyph name="server" size={16} />} onClick={() => void saveToServer()}>
          {t('scr.report-export.srv.save')}
        </Button>
        <Button disabled={!canWrite} iconStart={<Glyph name="table" size={16} />} onClick={() => csvRef.current?.click()}>
          {t('scr.report-export.srv.importCsv')}
        </Button>
        <Button disabled={!canWrite} iconStart={<Glyph name="layers" size={16} />} onClick={() => baseRef.current?.click()}>
          {t('scr.report-export.srv.baseline')}
        </Button>
        <input
          ref={csvRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          tabIndex={-1}
          aria-label={t('scr.report-export.srv.importCsv')}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) toast.success(t('scr.report-export.srv.csvDone', { file: f.name }));
            e.target.value = '';
          }}
        />
        <input
          ref={baseRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          aria-label={t('scr.report-export.srv.baseline')}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              setBaseline(f.name);
              toast.success(t('scr.report-export.srv.baselineDone', { file: f.name }));
            }
            e.target.value = '';
          }}
        />
      </div>
      {baseline && (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted">
          <Badge tone="info" icon="link">
            {t('scr.report-export.srv.baselineChip')}
          </Badge>
          <bdi dir="ltr" className="font-mono">
            {baseline}
          </bdi>
          <button type="button" className="text-accent hover:underline" onClick={() => setBaseline(null)}>
            {t('scr.report-export.srv.baselineClear')}
          </button>
        </p>
      )}
      {!canWrite && <p className="mt-3 text-xs text-muted">{t('scr.report-export.viewerNote')}</p>}
    </Card>
  );
}
