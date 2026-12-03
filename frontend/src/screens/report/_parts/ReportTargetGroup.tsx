import { useMemo } from 'react';
import { errorMessageKey } from '../../../api/errorMessages';
import { useProducts } from '../../../data/products';
import { useI18n } from '../../../i18n';
import { Field, FORM_SPAN_FULL, Select } from '../../../kit/forms';
import { Group } from './DetailsForm';

const NONE = 'none';

/**
 * "Report target": the product this report is about (decision D4). OPTIONAL. It is the key the report's product-memory
 * carry-forward, the duplicate check and "save as a version" use: without a product those stay disabled (as in the legacy app).
 * Loading a saved version sets it too. The id is the product's own id (not a made-up one): a product that no longer exists in
 * the list stays selected as its raw id until the user chooses another.
 */
export function ReportTargetGroup({ productId, onChange, readOnly }: { productId: string | null; onChange: (productId: string | null) => void; readOnly: boolean }) {
  const { t } = useI18n();
  const products = useProducts();
  const options = useMemo(() => {
    const rows = (products.data ?? []).map((p) => ({ value: p.id, label: p.name && p.name !== p.id ? `${p.name} (${p.id})` : p.id }));
    if (productId && !rows.some((r) => r.value === productId)) rows.push({ value: productId, label: productId });
    return [{ value: NONE, label: t('scr.report-live-a.target.none') }, ...rows];
  }, [products.data, productId, t]);

  return (
    <Group title={t('scr.report-live-a.target.title')} description={t('scr.report-live-a.target.hint')}>
      <Field
        label={t('scr.report-live-a.target.label')}
        className={FORM_SPAN_FULL}
        hint={productId ? t('scr.report-live-a.target.setHint') : t('scr.report-live-a.target.noneHint')}
        error={products.status === 'error' && products.error ? t(errorMessageKey(products.error)) : undefined}
      >
        <Select
          value={productId ?? NONE}
          disabled={readOnly || (products.status === 'loading' && !productId)}
          onValueChange={(v) => onChange(v === NONE ? null : v)}
          options={options}
        />
      </Field>
    </Group>
  );
}
