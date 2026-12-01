import { act, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from '../forms/Button';
import { renderKit } from '../forms/testUtils';
import { Dialog } from './Dialog';
import { DialogHost } from './DialogHost';
import { alertDialog, confirmDialog, promptText, resetDialogs } from './dialogStore';
import { Drawer } from './Drawer';

afterEach(() => resetDialogs());

describe('Dialog', () => {
  function H({ onOpen }: { onOpen?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button
          onClick={() => {
            onOpen?.();
            setOpen(true);
          }}
        >
          open
        </Button>
        <Dialog open={open} onOpenChange={setOpen} title="Edit title" description="Desc" footer={<Button onClick={() => setOpen(false)}>Done</Button>}>
          <input aria-label="field" />
        </Dialog>
      </>
    );
  }

  it('is a modal dialog with a name, traps focus, closes on Escape and returns focus to the opener', async () => {
    const { user } = renderKit(<H />, { lang: 'en' });
    const opener = screen.getByRole('button', { name: 'open' });
    await user.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Edit title' });
    expect(dialog).toHaveAccessibleDescription('Desc');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // focus starts inside and cycles within the dialog
    expect(dialog.contains(document.activeElement)).toBe(true);
    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('close button has a catalogue label (Hebrew)', async () => {
    const { user } = renderKit(<H />);
    await user.click(screen.getByRole('button', { name: 'open' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'סגירה' })).toBeInTheDocument();
  });
});

describe('confirm / alert / prompt (imperative API)', () => {
  it('confirm resolves true on the confirm button and false on cancel; returns focus to the opener', async () => {
    const { user } = renderKit(
      <>
        <button type="button">opener</button>
        <DialogHost />
      </>,
      { lang: 'en' },
    );
    const opener = screen.getByRole('button', { name: 'opener' });
    opener.focus();
    let p = confirmDialog({ title: 'Save version?', message: 'It becomes a draft.' });
    const dialog = await screen.findByRole('alertdialog', { name: 'Save version?' });
    expect(dialog).toHaveTextContent('It becomes a draft.');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await expect(p).resolves.toBe(true);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();

    p = confirmDialog({ title: 'Again?' });
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await expect(p).resolves.toBe(false);
  });

  it('non-danger: focus starts on Confirm and Enter confirms', async () => {
    const { user } = renderKit(<DialogHost />, { lang: 'en' });
    const p = confirmDialog({ title: 'Go?' });
    const confirm = await screen.findByRole('button', { name: 'Confirm' });
    await waitFor(() => expect(confirm).toHaveFocus());
    await user.keyboard('{Enter}');
    await expect(p).resolves.toBe(true);
  });

  it('danger: default focus is Cancel, Enter does not confirm, Escape cancels', async () => {
    const { user } = renderKit(<DialogHost />, { lang: 'en' });
    let settled: boolean | undefined;
    const p = confirmDialog({ title: 'Delete user?', danger: true, confirmLabel: 'Delete' }).then((v) => (settled = v));
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(cancel).toHaveFocus());

    // Enter from the dialog body (not on a button) must not confirm
    const dialog = screen.getByRole('alertdialog');
    await user.click(dialog);
    await user.keyboard('{Enter}');
    expect(settled).toBeUndefined();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    // Enter on the default-focused Cancel cancels
    cancel.focus();
    await user.keyboard('{Enter}');
    await p;
    expect(settled).toBe(false);
  });

  it('danger: Escape resolves false', async () => {
    const { user } = renderKit(<DialogHost />, { lang: 'en' });
    const p = confirmDialog({ title: 'Delete?', danger: true });
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    await expect(p).resolves.toBe(false);
  });

  it('messages are plain text: arrays become paragraphs and lists, HTML is never parsed', async () => {
    renderKit(<DialogHost />, { lang: 'en' });
    void confirmDialog({ title: 'T', message: ['First <b>para</b>', { list: ['one', 'two'] }] });
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.querySelector('b')).toBeNull();
    expect(dialog).toHaveTextContent('First <b>para</b>');
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
  });

  it('alert resolves when acknowledged', async () => {
    const { user } = renderKit(<DialogHost />, { lang: 'en' });
    const p = alertDialog({ title: 'Import finished', message: '14 added', tone: 'success' });
    await user.click(await screen.findByRole('button', { name: 'OK' }));
    await expect(p).resolves.toBeUndefined();
  });

  it('prompt returns the typed text, validates, and returns null on cancel', async () => {
    const { user } = renderKit(<DialogHost />, { lang: 'en' });
    const p = promptText({ title: 'Version name', label: 'Name', defaultValue: 'v1', required: true, validate: (v) => (v.length > 5 ? 'Too long' : null) });
    const input = await screen.findByLabelText(/Name/);
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue('v1');
    await user.clear(input);
    await user.keyboard('{Enter}');
    expect(await screen.findByText('A value is required')).toBeInTheDocument();
    await user.type(input, 'abcdefgh{Enter}');
    expect(await screen.findByText('Too long')).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, 'v2{Enter}');
    await expect(p).resolves.toBe('v2');

    const q = promptText({ title: 'Again', label: 'Name' });
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await expect(q).resolves.toBeNull();
  });

  it('queues requests and shows them one at a time', async () => {
    const { user } = renderKit(<DialogHost />, { lang: 'en' });
    const a = confirmDialog({ title: 'First' });
    const b = confirmDialog({ title: 'Second' });
    expect(await screen.findByRole('alertdialog', { name: 'First' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await expect(a).resolves.toBe(true);
    expect(await screen.findByRole('alertdialog', { name: 'Second' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(b).resolves.toBe(false);
  });

  it('two mounted hosts show a request only once', async () => {
    renderKit(
      <>
        <DialogHost />
        <DialogHost />
      </>,
      { lang: 'en' },
    );
    void confirmDialog({ title: 'Once' });
    await screen.findByRole('alertdialog');
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    await act(async () => resetDialogs());
  });
});

describe('Drawer', () => {
  function H({ onOpenChange }: { onOpenChange?: (o: boolean) => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>add</Button>
        <Drawer
          open={open}
          onOpenChange={(o) => {
            onOpenChange?.(o);
            setOpen(o);
          }}
          title="Add finding"
          headerExtra={<span>EAPM-003</span>}
          footer={<Button onClick={() => setOpen(false)}>Save</Button>}
        >
          <input aria-label="title" />
          <input aria-label="desc" />
        </Drawer>
      </>
    );
  }

  it('opens as a modal dialog with sticky header/footer, traps focus, Escape closes, focus returns', async () => {
    const { user } = renderKit(<H />, { lang: 'en' });
    const opener = screen.getByRole('button', { name: 'add' });
    await user.click(opener);
    const drawer = await screen.findByRole('dialog', { name: 'Add finding' });
    expect(drawer).toHaveAttribute('aria-modal', 'true');
    expect(drawer.querySelector('header')).not.toBeNull();
    expect(drawer.querySelector('footer')).not.toBeNull();
    expect(drawer).toHaveAttribute('data-side', 'start');
    for (let i = 0; i < 8; i++) {
      await user.tab();
      expect(drawer.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('a controlled drawer can refuse to close (unsaved-changes guard)', async () => {
    function Guarded() {
      return <Drawer open onOpenChange={() => undefined} title="Edit">
        <input aria-label="x" />
      </Drawer>;
    }
    const { user } = renderKit(<Guarded />, { lang: 'en' });
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('slides from the inline-start edge: right in RTL via logical classes', async () => {
    const { user } = renderKit(<H />);
    await user.click(screen.getByRole('button', { name: 'add' }));
    const drawer = await screen.findByRole('dialog');
    expect(drawer.className).toContain('start-0');
    expect(drawer.className).not.toMatch(/(^|\s)(left|right)-/);
    expect(document.documentElement.dir).toBe('rtl');
  });
});
