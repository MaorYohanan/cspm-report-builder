import { useId, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { useProducts } from '../../../data';
import { useI18n, type MessageKey } from '../../../i18n';
import { Button, Field, Input, Select } from '../../../kit/forms';
import { KitIcon } from '../../../kit/forms/icons';
import { SCAN_FREQUENCIES, SUGGESTED_ENVS, type ScanFrequency } from '../../../lib/productRules';
import { WIZ_SUBSCRIPTIONS } from '../../../mocks';
import type { ProductInput } from './store';
import { ENV_MAX, NAME_MAX, SUBS_MAX, validateSubscriptionId, type ProductErrors } from './validate';

/** Multi-input of subscription ids: type + Enter (or paste a list), chips with remove, per-id validation. */
export function SubscriptionIdsInput({ value, onChange, disabled, error: formError }: { value: string[]; onChange: (next: string[]) => void; disabled?: boolean; error?: string | undefined }) {
  const { t, tp, n } = useI18n();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);

  const add = (raw: string) => {
    const parts = raw.split(/[\s,;]+/).filter(Boolean);
    if (parts.length === 0) {
      setError('scr.products-registry.form.err.subEmpty');
      return;
    }
    // All-or-nothing: one invalid id keeps the whole input (nothing is added) so the user can fix it in place.
    const next = [...value];
    for (const part of parts) {
      const err = validateSubscriptionId(part, next);
      if (err) {
        setError(err);
        return;
      }
      next.push(part.trim());
    }
    setError(null);
    setDraft('');
    onChange(next);
  };

  // Suggestions are the (mock) Wiz subscription fixtures; there is no live source for them yet, so live mode offers none.
  const live = useDataMode() === 'live';
  const suggestions = live ? [] : WIZ_SUBSCRIPTIONS.filter((s) => s.productId === null && !value.includes(s.id));

  return (
    <div className="flex flex-col gap-2">
      <Field label={t('scr.products-registry.form.subs')} hint={t('scr.products-registry.form.subsHint', { max: n(SUBS_MAX) })} error={error ? t(error) : formError} required disabled={disabled}>
        <Input
          value={draft}
          dir="ltr"
          placeholder={t('scr.products-registry.form.subsPlaceholder')}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add(draft);
            }
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (/[\s,;]/.test(text.trim())) {
              e.preventDefault();
              add(text);
            }
          }}
          endAdornment={
            <Button size="sm" variant="secondary" onClick={() => add(draft)} disabled={disabled}>
              {t('scr.products-registry.form.subsAdd')}
            </Button>
          }
        />
      </Field>
      {value.length > 0 ? (
        <ul aria-label={tp('scr.products-registry.form.subsListLabel', value.length)} className="flex flex-wrap gap-1.5">
          {value.map((id) => (
            <li key={id} className="inline-flex items-center gap-1 rounded-sm border border-hairline-strong bg-sunken ps-2 pe-0.5 font-mono text-xs text-ink">
              <bdi dir="ltr">{id}</bdi>
              <button type="button" aria-label={t('scr.products-registry.form.subsRemove', { id })} disabled={disabled} onClick={() => onChange(value.filter((x) => x !== id))} className="kit-focus grid size-6 place-items-center rounded-sm text-muted hover:bg-hover hover:text-heading">
                <KitIcon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">{t('scr.products-registry.form.subsNone')}</p>
      )}
      {suggestions.length > 0 && !disabled && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          {t('scr.products-registry.form.subsSuggest')}
          {suggestions.map((s) => (
            <button key={s.id} type="button" onClick={() => onChange([...value, s.id])} className="kit-focus rounded-sm border border-dashed border-control px-1.5 py-px font-mono text-xs text-ink hover:bg-hover">
              + <bdi dir="ltr">{s.id}</bdi>
            </button>
          ))}
        </p>
      )}
    </div>
  );
}

export interface ProductFieldsProps {
  values: ProductInput;
  errors: ProductErrors;
  onChange: (patch: Partial<ProductInput>) => void;
  disabled?: boolean;
  /** Two-column grid (inline settings form) instead of a single stack (drawer). */
  columns?: 1 | 2;
  autoFocusName?: boolean;
}

/** Environment: free text (max 100, a plain string column) with the usual names and the ones already in use as suggestions. */
function EnvField({ value, onChange, error, disabled }: { value: string; onChange: (v: string) => void; error?: string | undefined; disabled?: boolean | undefined }) {
  const { t, n } = useI18n();
  const listId = useId();
  const { data } = useProducts();
  const products = data ?? [];
  // Keep every existing value selectable (a product created with "AWS Production" must not lose it on edit).
  const options = [...new Set([...SUGGESTED_ENVS, ...products.map((p) => p.env).filter(Boolean), ...(value ? [value] : [])])];
  return (
    <Field label={t('scr.products-registry.form.env')} error={error} disabled={disabled} hint={t('scr.products-registry.form.envHint', { max: n(ENV_MAX) })}>
      <Input list={listId} value={value} maxLength={ENV_MAX + 10} onChange={(ev) => onChange(ev.target.value)} />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </Field>
  );
}

export interface ProductFieldsProps {
  values: ProductInput;
  errors: ProductErrors;
  onChange: (patch: Partial<ProductInput>) => void;
  disabled?: boolean;
  /** Two-column grid (inline settings form) instead of a single stack (drawer). */
  columns?: 1 | 2;
  autoFocusName?: boolean;
}

/** Fields shared by the registry drawer (new/edit) and the settings tab. Rules: src/lib/productRules.ts (the backend validator). */
export function ProductFields({ values, errors, onChange, disabled, columns = 1, autoFocusName }: ProductFieldsProps) {
  const { t, n } = useI18n();
  const e = (k: keyof ProductErrors) => (errors[k] ? t(errors[k] as MessageKey) : undefined);
  return (
    <div className={columns === 2 ? 'grid grid-cols-1 gap-x-5 gap-y-4 @md:grid-cols-2' : 'flex flex-col gap-4'}>
      <Field label={t('scr.products-registry.form.name')} required error={e('name')} disabled={disabled} hint={t('scr.products-registry.form.nameHint', { max: n(NAME_MAX) })}>
        <Input value={values.name} maxLength={NAME_MAX + 10} autoFocus={autoFocusName} onChange={(ev) => onChange({ name: ev.target.value })} />
      </Field>
      <EnvField value={values.env} onChange={(env) => onChange({ env })} error={e('env')} disabled={disabled} />
      <Field label={t('scr.products-registry.form.owner')} showOptional error={e('owner')} disabled={disabled}>
        <Input value={values.owner} onChange={(ev) => onChange({ owner: ev.target.value })} />
      </Field>
      <Field label={t('scr.products-registry.form.ownerEmail')} required error={e('ownerEmail')} disabled={disabled} hint={t('scr.products-registry.form.ownerEmailHint')}>
        <Input type="email" dir="ltr" value={values.ownerEmail} onChange={(ev) => onChange({ ownerEmail: ev.target.value })} placeholder="name@company.example" />
      </Field>
      <Field label={t('scr.products-registry.form.freq')} disabled={disabled} hint={t('scr.products-registry.form.freqHint')}>
        <Select
          value={values.scanFrequency}
          onValueChange={(v) => onChange({ scanFrequency: v as ScanFrequency })}
          options={SCAN_FREQUENCIES.map((f) => ({ value: f, label: t(`scr.products-registry.freq.${f}`) }))}
        />
      </Field>
      <div className={columns === 2 ? '@md:col-span-full' : undefined}>
        <SubscriptionIdsInput value={values.subscriptionIds} onChange={(subscriptionIds) => onChange({ subscriptionIds })} error={e('subscriptionIds')} {...(disabled ? { disabled } : {})} />
      </div>
    </div>
  );
}
