import { useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { Button, Field, Input } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { Dialog } from '../../../kit/overlays';
import { isolate } from './helpers';

/** What the delete takes along; a count that is still loading (or failed to load) is left out and not claimed. */
export interface DeleteImpact {
  versions?: number;
  memory?: number;
}

/** Danger confirm that requires typing the exact product name; the destructive button stays disabled until it matches. */
export function DeleteProductDialog({ name, impact, open, onClose, onConfirm }: { name: string; impact: DeleteImpact; open: boolean; onClose: () => void; onConfirm: () => void }) {
  return open ? <Inner name={name} impact={impact} onClose={onClose} onConfirm={onConfirm} /> : null;
}

function Inner({ name, impact, onClose, onConfirm }: { name: string; impact: DeleteImpact; onClose: () => void; onConfirm: () => void }) {
  const { t, n } = useI18n();
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = typed.trim() === name;
  return (
    <Dialog
      open
      role="alertdialog"
      onOpenChange={(o) => !o && onClose()}
      title={t('scr.product-settings.delete.title', { name: isolate(name) })}
      icon={
        <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-danger-tint text-danger">
          <Icon name="alert-triangle" />
        </span>
      }
      initialFocusRef={inputRef}
      footer={
        <>
          <Button variant="danger" disabled={!matches} onClick={onConfirm}>
            {t('scr.product-settings.delete.confirm')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (matches) onConfirm();
        }}
      >
        <div className="flex flex-col gap-2 text-ink">
          <p>{t('scr.product-settings.delete.body')}</p>
          <ul className="list-disc ps-5">
            {impact.versions !== undefined && <li>{t('scr.product-settings.delete.versions', { count: n(impact.versions) })}</li>}
            {impact.memory !== undefined && <li>{t('scr.product-settings.delete.memory', { count: n(impact.memory) })}</li>}
            <li>{t('scr.product-pages.live.delete.cascade')}</li>
          </ul>
          <p className="font-semibold text-danger">{t('scr.product-settings.delete.irreversible')}</p>
        </div>
        <Field label={t('scr.product-settings.delete.typeLabel', { name })} hint={<bdi dir="ltr" className="font-mono">{name}</bdi>}>
          <Input ref={inputRef} dir="ltr" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
      </form>
    </Dialog>
  );
}
