import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { Combobox } from '../../../kit/forms';

export interface OwnerComboboxProps {
  value: string;
  onChange: (owner: string) => void;
  /** Existing owners: suggestions only, never a closed list (legacy: the owner is a free-text field). */
  owners: readonly string[];
  id?: string;
  placeholder?: string;
}

/**
 * Creatable owner field (parity gap A6): pick an existing owner or type a new name. The typed text is offered as the FIRST
 * option, so Enter keeps exactly what was typed; the arrow keys move on to the matching existing owners.
 */
export function OwnerCombobox({ value, onChange, owners, id, placeholder }: OwnerComboboxProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const options = useMemo(() => {
    const base = owners.filter((o) => o.trim() !== '').map((o) => ({ value: o, label: o }));
    const q = query.trim();
    const exists = q === '' || owners.some((o) => o.trim().toLowerCase() === q.toLowerCase());
    return exists ? base : [{ value: q, label: q, description: t('scr.report-finding-edit.field.ownerCreate') }, ...base];
  }, [owners, query, t]);
  return (
    <Combobox
      {...(id ? { id } : {})}
      value={value || null}
      selectedLabel={value}
      options={options}
      onInputChange={setQuery}
      onValueChange={(o) => {
        setQuery('');
        onChange(o ?? '');
      }}
      clearable
      {...(placeholder ? { placeholder } : {})}
    />
  );
}
