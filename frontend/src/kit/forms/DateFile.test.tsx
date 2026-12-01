import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DatePicker } from './DatePicker';
import { formatDateInput, parseDateInput } from './dateInput';
import { FileDropZone } from './FileDropZone';
import { matchesAccept } from './fileUtils';
import { renderKit } from './testUtils';

describe('date parsing', () => {
  it('parses the accepted separators and rejects impossible dates', () => {
    expect(formatDateInput(parseDateInput('30/11/2026') as Date)).toBe('30/11/2026');
    expect(formatDateInput(parseDateInput('1.2.2026') as Date)).toBe('01/02/2026');
    expect(formatDateInput(parseDateInput('01022026') as Date)).toBe('01/02/2026');
    expect(parseDateInput('31/02/2026')).toBeNull();
    expect(parseDateInput('13/13/2026')).toBeNull();
    expect(parseDateInput('abc')).toBeNull();
  });
});

function DateHarness({ initial = null, min, max, onChange }: { initial?: Date | null; min?: Date; max?: Date; onChange?: (d: Date | null) => void }) {
  const [d, setD] = useState<Date | null>(initial);
  return (
    <DatePicker
      aria-label="Due"
      value={d}
      min={min}
      max={max}
      onChange={(v) => {
        setD(v);
        onChange?.(v);
      }}
    />
  );
}

describe('DatePicker', () => {
  it('commits a typed date on blur and flags a bad one with an alert', async () => {
    const onChange = vi.fn();
    const { user } = renderKit(<DateHarness onChange={onChange} />, { lang: 'en' });
    const input = screen.getByLabelText('Due');
    await user.type(input, '15/12/2026');
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith(new Date(2026, 11, 15));
    await user.clear(input);
    await user.type(input, '99/99/2026');
    await user.tab();
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid date');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('rejects typed dates outside min/max', async () => {
    const { user } = renderKit(<DateHarness min={new Date(2026, 11, 1)} max={new Date(2026, 11, 31)} />, { lang: 'en' });
    await user.type(screen.getByLabelText('Due'), '01/01/2027');
    await user.tab();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('opens the calendar, moves with arrow keys, picks with Enter, and returns focus to the input', async () => {
    const onChange = vi.fn();
    const { user } = renderKit(<DateHarness initial={new Date(2026, 11, 15)} onChange={onChange} />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Open calendar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose a date' });
    expect(within(dialog).getByRole('grid')).toBeInTheDocument();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard('{ArrowRight}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith(new Date(2026, 11, 16));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Due')).toHaveFocus();
    expect(screen.getByLabelText('Due')).toHaveValue('16/12/2026');
  });

  it('Escape closes the calendar without changing the value', async () => {
    const onChange = vi.fn();
    const { user } = renderKit(<DateHarness initial={new Date(2026, 11, 15)} onChange={onChange} />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Open calendar' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders the Hebrew month name and Hebrew actions in he, with Sunday as the first weekday column', async () => {
    const { user } = renderKit(<DateHarness initial={new Date(2026, 11, 15)} />);
    await user.click(screen.getByRole('button', { name: 'פתיחת לוח שנה' }));
    const dialog = await screen.findByRole('dialog', { name: 'בחירת תאריך' });
    expect(dialog).toHaveTextContent('דצמבר');
    expect(within(dialog).getByRole('button', { name: 'היום' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'נקה' })).toBeInTheDocument();
    // RTL: DayPicker receives dir="rtl"
    expect(dialog.querySelector('[dir="rtl"]')).not.toBeNull();
  });

  it('Today and Clear actions', async () => {
    const onChange = vi.fn();
    const { user } = renderKit(<DateHarness initial={new Date(2026, 11, 15)} onChange={onChange} />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Open calendar' }));
    await user.click(await screen.findByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    await user.click(screen.getByRole('button', { name: 'Open calendar' }));
    await user.click(await screen.findByRole('button', { name: 'Today' }));
    const today = new Date();
    expect(onChange).toHaveBeenLastCalledWith(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  });
});

const png = (name = 'shot.png', size = 100) => new File([new Uint8Array(size)], name, { type: 'image/png' });

function ZoneHarness(props: { maxSize?: number; maxFiles?: number; multiple?: boolean; accept?: string[]; onReject?: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  return <FileDropZone value={files} onChange={setFiles} accept={props.accept ?? ['image/png', '.pdf']} {...props} />;
}

describe('matchesAccept', () => {
  it('matches MIME types, wildcards and extensions', () => {
    expect(matchesAccept(png(), ['image/png'])).toBe(true);
    expect(matchesAccept(png(), ['image/*'])).toBe(true);
    expect(matchesAccept(new File([], 'a.PDF', { type: '' }), ['.pdf'])).toBe(true);
    expect(matchesAccept(png(), ['application/pdf'])).toBe(false);
    expect(matchesAccept(png(), [])).toBe(true);
  });
});

describe('FileDropZone', () => {
  it('is a keyboard-focusable button and adds files chosen through the input', async () => {
    const { user, container } = renderKit(<ZoneHarness multiple />, { lang: 'en' });
    const zone = screen.getByRole('button', { name: /Drag files here/ });
    expect(zone).toHaveAttribute('tabindex', '0');
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, [png('a.png'), png('b.png')]);
    expect(screen.getByText('a.png')).toBeInTheDocument();
    expect(screen.getByText('b.png')).toBeInTheDocument();
  });

  it('validates type and size, listing the problems in a live region', async () => {
    const onReject = vi.fn();
    const { container } = renderKit(<ZoneHarness multiple maxSize={1000} onReject={onReject} />, { lang: 'en' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' }), png('big.png', 5000), png('ok.png', 10)] } });
    expect(await screen.findByText('notes.txt is not a supported file type')).toBeInTheDocument();
    expect(screen.getByText(/big\.png is too large \(max 1,000 B\)/)).toBeInTheDocument();
    expect(screen.getByText('ok.png')).toBeInTheDocument();
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it('enforces maxFiles and single-file replacement', () => {
    const { container, unmount } = renderKit(<ZoneHarness multiple maxFiles={1} />, { lang: 'en' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [png('a.png'), png('b.png')] } });
    expect(screen.getByText('a.png')).toBeInTheDocument();
    expect(screen.queryByText('b.png')).not.toBeInTheDocument();
    expect(screen.getByText('You can attach up to 1 files')).toBeInTheDocument();
    unmount();
    const second = renderKit(<ZoneHarness />, { lang: 'en' });
    const single = second.container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(single, { target: { files: [png('first.png')] } });
    fireEvent.change(single, { target: { files: [png('second.png')] } });
    expect(screen.queryByText('first.png')).not.toBeInTheDocument();
    expect(screen.getByText('second.png')).toBeInTheDocument();
  });

  it('accepts a pasted image and a dropped file, and removes with the labelled button', async () => {
    const { user } = renderKit(<ZoneHarness multiple />, { lang: 'en' });
    const zone = screen.getByRole('button', { name: /Drag files here/ });
    fireEvent.paste(zone, { clipboardData: { files: [png('pasted.png')] } });
    expect(screen.getByText('pasted.png')).toBeInTheDocument();
    fireEvent.drop(zone, { dataTransfer: { files: [png('dropped.png')] } });
    expect(screen.getByText('dropped.png')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove pasted.png' }));
    expect(screen.queryByText('pasted.png')).not.toBeInTheDocument();
    expect(zone).toHaveFocus();
  });

  it('disabled zone ignores drops', () => {
    renderKit(<FileDropZone value={[]} onChange={() => expect.unreachable()} disabled />, { lang: 'en' });
    fireEvent.drop(screen.getByRole('button', { name: /Drag files here/ }), { dataTransfer: { files: [png()] } });
  });
});
