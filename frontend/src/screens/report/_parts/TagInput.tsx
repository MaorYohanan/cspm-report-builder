import { useState } from 'react';
import { Button, IconButton, Input } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';

export interface TagInputProps {
  id?: string;
  /** Accessible name of the text box. */
  label: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  removeLabel: string;
  addLabel: string;
  invalid?: boolean;
  /** Render chip text as an LTR code (subscription ids). */
  mono?: boolean;
  onBlur?: () => void;
}

/** Chips + one text box: Enter or comma adds, the X on a chip removes. */
export function TagInput({ id, label, value, onChange, placeholder, removeLabel, addLabel, invalid, mono, onBlur }: TagInputProps) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const parts = draft
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length) onChange([...value, ...parts.filter((p) => !value.includes(p))]);
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={label}>
          {value.map((s) => (
            <li key={s} className="inline-flex items-center gap-0.5 rounded-md border border-hairline bg-surface ps-3 pe-1 text-md">
              <bdi dir={mono ? 'ltr' : 'auto'} className={mono ? 'font-mono text-sm' : undefined}>
                {s}
              </bdi>
              <IconButton size="sm" aria-label={`${removeLabel}: ${s}`} onClick={() => onChange(value.filter((x) => x !== s))}>
                <Icon name="x" width={14} height={14} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id={id}
          aria-label={label}
          placeholder={placeholder}
          value={draft}
          invalid={invalid}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft.trim()) add();
            onBlur?.();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add();
            }
          }}
          dir="ltr"
          wrapperClassName="flex-1"
        />
        <Button variant="secondary" onClick={add} disabled={!draft.trim()}>
          {addLabel}
        </Button>
      </div>
    </div>
  );
}
