import { useState } from 'react';
import { useI18n, type MessageKey } from '../../../i18n';
import { Button, Field, Input, Select } from '../../../kit/forms';
import { KitIcon } from '../../../kit/forms/icons';
import { WIZ_SUBSCRIPTIONS, ENVS } from '../../../mocks';
import { SCAN_FREQUENCY_OPTIONS } from '../../../mocks/ext-products';
import type { ProductInput } from './store';
import { NAME_MAX, validateSubscriptionId, type ProductErrors } from './validate';

/** Multi-input of subscription ids: type + Enter (or paste a list), chips with remove, per-id validation. */
export function SubscriptionIdsInput({ value, onChange, disabled }: { value: string[]; onChange: (next: string[]) => void; disabled?: boolean }) {
  const { t, tp } = useI18n();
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

  const suggestions = WIZ_SUBSCRIPTIONS.filter((s) => s.productId === null && !value.includes(s.id));

  return (
    <div className="flex flex-col gap-2">
      <Field label={t('scr.products-registry.form.subs')} hint={t('scr.products-registry.form.subsHint')} error={error ? t(error) : undefined} disabled={disabled}>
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

/** Fields shared by the registry drawer (new/edit) and the settings tab. */
export function ProductFields({ values, errors, onChange, disabled, columns = 1, autoFocusName }: ProductFieldsProps) {
  const { t, n } = useI18n();
  const e = (k: keyof ProductErrors) => (errors[k] ? t(errors[k] as MessageKey) : undefined);
  const freqOptions = [...new Set([...SCAN_FREQUENCY_OPTIONS, values.scanFrequencyDays])].sort((a, b) => a - b);
  return (
    <div className={columns === 2 ? 'grid grid-cols-1 gap-x-5 gap-y-4 @md:grid-cols-2' : 'flex flex-col gap-4'}>
      <Field label={t('scr.products-registry.form.name')} required error={e('name')} disabled={disabled} hint={t('scr.products-registry.form.nameHint', { max: n(NAME_MAX) })}>
        <Input value={values.name} maxLength={NAME_MAX + 10} autoFocus={autoFocusName} onChange={(ev) => onChange({ name: ev.target.value })} />
      </Field>
      <Field label={t('scr.products-registry.form.env')} disabled={disabled}>
        <Select
          value={values.env}
          onValueChange={(v) => onChange({ env: v as ProductInput['env'] })}
          options={ENVS.map((env) => ({ value: env, label: t(`scr.products-registry.env.${env}`) }))}
        />
      </Field>
      <Field label={t('scr.products-registry.form.owner')} required error={e('owner')} disabled={disabled}>
        <Input value={values.owner} onChange={(ev) => onChange({ owner: ev.target.value })} />
      </Field>
      <Field label={t('scr.products-registry.form.ownerEmail')} error={e('ownerEmail')} showOptional disabled={disabled} hint={t('scr.products-registry.form.ownerEmailHint')}>
        <Input type="email" dir="ltr" value={values.ownerEmail} onChange={(ev) => onChange({ ownerEmail: ev.target.value })} placeholder="name@company.example" />
      </Field>
      <Field label={t('scr.products-registry.form.freq')} disabled={disabled} hint={t('scr.products-registry.form.freqHint')}>
        <Select
          value={String(values.scanFrequencyDays)}
          onValueChange={(v) => onChange({ scanFrequencyDays: Number(v) })}
          options={freqOptions.map((d) => ({ value: String(d), label: t('scr.products-registry.freqDays', { count: n(d) }) }))}
        />
      </Field>
      <div className={columns === 2 ? '@md:col-span-full' : undefined}>
        <SubscriptionIdsInput value={values.subscriptionIds} onChange={(subscriptionIds) => onChange({ subscriptionIds })} {...(disabled ? { disabled } : {})} />
      </div>
    </div>
  );
}
