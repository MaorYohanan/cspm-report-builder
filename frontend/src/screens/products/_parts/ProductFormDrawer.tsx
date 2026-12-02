import { useState } from 'react';
import { useI18n } from '../../../i18n';
import { Button } from '../../../kit/forms';
import { confirm, Drawer } from '../../../kit/overlays';
import { EMPTY_INPUT, isolate } from './helpers';
import { ProductFields } from './ProductFields';
import type { ProductInput } from './store';
import { hasErrors, validateProduct, type ProductErrors } from './validate';

interface Props {
  /** null = new product. */
  product: { id: string; name: string } | null;
  /** The values the form starts with when editing (live mode loads them from the product detail first). */
  initial?: ProductInput;
  open: boolean;
  otherNames: readonly string[];
  onClose: () => void;
  /** May return field-level errors of the server (the drawer then stays open and shows them under the fields). */
  onSave: (values: ProductInput) => void | ProductErrors | Promise<void | ProductErrors>;
}

/** Drawer form for New / Edit product (never navigates away; closing a dirty form asks first). */
export function ProductFormDrawer({ product, initial, open, otherNames, onClose, onSave }: Props) {
  return open ? <FormDrawer key={product?.id ?? 'new'} product={product} {...(initial ? { initial } : {})} otherNames={otherNames} onClose={onClose} onSave={onSave} /> : null;
}

function FormDrawer({ product, initial: start, otherNames, onClose, onSave }: Omit<Props, 'open'>) {
  const { t } = useI18n();
  const [initial] = useState<ProductInput>(() => start ?? EMPTY_INPUT);
  const [values, setValues] = useState<ProductInput>(initial);
  const [errors, setErrors] = useState<ProductErrors>({});
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);

  const submit = async () => {
    if (busy) return;
    const next = validateProduct(values, otherNames);
    setErrors(next);
    if (hasErrors(next)) return;
    setBusy(true);
    try {
      const server = await onSave(values);
      if (server && hasErrors(server)) setErrors(server);
    } finally {
      setBusy(false);
    }
  };
  const requestClose = async () => {
    if (dirty) {
      const ok = await confirm({
        title: t('scr.products-registry.form.discardTitle'),
        message: t('scr.products-registry.form.discardBody'),
        danger: true,
        confirmLabel: t('scr.products-registry.form.discard'),
        cancelLabel: t('scr.products-registry.form.keepEditing'),
      });
      if (!ok) return;
    }
    onClose();
  };

  return (
    <Drawer
      open
      onOpenChange={(o) => {
        if (!o) void requestClose();
      }}
      title={product ? t('scr.products-registry.form.editTitle', { name: isolate(product.name) }) : t('scr.products-registry.form.newTitle')}
      description={product ? t('scr.products-registry.form.editDesc') : t('scr.products-registry.form.newDesc')}
      footer={
        <>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            {product ? t('scr.products-registry.form.saveEdit') : t('scr.products-registry.form.saveNew')}
          </Button>
          <Button variant="ghost" onClick={() => void requestClose()}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ProductFields values={values} errors={errors} onChange={(patch) => setValues((v) => ({ ...v, ...patch }))} autoFocusName />
      </form>
    </Drawer>
  );
}
