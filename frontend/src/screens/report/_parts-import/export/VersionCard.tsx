import { useState } from 'react';
import { useI18n } from '../../../../i18n';
import { Badge, Banner, Card, EnvChip } from '../../../../kit/data';
import { Button, Field, RadioGroup, Textarea } from '../../../../kit/forms';
import { Icon } from '../../../../kit/layout';
import { Dialog, confirm, toast } from '../../../../kit/overlays';
import { VERSION_NOTES_MAX, draftExists, nextVersionAfter, planNextVersion, type VersionLike, type VersionSaveKind } from '../../../../lib/versioning';
import { PRODUCTS, PRODUCT_BY_ID, REPORT, versionsOf } from '../../../../mocks';
import { useReportReadiness } from '../../../_lib';
import { Glyph } from '../shared/icons';

interface VersionCardProps {
  canWrite: boolean;
  findings: number;
}

interface SavedVersion {
  product: string;
  version: string;
  kind: VersionSaveKind;
  status: 'draft' | 'published';
}

/** The product's newest version (the backend orders by id), or null for a product with none. */
function latestOf(productId: string): VersionLike | null {
  const all = versionsOf(productId);
  const last = all[all.length - 1];
  return last ? { version: last.version, status: last.status } : null;
}

/**
 * Save the report as a product version, following the real contract (backend/routes/products.py):
 *  - saving ALWAYS creates a DRAFT; publishing is a second, separate and confirmed step ("two calls");
 *  - while a draft is open the only save is "Update draft vX" and Major / Minor are hidden (the server would answer 409);
 *  - the next version comes from the product's LATEST version (not from the report's own number): Major (X+1).0, Minor
 *    X.(Y+1) rolling over to (X+1).0 after x.9;
 *  - notes (up to 500 characters) travel with the version.
 * Blockers (readiness) disable only the publish step; warnings need the explicit confirm that also states immutability.
 */
export function VersionCard({ canWrite, findings }: VersionCardProps) {
  const { t, n } = useI18n();
  const [productId, setProductId] = useState(REPORT.productId);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftProduct, setDraftProduct] = useState(productId);
  const [bump, setBump] = useState<'major' | 'minor'>('minor');
  const [notes, setNotes] = useState('');
  // What this card changed on the server side of the mock: product id -> its newest version after a save or publish.
  const [overrides, setOverrides] = useState<Record<string, VersionLike>>({});
  const [saved, setSaved] = useState<SavedVersion | null>(null);
  const [saving, setSaving] = useState(false);

  const product = PRODUCT_BY_ID.get(productId);
  const productName = product?.name ?? productId;
  const latest = overrides[productId] ?? latestOf(productId);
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
  const saveBlocked = findings === 0;

  const remember = (id: string, v: VersionLike) => setOverrides((o) => ({ ...o, [id]: v }));

  const saveDraft = () => {
    if (!plan.ok) return;
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      remember(productId, { version: plan.version, status: 'draft' });
      setSaved({ product: productName, version: plan.version, kind, status: 'draft' });
      toast.success(kind === 'draft' ? t('scr.report-export.ver.toastUpdated', { version: plan.version }) : t('scr.report-export.ver.toastDraft', { version: plan.version }));
    }, 900);
  };

  const publish = async () => {
    if (!saved) return;
    const ok = await confirm({
      title: t('scr.report-export.ver.confirmTitle', { version: saved.version }),
      message: [t('scr.report-export.ver.confirmBody', { product: saved.product, version: saved.version }), { list: [t('scr.report-export.ver.immutable'), t('scr.report-export.ver.confirmWarnings', { count: n(warnings) })] }],
      confirmLabel: t('scr.report-export.ver.confirmYes'),
    });
    if (!ok) return;
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      remember(productId, { version: saved.version, status: 'published' });
      setSaved({ ...saved, status: 'published' });
      toast.success(t('scr.report-export.ver.toastPublished', { version: saved.version }));
    }, 900);
  };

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
          <div className="flex flex-wrap items-center gap-3">
            {saved.status === 'draft' && (
              <Button variant="primary" loading={saving} disabled={!canWrite || publishBlocked} iconStart={<Glyph name="archive" size={16} />} onClick={() => void publish()}>
                {t('scr.report-export.ver.publish', { version: saved.version })}
              </Button>
            )}
            {saved.status === 'draft' && canWrite && publishBlocked && <span className="text-sm text-danger">{t('scr.report-export.ver.blocked')}</span>}
            <Button size="sm" variant="secondary" onClick={() => setSaved(null)}>
              {t('scr.report-export.ver.again')}
            </Button>
          </div>
          {saved.status === 'draft' && (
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
          )}
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 gap-y-5">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3 rounded-md border border-hairline px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-xs text-muted">{t('scr.report-export.ver.product')}</p>
                <p className="flex items-center gap-2 text-md font-semibold text-heading">
                  <bdi dir="ltr">{productName}</bdi>
                  {product && <EnvChip env={product.env} />}
                </p>
                <p className="text-xs text-muted" data-testid="version-latest">
                  {latest ? t(latest.status === 'draft' ? 'scr.report-export.ver.latestDraft' : 'scr.report-export.ver.latestPublished', { version: latest.version }) : t('scr.report-export.ver.noVersions')}
                </p>
              </div>
              <Button size="sm" variant="secondary" disabled={!canWrite} onClick={() => { setDraftProduct(productId); setPickerOpen(true); }}>
                {t('scr.report-export.ver.change')}
              </Button>
            </div>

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
            <p className="mt-1 text-xs text-muted">{t('scr.report-export.ver.summaryLine', { blockers: n(blockers.length), warnings: n(warnings) })}</p>
            <p className="text-xs text-muted">{t('scr.report-export.ver.seeCard')}</p>
          </div>

          <div className="col-span-2 flex flex-wrap items-center gap-3 border-t border-hairline pt-4">
            <Button variant="secondary" loading={saving} disabled={!canWrite || saveBlocked || !plan.ok} iconStart={<Glyph name="archive" size={16} />} onClick={saveDraft}>
              {kind === 'draft' ? t('scr.report-export.ver.updateDraft', { version }) : t('scr.report-export.ver.saveDraft', { version })}
            </Button>
            {!canWrite && <span className="text-sm text-muted">{t('scr.report-export.viewerNote')}</span>}
            {canWrite && saveBlocked && <span className="text-sm text-danger">{t('scr.report-export.ver.blockEmpty')}</span>}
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
              onClick={() => {
                setProductId(draftProduct);
                setSaved(null);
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
          options={PRODUCTS.map((p) => {
            const l = overrides[p.id] ?? latestOf(p.id);
            return { value: p.id, label: p.name, description: `${l ? `v${l.version}${l.status === 'draft' ? ` (${t('scr.report-export.ver.statusDraft')})` : ''}` : '—'} · ${p.owner}` };
          })}
        />
      </Dialog>
    </Card>
  );
}
