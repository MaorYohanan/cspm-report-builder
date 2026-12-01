import { screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Combobox, type ComboboxOption } from './Combobox';
import { Field } from './Field';
import { Input } from './Input';
import { SearchField } from './SearchField';
import { Select } from './Select';
import { renderKit } from './testUtils';
import { Textarea } from './Textarea';

describe('Field', () => {
  it('wires label, hint, error and required to the control', () => {
    renderKit(
      <Field label="Title" hint="In English" error="Too short" required>
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText(/Title/);
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toHaveLength(2);
    expect(document.getElementById(ids[0] ?? '')).toHaveTextContent('In English');
    expect(document.getElementById(ids[1] ?? '')).toHaveTextContent('Too short');
  });

  it('is not invalid without an error', () => {
    renderKit(
      <Field label="Name">
        <Input />
      </Field>,
    );
    expect(screen.getByLabelText('Name')).not.toHaveAttribute('aria-invalid');
  });
});

describe('Textarea', () => {
  it('shows a character counter and the actions slot', async () => {
    const { user } = renderKit(<Textarea aria-label="Desc" maxLength={10} showCounter actions={<button type="button">improve</button>} />, { lang: 'en' });
    await user.type(screen.getByLabelText('Desc'), 'abc');
    expect(screen.getByText('3 of 10 characters')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'improve' })).toBeInTheDocument();
  });
});

describe('SearchField', () => {
  it('clears with the button and with Escape, and focuses on the / hotkey', async () => {
    const onClear = vi.fn();
    const { user } = renderKit(<SearchField aria-label="Search" focusHotkey="/" onClear={onClear} />, { lang: 'en' });
    const box = screen.getByRole('searchbox', { name: 'Search' });
    await user.keyboard('/');
    expect(box).toHaveFocus();
    await user.keyboard('abc');
    expect(box).toHaveValue('abc');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(box).toHaveValue('');
    expect(onClear).toHaveBeenCalledTimes(1);
    await user.keyboard('xyz{Escape}');
    expect(box).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
  });

  it('the / hotkey is ignored while typing in another input', async () => {
    const { user } = renderKit(
      <>
        <input aria-label="other" />
        <SearchField aria-label="Search" focusHotkey="/" />
      </>,
    );
    await user.click(screen.getByLabelText('other'));
    await user.keyboard('/');
    expect(screen.getByLabelText('other')).toHaveFocus();
    expect(screen.getByLabelText('other')).toHaveValue('/');
  });
});

describe('Select', () => {
  it('opens with the keyboard, picks an option and reports the value', async () => {
    const onValueChange = vi.fn();
    const { user } = renderKit(
      <Select
        aria-label="Category"
        onValueChange={onValueChange}
        options={[
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta', description: 'second' },
        ]}
      />,
      { lang: 'en' },
    );
    const trigger = screen.getByRole('combobox', { name: 'Category' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option')).toHaveLength(2);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('b');
    await waitFor(() => expect(trigger).toHaveTextContent('Beta'));
  });

  it('is marked invalid and described through the Field', () => {
    renderKit(
      <Field label="Owner" error="Choose an owner">
        <Select options={[{ value: 'x', label: 'X' }]} />
      </Field>,
      { lang: 'en' },
    );
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('combobox')).toHaveAccessibleDescription('Choose an owner');
  });
});

const OPTIONS: ComboboxOption[] = [
  { value: 'acme-prod', label: 'acme-prod', description: 'GCP' },
  { value: 'acme-data', label: 'acme-data' },
  { value: 'portal', label: 'customer-portal' },
];

function Harness({ initial = null, loading = false, options = OPTIONS, onInput }: { initial?: string | null; loading?: boolean; options?: ComboboxOption[]; onInput?: (q: string) => void }) {
  const [v, setV] = useState<string | null>(initial);
  return <Combobox aria-label="Subscription" options={options} value={v} onValueChange={setV} loading={loading} onInputChange={onInput} clearable />;
}

describe('Combobox', () => {
  it('filters as you type and selects with arrows + Enter (focus stays in the input)', async () => {
    const { user } = renderKit(<Harness />, { lang: 'en' });
    const input = screen.getByRole('combobox', { name: 'Subscription' });
    await user.click(input);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findAllByRole('option')).toHaveLength(3);
    await user.keyboard('acme');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await user.keyboard('{ArrowDown}');
    const active = input.getAttribute('aria-activedescendant');
    expect(active).toBeTruthy();
    expect(document.getElementById(active ?? '')).toHaveAttribute('role', 'option');
    await user.keyboard('{Enter}');
    expect(input).toHaveValue('acme-data');
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('Escape closes the popup and restores the selected label', async () => {
    const { user } = renderKit(<Harness initial="portal" />, { lang: 'en' });
    const input = screen.getByRole('combobox');
    expect(input).toHaveValue('customer-portal');
    await user.click(input);
    await user.keyboard('zzz');
    expect(await screen.findByRole('status')).toHaveTextContent('No results found');
    await user.keyboard('{Escape}');
    expect(input).toHaveValue('customer-portal');
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows async loading and empty states and reports typing to the parent', async () => {
    const onInput = vi.fn();
    const { user, rerender } = renderKit(<Harness loading options={[]} onInput={onInput} />, { lang: 'en' });
    const input = screen.getByRole('combobox');
    await user.click(input);
    expect(await screen.findByRole('status')).toHaveTextContent('Loading results');
    await user.keyboard('a');
    expect(onInput).toHaveBeenLastCalledWith('a');
    rerender(<Harness loading={false} options={[]} onInput={onInput} />);
    expect(await screen.findByRole('status')).toHaveTextContent('No results found');
    rerender(<Harness loading={false} options={OPTIONS} onInput={onInput} />);
    expect(await screen.findAllByRole('option')).toHaveLength(3);
  });

  it('clear button resets the value', async () => {
    const { user } = renderKit(<Harness initial="acme-prod" />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('combobox')).toHaveValue('');
  });

  it('Hebrew UI strings come from the catalogue', async () => {
    const { user } = renderKit(<Harness options={[]} />);
    await user.click(screen.getByRole('combobox'));
    expect(await screen.findByRole('status')).toHaveTextContent('לא נמצאו תוצאות');
  });
});
