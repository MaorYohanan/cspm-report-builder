import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { messageKeyOf } from '../../api/errorMessages';
import { isApiError } from '../../api/errors';
import { useHrefFor } from '../../app/hrefFor';
import { useProductInput, useProductMemory, useProducts, useVersions } from '../../data';
import { useI18n } from '../../i18n';
import { Badge, Banner, Card, Skeleton } from '../../kit/data';
import { Button } from '../../kit/forms';
import { toast } from '../../kit/overlays';
import { ProductLayout } from '../_layouts';
import { StateGate, useProductParam, useScreenState } from '../_lib';
import { DeleteProductDialog, type DeleteImpact } from './_parts/DeleteProductDialog';
import { ProductFields } from './_parts/ProductFields';
import { isolate } from './_parts/helpers';
import type { ProductInput } from '../../api/domain';
import { hasErrors, productErrorsFromApi, validateProduct, type ProductErrors } from './_parts/validate';

function SettingsSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4" data-testid="state-loading">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <Skeleton className="h-72 rounded-lg" />
      <Skeleton className="h-32 rounded-lg" />
      <Skeleton className="h-28 rounded-lg" />
    </div>
  );
}

function SettingsForm({ productId, name, saved }: { productId: string; name: string; saved: ProductInput }) {
  const { t, n } = useI18n();
  const navigate = useNavigate();
  const hrefFor = useHrefFor();
  const { canWrite, isAdmin } = useScreenState();
  const { data: products, actions: productActions } = useProducts();
  // What a delete takes along (the server cascades to the versions, their findings and exceptions, and the product memory).
  const versions = useVersions(productId);
  const memory = useProductMemory(productId);
  const impact: DeleteImpact = { ...(versions.status === 'ready' ? { versions: versions.data?.length ?? 0 } : {}), ...(memory.status === 'ready' ? { memory: memory.data?.length ?? 0 } : {}) };

  const [values, setValues] = useState<ProductInput>(saved);
  const [errors, setErrors] = useState<ProductErrors>({});
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(saved);

  const save = async () => {
    const next = validateProduct(values, (products ?? []).filter((p) => p.id !== productId).map((p) => p.name));
    setErrors(next);
    if (hasErrors(next) || busy) return;
    setBusy(true);
    try {
      await productActions.update(productId, values);
      // The server stores the trimmed values: the form adopts them, so the saved product and the form are equal again (not dirty).
      setValues((v) => ({ ...v, name: v.name.trim(), owner: v.owner.trim(), ownerEmail: v.ownerEmail.trim(), env: v.env.trim() }));
      toast.success(t('scr.product-settings.toast.saved'));
    } catch (e) {
      // A 400 that names a field goes UNDER that field (the server text is never shown); anything else is a toast.
      const fields = isApiError(e) ? productErrorsFromApi(e, false) : null;
      if (fields) setErrors(fields);
      else toast.error(t(messageKeyOf(e)));
    } finally {
      setBusy(false);
    }
  };
  const discard = () => {
    setValues(saved);
    setErrors({});
  };
  const remove = async () => {
    try {
      await productActions.remove(productId);
      setConfirmDelete(false);
      toast.success(t('scr.product-settings.toast.deleted', { name: isolate(name) }));
      void navigate(hrefFor('products-registry'));
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (canWrite) void save();
        }}
        className="flex flex-col gap-5"
      >
        <Card title={t('scr.product-settings.details.title')} subtitle={canWrite ? t('scr.product-settings.details.subtitle') : t('scr.product-settings.details.readonly')}>
          <div className="@container">
            <ProductFields values={values} errors={errors} onChange={(patch) => setValues((v) => ({ ...v, ...patch }))} disabled={!canWrite} columns={2} />
          </div>
        </Card>

        {canWrite && dirty && (
          <div role="region" aria-label={t('scr.product-settings.bar.region')} className="sticky bottom-4 z-sticky flex items-center gap-3 rounded-lg border border-accent bg-surface px-4 py-3 shadow-2" data-testid="save-bar">
            <span aria-hidden="true" className="size-2.5 rounded-pill bg-warning" />
            <p className="flex-1 text-md font-medium text-heading" aria-live="polite">
              {t('scr.product-settings.bar.dirty')}
            </p>
            <Button type="submit" variant="primary" loading={busy}>
              {t('common.save')}
            </Button>
            <Button variant="ghost" onClick={discard}>
              {t('scr.product-settings.bar.discard')}
            </Button>
          </div>
        )}
      </form>

      <Card title={t('scr.product-settings.notif.title')} actions={<Badge tone="neutral" icon="clock">{t('scr.product-settings.notif.soon')}</Badge>}>
        <Banner tone="info" title={t('scr.product-settings.notif.bannerTitle')}>
          {t('scr.product-settings.notif.bannerBody', { email: saved.ownerEmail || t('scr.product-settings.notif.noEmail') })}
        </Banner>
      </Card>

      <section aria-labelledby="danger-zone" className="rounded-lg border border-danger-border bg-surface">
        <header className="border-b border-danger-border bg-danger-tint px-5 py-3 rounded-t-lg">
          <h3 id="danger-zone" className="text-lg font-semibold text-danger">
            {t('scr.product-settings.danger.title')}
          </h3>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-heading">{t('scr.product-settings.danger.deleteTitle')}</p>
            <p className="mt-1 text-sm text-muted">
              {impact.versions !== undefined && impact.memory !== undefined
                ? t('scr.product-settings.danger.deleteBody', { versions: n(impact.versions), memory: n(impact.memory) })
                : t('scr.product-pages.live.danger.bodyUnknown')}
            </p>
            {!isAdmin && <p className="mt-2 text-sm font-medium text-ink">{t('scr.product-settings.danger.adminOnly')}</p>}
          </div>
          {isAdmin && (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              {t('scr.product-settings.danger.button')}
            </Button>
          )}
        </div>
      </section>

      <DeleteProductDialog name={name} impact={impact} open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => void remove()} />
    </div>
  );
}

export function ProductSettings() {
  const navigate = useNavigate();
  const live = useDataMode() === 'live';
  const { summary, productId } = useProductParam();
  const input = useProductInput(productId);
  const id = summary?.id ?? productId ?? '';
  return (
    <ProductLayout width="default">
      <StateGate status={input.status} error={input.error} empty={false} skeleton={<SettingsSkeleton />} onRetry={live ? input.refetch : () => void navigate(0)}>
        {input.data ? <SettingsForm key={id} productId={id} name={input.data.name} saved={input.data} /> : null}
      </StateGate>
    </ProductLayout>
  );
}
