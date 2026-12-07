import { useRef, useState } from 'react';
import { useDataMode } from '../../../../api/dataMode';
import { useI18n } from '../../../../i18n';
import { Badge, Banner, Card, EnvChip } from '../../../../kit/data';
import { Button, Field, RadioGroup, Select, Textarea } from '../../../../kit/forms';
import { Icon } from '../../../../kit/layout';
import { Dialog, confirm, toast } from '../../../../kit/overlays';
import { ENVIRONMENTS, VERSION_NOTES_MAX, draftExists, nextVersionAfter, planNextVersion, type VersionSaveKind } from '../../../../lib/versioning';
import { useReportReadiness } from '../../../_lib';
import { Glyph } from '../shared/icons';
import { useLiveCardSource, useMockCardSource, type CardSource } from './versionCardSource';

interface VersionCardProps {
  canWrite: boolean;
  findings: number;
}

/** Select values cannot be an empty string. */
const NO_ENV = '__none__';

interface SavedVersion {
  product: string;
  version: string;
  /** The version KEY the publish call needs (live); absent = `version`. */
  key?: string;
  kind: VersionSaveKind;
  status: 'draft' | 'published';
}

/** A save that was refused because the product's version list is not what the card showed (the list has been re-read). */
type Notice = 'draftExists' | 'noDraft';

/**
 * Save the report as a product version, following the real contract (backend/routes/products.py):
 *  - saving ALWAYS creates a DRAFT; publishing is a second, separate and confirmed step ("two calls");
 *  - while a draft is open the only save is "Update draft vX" and Major / Minor are hidden (the server would answer 409);
 *  - the next version comes from the product's LATEST version (not from the report's own number): Major (X+1).0, Minor
 *    X.(Y+1) rolling over to (X+1).0 after x.9;
 *  - notes (up to 500 characters) travel with the version.
 * Blockers (readiness) disable only the publish step; warnings need the explicit confirm that also states immutability.
 *
 * Live mode: the product is the report's target (`ctx.productId`), the versions are the real ones, and a failed publish after a
 * successful save says exactly that ("Saved as draft vX, publish failed") and retries ONLY the publish: it never creates a second
 * version. A second click while a request is on the wire is ignored.
 */
export function VersionCard(props: VersionCardProps) {
  return useDataMode() === 'live' ? <LiveVersionCard {...props} /> : <MockVersionCard {...props} />;
}

function MockVersionCard({ canWrite, findings }: VersionCardProps) {
  return <VersionCardBody canWrite={canWrite} source={useMockCardSource(findings)} />;
}

function LiveVersionCard({ canWrite }: VersionCardProps) {
  return <VersionCardBody canWrite={canWrite} source={useLiveCardSource()} />;
}

function VersionCardBody({ canWrite, source }: { canWrite: boolean; source: CardSource }) {
  const { t, n } = useI18n();
  const { latest, productId, productName } = source;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftProduct, setDraftProduct] = useState(productId);
  const [bump, setBump] = useState<'major' | 'minor'>('minor');
  const [notes, setNotes] = useState('');
  const [saved, setSaved] = useState<SavedVersion | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [publishFailed, setPublishFailed] = useState(false);
  // A second click before React re-renders the disabled button must not send a second request.
  const busy = useRef(false);

  const hasDraft = draftExists(latest);
  const kind: VersionSaveKind = hasDraft ? 'draft' : bump;
  const plan = planNextVersion(latest, kind);
  const version = plan.ok ? plan.version : (latest?.version ?? '1.0');
  const minorOfLatest = Number.parseInt(latest?.version.split('.')[1] ?? '0', 10);
  const rollsOver = !hasDraft && latest !== null && bump === 'minor' && minorOfLatest + 1 >= 10;

  // Pre-publish status is the report's ONE readiness model (the report card lists every item): this card only keeps what
  // blocks publishing a version.
  const readiness = useReportReadiness('export');
  const blockers = readiness.items.filter((i) => i.severity === 'blocker');
  const warnings = readiness.warnings;
  const publishBlocked = blockers.length > 0;
  const noProduct = source.live && (!source.hasProduct || source.productMissing);
  const versionsPending = source.live && !noProduct && source.versions !== 'ready';
  const saveBlocked = source.findings === 0 || noProduct || versionsPending;

  const run = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      await work();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const saveDraft = () => {
    if (!plan.ok || saveBlocked) return;
    void run(async () => {
      const res = await source.save(kind, notes.trim(), plan.version);
      if (res.ok) {
        setNotice(null);
        setPublishFailed(false);
        setSaved({ product: productName, version: res.version, ...(res.key ? { key: res.key } : {}), kind, status: 'draft' });
        toast.success(kind === 'draft' ? t('scr.report-export.ver.toastUpdated', { version: res.version }) : t('scr.report-export.ver.toastDraft', { version: res.version }));
        return;
      }
      if (res.issue === 'draftExists' || res.issue === 'noDraft') setNotice(res.issue);
      else if (res.issue === 'noReport') toast.error(t('scr.report-export.ver.live.noReport'));
      else if (res.issue === 'conflict') toast.error(t('scr.product-pages.live.save.conflict'));
      else toast.error(t(res.errorKey ?? 'scr.report-export.ver.live.saveFailed'));
    });
  };

  const publish = async () => {
    if (!saved || busy.current) return;
    const ok = await confirm({
      title: t('scr.report-export.ver.confirmTitle', { version: saved.version }),
      message: [t('scr.report-export.ver.confirmBody', { product: saved.product, version: saved.version }), { list: [t('scr.report-export.ver.immutable'), t('scr.report-export.ver.confirmWarnings', { count: n(warnings) })] }],
      confirmLabel: t('scr.report-export.ver.confirmYes'),
    });
    if (!ok) return;
    await run(async () => {
      const res = await source.publish(saved.key ?? saved.version);
      if (res.ok) {
        setPublishFailed(false);
        setSaved({ ...saved, status: 'published' });
        toast.success(t('scr.report-export.ver.toastPublished', { version: saved.version }));
      } else if (res.issue === 'already') {
        setPublishFailed(false);
        setSaved({ ...saved, status: 'published' });
        toast.info(t('scr.report-export.ver.live.alreadyPublished', { version: saved.version }));
      } else {
        setPublishFailed(true);
        toast.error(t(res.errorKey ?? 'scr.report-export.ver.live.saveFailed'));
      }
    });
  };

  const checklist = (
    <ul className="flex flex-col gap-1.5" data-testid="version-checklist">
      {blockers.length === 0 ? (
        <li className="flex items-start gap-2 text-sm">
          <Icon name="check-circle" width={16} height={16} className="mt-0.5 text-success" />
          <span className="text-muted">{t('scr.report-export.ver.noBlockers')}</span>
        </li>
      ) : (
        blockers.map((c) => (
          <li key={c.id} data-item={c.id} className="flex items-start gap-2 text-sm">
            <Icon name="x-circle" width={16} height={16} className="mt-0.5 text-danger" />
            <span className="text-ink">{t(c.label, c.params)}</span>
          </li>
        ))
      )}
    </ul>
  );

  const versionText = (v: { version: string; status: 'draft' | 'published' } | null) => (v ? `v${v.version}${v.status === 'draft' ? ` (${t('scr.report-export.ver.statusDraft')})` : ''}` : '—');

  return (
    <Card
      title={t('scr.report-export.ver.title')}
      subtitle={t('scr.report-export.ver.subtitle')}
      actions={saved ? <Badge tone={saved.status === 'published' ? 'success' : 'accent'} icon={saved.status === 'published' ? 'lock' : 'edit'}>{saved.status === 'published' ? t('scr.report-export.ver.statusPublished') : t('scr.report-export.ver.statusDraft')}</Badge> : undefined}
    >
      {saved ? (
        <div className="flex flex-col gap-3 rounded-md bg-sunken px-4 py-3" data-testid="version-saved">
          <p className="flex items-center gap-2 text-md font-semibold text-heading">
            <Icon name={saved.status === 'published' ? 'lock' : 'check-circle'} width={18} height={18} className="text-success" />
            {saved.status === 'published' ? t('scr.report-export.ver.savedLinePublished', { product: saved.product, version: saved.version }) : saved.kind === 'draft' ? t('scr.report-export.ver.savedLineUpdated', { product: saved.product, version: saved.version }) : t('scr.report-export.ver.savedLine', { product: saved.product, version: saved.version })}
          </p>
          <p className="text-sm text-muted">{saved.status === 'published' ? t('scr.report-export.ver.savedPublished') : t('scr.report-export.ver.savedDraft')}</p>
          {saved.status === 'draft' && publishFailed && (
            <div data-testid="version-publish-failed">
              <Banner tone="danger" title={t('scr.report-export.ver.live.partialTitle', { version: saved.version })}>
                {t('scr.report-export.ver.live.partialBody')}
              </Banner>
            </div>
          )}
          {saved.status === 'draft' && source.live && source.changedSinceSave() && (
            <p className="flex items-start gap-2 text-sm text-muted" data-testid="version-changed-since">
              <Icon name="info" width={16} height={16} className="mt-0.5 shrink-0" />
              {t('scr.report-export.ver.live.changedSince', { version: saved.version })}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {saved.status === 'draft' && (
              <Button variant="primary" loading={saving} disabled={!canWrite || publishBlocked} iconStart={<Glyph name="archive" size={16} />} onClick={() => void publish()}>
                {publishFailed ? t('scr.report-export.ver.live.retryPublish', { version: saved.version }) : t('scr.report-export.ver.publish', { version: saved.version })}
              </Button>
            )}
            {saved.status === 'draft' && canWrite && publishBlocked && <span className="text-sm text-danger">{t('scr.report-export.ver.blocked')}</span>}
            <Button size="sm" variant="secondary" disabled={saving} onClick={() => { setSaved(null); setPublishFailed(false); }}>
              {t('scr.report-export.ver.again')}
            </Button>
          </div>
          {saved.status === 'draft' && checklist}
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 gap-y-5">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3 rounded-md border border-hairline px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-xs text-muted">{t('scr.report-export.ver.product')}</p>
                {noProduct ? (
                  <p className="text-md font-semibold text-heading" data-testid="version-no-product">
                    {source.productMissing ? t('scr.report-export.ver.live.notFound') : t('scr.report-export.ver.live.noProductTitle')}
                  </p>
                ) : (
                  <>
                    <p className="flex items-center gap-2 text-md font-semibold text-heading">
                      <bdi dir="ltr">{productName}</bdi>
                      {source.env && <EnvChip env={source.env} />}
                    </p>
                    <p className="text-xs text-muted" data-testid="version-latest">
                      {versionsPending
                        ? source.versions === 'error'
                          ? t('scr.report-export.ver.live.error')
                          : t('scr.report-export.ver.live.loading')
                        : latest
                          ? t(latest.status === 'draft' ? 'scr.report-export.ver.latestDraft' : 'scr.report-export.ver.latestPublished', { version: latest.version })
                          : t('scr.report-export.ver.noVersions')}
                    </p>
                  </>
                )}
              </div>
              <Button size="sm" variant="secondary" disabled={!canWrite} onClick={() => { setDraftProduct(productId); setPickerOpen(true); }}>
                {noProduct ? t('scr.report-export.ver.live.pick') : t('scr.report-export.ver.change')}
              </Button>
            </div>

            {!noProduct && source.environment !== undefined && source.setEnvironment && (
              <Field label={t('scr.product-versions.env.label')} hint={t('scr.product-versions.env.hint')}>
                <Select
                  disabled={!canWrite}
                  value={source.environment === '' ? NO_ENV : source.environment}
                  onValueChange={(v) => source.setEnvironment?.(v === NO_ENV ? '' : v)}
                  options={[{ value: NO_ENV, label: t('scr.product-versions.env.none') }, ...ENVIRONMENTS.map((e) => ({ value: e, label: e }))]}
                />
              </Field>
            )}

            {noProduct ? (
              <p className="rounded-md bg-sunken px-3 py-2 text-sm text-muted">{source.options.length === 0 && !source.productMissing ? t('scr.report-export.ver.live.noProducts') : t('scr.report-export.ver.live.noProductBody')}</p>
            ) : versionsPending ? (
              source.versions === 'error' ? (
                <Banner tone="danger" title={t('scr.report-export.ver.live.error')}>
                  <Button size="sm" variant="secondary" onClick={source.retryVersions}>
                    {t('scr.state.retry')}
                  </Button>
                </Banner>
              ) : null
            ) : (
              <>
                {notice && (
                  <div data-testid="version-notice">
                    <Banner tone="warning">{notice === 'draftExists' ? (hasDraft ? t('scr.report-export.ver.live.draftExistsNow', { version: latest?.version ?? '' }) : t('scr.report-export.ver.live.draftExistsChecking')) : t('scr.report-export.ver.live.noDraftNow')}</Banner>
                  </div>
                )}
                {hasDraft ? (
                  <Banner tone="info" title={t('scr.report-export.ver.draftOpenTitle', { version: latest?.version ?? '' })}>
                    <span data-testid="version-draft-open">{t('scr.report-export.ver.draftOpenBody', { version: latest?.version ?? '' })}</span>
                  </Banner>
                ) : latest === null ? (
                  <p className="rounded-md bg-sunken px-3 py-2 text-sm text-muted" data-testid="version-first">
                    {t('scr.report-export.ver.firstVersion')}
                  </p>
                ) : (
                  <>
                    <RadioGroup
                      aria-label={t('scr.report-export.ver.bump')}
                      orientation="horizontal"
                      value={bump}
                      onValueChange={(v) => setBump(v as 'major' | 'minor')}
                      disabled={!canWrite}
                      options={[
                        { value: 'minor', label: t('scr.report-export.ver.minor', { version: nextVersionAfter(latest.version, 'minor') }) },
                        { value: 'major', label: t('scr.report-export.ver.major', { version: nextVersionAfter(latest.version, 'major') }) },
                      ]}
                    />
                    {rollsOver && (
                      <p className="text-xs text-muted" data-testid="version-rollover">
                        {t('scr.report-export.ver.rollover', { from: latest.version, to: nextVersionAfter(latest.version, 'minor') })}
                      </p>
                    )}
                  </>
                )}
              </>
            )}

            <Field label={t('scr.report-export.ver.notes')} hint={t('scr.report-export.ver.notesHint', { max: n(VERSION_NOTES_MAX) })}>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={VERSION_NOTES_MAX} showCounter rows={3} disabled={!canWrite} />
            </Field>
            <p className="flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-sm text-muted">
              <Icon name="info" width={16} height={16} className="mt-0.5 shrink-0" />
              {t('scr.report-export.ver.twoSteps')}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold text-heading">{t('scr.report-export.ver.checklist')}</p>
            {checklist}
            <p className="mt-1 text-xs text-muted">{t('scr.report-export.ver.summaryLine', { blockers: n(blockers.length), warnings: n(warnings) })}</p>
            <p className="text-xs text-muted">{t('scr.report-export.ver.seeCard')}</p>
          </div>

          <div className="col-span-2 flex flex-wrap items-center gap-3 border-t border-hairline pt-4">
            <Button variant="secondary" loading={saving} disabled={!canWrite || saveBlocked || !plan.ok} iconStart={<Glyph name="archive" size={16} />} onClick={saveDraft}>
              {kind === 'draft' ? t('scr.report-export.ver.updateDraft', { version }) : t('scr.report-export.ver.saveDraft', { version })}
            </Button>
            {!canWrite && <span className="text-sm text-muted">{t('scr.report-export.viewerNote')}</span>}
            {canWrite && source.findings === 0 && <span className="text-sm text-danger">{t('scr.report-export.ver.blockEmpty')}</span>}
          </div>
        </div>
      )}

      <Dialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title={t('scr.report-export.ver.pickerTitle')}
        description={t('scr.report-export.ver.pickerDesc')}
        footer={
          <>
            <Button
              variant="primary"
              disabled={draftProduct === ''}
              onClick={() => {
                if (draftProduct !== productId) {
                  source.chooseProduct(draftProduct);
                  setSaved(null);
                  setNotice(null);
                  setPublishFailed(false);
                }
                setPickerOpen(false);
              }}
            >
              {t('scr.report-export.ver.pickerUse')}
            </Button>
            <Button variant="ghost" onClick={() => setPickerOpen(false)}>
              {t('common.cancel')}
            </Button>
          </>
        }
      >
        <RadioGroup
          aria-label={t('scr.report-export.ver.pickerTitle')}
          value={draftProduct}
          onValueChange={setDraftProduct}
          options={source.options.map((o) => ({ value: o.value, label: o.label, description: `${versionText(o.latest)} · ${o.owner}` }))}
        />
      </Dialog>
    </Card>
  );
}
