import { useState } from 'react';
import { useI18n } from '../../../../i18n';
import { Badge, Card, EnvChip } from '../../../../kit/data';
import { Button, RadioGroup } from '../../../../kit/forms';
import { Icon } from '../../../../kit/layout';
import { Dialog, confirm, toast } from '../../../../kit/overlays';
import { PRODUCTS, PRODUCT_BY_ID, REPORT } from '../../../../mocks';
import { useReportReadiness } from '../../../_lib';
import { Glyph } from '../shared/icons';
import { nextVersion } from './model';

interface VersionCardProps {
  canWrite: boolean;
  findings: number;
}

/**
 * Save the report as a product version: product picker, Major / Minor bump, draft or published, and the pre-publish
 * checklist. Blockers disable publishing, warnings need the explicit confirm that also states immutability.
 */
export function VersionCard({ canWrite, findings }: VersionCardProps) {
  const { t, n } = useI18n();
  const [productId, setProductId] = useState(REPORT.productId);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftProduct, setDraftProduct] = useState(productId);
  const [bump, setBump] = useState<'major' | 'minor'>('minor');
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [saved, setSaved] = useState<{ version: string; status: 'draft' | 'published'; product: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const product = PRODUCT_BY_ID.get(productId);
  const version = nextVersion(bump, REPORT.version);

  // Pre-publish status is the report's ONE readiness model (the report card lists every item): this card only keeps what
  // blocks saving a version.
  const readiness = useReportReadiness('export');
  const blockers = readiness.items.filter((i) => i.severity === 'blocker');
  const warnings = readiness.warnings;
  const publishBlocked = status === 'published' && blockers.length > 0;
  const saveBlocked = findings === 0;

  const save = async () => {
    if (status === 'published') {
      const ok = await confirm({
        title: t('scr.report-export.ver.confirmTitle', { version }),
        message: [t('scr.report-export.ver.confirmBody', { product: product?.name ?? productId, version }), { list: [t('scr.report-export.ver.immutable'), t('scr.report-export.ver.confirmWarnings', { count: n(warnings) })] }],
        confirmLabel: t('scr.report-export.ver.confirmYes'),
      });
      if (!ok) return;
    }
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      setSaved({ version, status, product: product?.name ?? productId });
      toast.success(status === 'published' ? t('scr.report-export.ver.toastPublished', { version }) : t('scr.report-export.ver.toastDraft', { version }));
    }, 900);
  };

  return (
    <Card
      title={t('scr.report-export.ver.title')}
      subtitle={t('scr.report-export.ver.subtitle')}
      actions={saved ? <Badge tone={saved.status === 'published' ? 'success' : 'accent'} icon={saved.status === 'published' ? 'lock' : 'edit'}>{saved.status === 'published' ? t('scr.report-export.ver.statusPublished') : t('scr.report-export.ver.statusDraft')}</Badge> : undefined}
    >
      {saved ? (
        <div className="flex flex-col gap-2 rounded-md bg-sunken px-4 py-3" data-testid="version-saved">
          <p className="flex items-center gap-2 text-md font-semibold text-heading">
            <Icon name={saved.status === 'published' ? 'lock' : 'check-circle'} width={18} height={18} className="text-success" />
            {t('scr.report-export.ver.savedLine', { product: saved.product, version: saved.version })}
          </p>
          <p className="text-sm text-muted">{saved.status === 'published' ? t('scr.report-export.ver.savedPublished') : t('scr.report-export.ver.savedDraft')}</p>
          <div>
            <Button size="sm" variant="secondary" onClick={() => setSaved(null)}>
              {t('scr.report-export.ver.again')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 gap-y-5">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3 rounded-md border border-hairline px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-xs text-muted">{t('scr.report-export.ver.product')}</p>
                <p className="flex items-center gap-2 text-md font-semibold text-heading">
                  <bdi dir="ltr">{product?.name ?? productId}</bdi>
                  {product && <EnvChip env={product.env} />}
                </p>
              </div>
              <Button size="sm" variant="secondary" disabled={!canWrite} onClick={() => { setDraftProduct(productId); setPickerOpen(true); }}>
                {t('scr.report-export.ver.change')}
              </Button>
            </div>
            <RadioGroup
              aria-label={t('scr.report-export.ver.bump')}
              orientation="horizontal"
              value={bump}
              onValueChange={(v) => setBump(v as 'major' | 'minor')}
              disabled={!canWrite}
              options={[
                { value: 'minor', label: t('scr.report-export.ver.minor', { version: nextVersion('minor', REPORT.version) }) },
                { value: 'major', label: t('scr.report-export.ver.major', { version: nextVersion('major', REPORT.version) }) },
              ]}
            />
            <RadioGroup
              aria-label={t('scr.report-export.ver.status')}
              orientation="horizontal"
              value={status}
              onValueChange={(v) => setStatus(v as 'draft' | 'published')}
              disabled={!canWrite}
              options={[
                { value: 'draft', label: t('scr.report-export.ver.statusDraft') },
                { value: 'published', label: t('scr.report-export.ver.statusPublished') },
              ]}
            />
            {status === 'published' && <p className="flex items-start gap-2 rounded-md bg-warning-tint px-3 py-2 text-sm text-ink"><Icon name="lock" width={16} height={16} className="mt-0.5 text-warning" />{t('scr.report-export.ver.immutable')}</p>}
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
            <Button variant="secondary" loading={saving} disabled={!canWrite || saveBlocked || publishBlocked} iconStart={<Glyph name="archive" size={16} />} onClick={() => void save()}>
              {status === 'published' ? t('scr.report-export.ver.publish', { version }) : t('scr.report-export.ver.saveDraft', { version })}
            </Button>
            {!canWrite && <span className="text-sm text-muted">{t('scr.report-export.viewerNote')}</span>}
            {canWrite && publishBlocked && <span className="text-sm text-danger">{t('scr.report-export.ver.blocked')}</span>}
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
          options={PRODUCTS.map((p) => ({ value: p.id, label: p.name, description: `v${p.version} · ${p.owner}` }))}
        />
      </Dialog>
    </Card>
  );
}
