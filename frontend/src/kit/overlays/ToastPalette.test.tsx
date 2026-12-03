import { act, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../forms/Button';
import { renderKit } from '../forms/testUtils';
import { useHotkeys } from '../forms/useHotkeys';
import { CommandPalette, type PaletteGroup } from './CommandPalette';
import { toast } from './toastStore';
import { ToastHost } from './ToastHost';
import { useCommandPaletteHotkey } from './useCommandPaletteHotkey';

describe('Toasts', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    act(() => toast.dismiss());
    vi.useRealTimers();
  });

  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it('renders each kind in a polite status region with a text label (not colour alone)', async () => {
    renderKit(<ToastHost />, { lang: 'en', advanceTimers: vi.advanceTimersByTime });
    act(() => {
      toast.info('Sync started');
      toast.error('Save failed');
    });
    expect(await screen.findByText('Sync started')).toBeInTheDocument();
    const region = screen.getByRole('region', { name: /Notifications/ });
    expect(region).toBeInTheDocument();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    expect(screen.getByText('Error:')).toBeInTheDocument(); // visually-hidden kind prefix
  });

  it('keeps at most five stacked, dropping the oldest', async () => {
    renderKit(<ToastHost />, { lang: 'en', advanceTimers: vi.advanceTimersByTime });
    act(() => {
      for (let i = 1; i <= 7; i++) toast.info(`Message ${i}`);
    });
    await screen.findByText('Message 7');
    expect(screen.queryByText('Message 1')).not.toBeInTheDocument();
    expect(screen.queryByText('Message 2')).not.toBeInTheDocument();
    expect(screen.getByText('Message 3')).toBeInTheDocument();
    expect(screen.getAllByText(/^Message \d$/)).toHaveLength(5);
  });

  it('auto-dismisses after 15 seconds by default, honours a shorter duration and caps a longer one (or Infinity) at 15 seconds', async () => {
    renderKit(<ToastHost />, { lang: 'en', advanceTimers: vi.advanceTimersByTime });
    act(() => {
      toast.success('Default');
      toast.warning('Short', { duration: 2000 });
      toast.info('Capped', { duration: Infinity });
    });
    await screen.findByText('Default');
    await advance(2500);
    expect(screen.queryByText('Short')).not.toBeInTheDocument();
    expect(screen.getByText('Default')).toBeInTheDocument();
    await advance(13_000);
    expect(screen.queryByText('Default')).not.toBeInTheDocument();
    expect(screen.queryByText('Capped')).not.toBeInTheDocument();
  });

  it('is closable and runs its action', async () => {
    const onClick = vi.fn();
    const { user } = renderKit(<ToastHost />, { lang: 'en', advanceTimers: vi.advanceTimersByTime });
    act(() => {
      toast.success('Saved', { action: { label: 'Undo', onClick } });
    });
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText('Saved')).not.toBeInTheDocument()); // acting on a toast closes it
    act(() => {
      toast.info('Plain');
    });
    await user.click(await screen.findByRole('button', { name: 'Dismiss notification' }));
    await waitFor(() => expect(screen.queryByText('Plain')).not.toBeInTheDocument());
  });

  it('pauses the timer while hovered', async () => {
    const { user } = renderKit(<ToastHost />, { lang: 'en', advanceTimers: vi.advanceTimersByTime });
    act(() => {
      toast.info('Hold me', { duration: 3000 });
    });
    const item = await screen.findByText('Hold me');
    await user.hover(item);
    await advance(10_000);
    expect(screen.getByText('Hold me')).toBeInTheDocument();
    await user.unhover(item);
    await advance(3500);
    expect(screen.queryByText('Hold me')).not.toBeInTheDocument();
  });

  it('Hebrew labels come from the catalogue', async () => {
    renderKit(<ToastHost />, { advanceTimers: vi.advanceTimersByTime });
    act(() => {
      toast.error('נכשל');
    });
    await screen.findByText('נכשל');
    expect(screen.getByRole('button', { name: 'סגירת ההודעה' })).toBeInTheDocument();
  });
});

describe('useHotkeys', () => {
  function H({ onKey }: { onKey: () => void }) {
    useHotkeys('e', onKey);
    return <input aria-label="field" />;
  }

  it('fires outside inputs and ignores typing targets and modified keys', async () => {
    const onKey = vi.fn();
    const { user } = renderKit(<H onKey={onKey} />);
    await user.keyboard('e');
    expect(onKey).toHaveBeenCalledTimes(1);
    await user.click(screen.getByLabelText('field'));
    await user.keyboard('e');
    expect(onKey).toHaveBeenCalledTimes(1);
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('{Control>}e{/Control}');
    expect(onKey).toHaveBeenCalledTimes(1);
  });
});

const GROUPS: PaletteGroup[] = [
  {
    id: 'pages',
    heading: 'Pages',
    items: [{ id: 'overview', label: 'Overview', shortcut: ['G', 'O'], onSelect: vi.fn() }],
  },
  {
    id: 'findings',
    heading: 'Findings',
    items: [
      { id: 'f1', label: 'Internet-facing container with log4j-core', code: 'VULN-001', onSelect: vi.fn() },
      { id: 'f2', label: 'Kubernetes namespace without Pod Security', code: 'CSPM-033', onSelect: vi.fn() },
    ],
  },
  { id: 'actions', heading: 'Actions', items: [{ id: 'pdf', label: 'Export PDF', keywords: ['download'], onSelect: vi.fn() }] },
];

function PaletteHarness({ groups = GROUPS }: { groups?: PaletteGroup[] }) {
  const [open, setOpen] = useState(false);
  useCommandPaletteHotkey(() => setOpen((o) => !o));
  return (
    <>
      <Button onClick={() => setOpen(true)}>opener</Button>
      <CommandPalette open={open} onOpenChange={setOpen} groups={groups} />
    </>
  );
}

describe('CommandPalette', () => {
  it('Ctrl+K opens and toggles it, even from inside an input', async () => {
    const { user } = renderKit(
      <>
        <input aria-label="field" />
        <PaletteHarness />
      </>,
      { lang: 'en' },
    );
    await user.click(screen.getByLabelText('field'));
    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    await user.keyboard('{Control>}k{/Control}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('Cmd+K (meta) works too', async () => {
    const { user } = renderKit(<PaletteHarness />, { lang: 'en' });
    await user.keyboard('{Meta>}k{/Meta}');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('shows groups with headings, mono codes and shortcut hints, focuses the input', async () => {
    const { user } = renderKit(<PaletteHarness />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'opener' }));
    const input = await screen.findByRole('combobox');
    await waitFor(() => expect(input).toHaveFocus());
    expect(screen.getByText('Pages')).toBeInTheDocument();
    expect(screen.getByText('Findings')).toBeInTheDocument();
    expect(screen.getByText('VULN-001')).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  it('filters by label, code and keywords, and shows the empty state', async () => {
    const { user } = renderKit(<PaletteHarness />, { lang: 'en' });
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('log4j');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option')).toHaveTextContent('VULN-001');
    await user.clear(screen.getByRole('combobox'));
    await user.keyboard('CSPM-033');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    await user.clear(screen.getByRole('combobox'));
    await user.keyboard('download');
    await waitFor(() => expect(screen.getByRole('option')).toHaveTextContent('Export PDF'));
    await user.clear(screen.getByRole('combobox'));
    await user.keyboard('zzzqq');
    expect(await screen.findByText('No results found')).toBeInTheDocument();
  });

  it('arrow keys + Enter run the item and close the palette; focus returns to the opener', async () => {
    const onSelect = vi.fn();
    const groups: PaletteGroup[] = [{ id: 'a', heading: 'Actions', items: [{ id: 'x', label: 'First', onSelect: vi.fn() }, { id: 'y', label: 'Second', onSelect }] }];
    const { user } = renderKit(<PaletteHarness groups={groups} />, { lang: 'en' });
    const opener = screen.getByRole('button', { name: 'opener' });
    await user.click(opener);
    await screen.findByRole('combobox');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('Escape closes it, and Hebrew strings are used in he', async () => {
    const { user } = renderKit(<PaletteHarness />);
    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'לוח פקודות' });
    expect(within(dialog).getByPlaceholderText('חיפוש עמודים, ממצאים ופעולות…')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
