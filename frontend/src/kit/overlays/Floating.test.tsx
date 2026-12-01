import { screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../forms/Button';
import { renderKit } from '../forms/testUtils';
import { DropdownMenu, type MenuEntry } from './DropdownMenu';
import { Popover } from './Popover';
import { Tooltip, TooltipProvider } from './Tooltip';

describe('DropdownMenu', () => {
  function H({ onDelete, onEdit }: { onDelete?: () => void; onEdit?: () => void }) {
    const [hidden, setHidden] = useState(true);
    const [sort, setSort] = useState('severity');
    const items: MenuEntry[] = [
      { id: 'edit', label: 'Edit', shortcut: ['E'], onSelect: onEdit },
      { id: 'hidden', type: 'checkbox', label: 'Show hidden', checked: hidden, onCheckedChange: setHidden },
      {
        id: 'sort',
        type: 'radio',
        value: sort,
        onValueChange: setSort,
        options: [
          { value: 'severity', label: 'By severity' },
          { value: 'id', label: 'By ID' },
        ],
      },
      { id: 's', type: 'separator' },
      { id: 'sub', type: 'submenu', label: 'Export to', items: [{ id: 'csv', label: 'CSV' }] },
      { id: 'off', label: 'Disabled', disabled: true },
      { id: 'del', label: 'Delete', destructive: true, onSelect: onDelete },
    ];
    return <DropdownMenu items={items} trigger={<Button>Actions</Button>} />;
  }

  it('opens from the keyboard, navigates with arrows, runs an item and returns focus to the trigger', async () => {
    const onEdit = vi.fn();
    const { user } = renderKit(<H onEdit={onEdit} />, { lang: 'en' });
    const trigger = screen.getByRole('button', { name: 'Actions' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').length).toBeGreaterThan(0);
    await waitFor(() => expect(within(menu).getByRole('menuitem', { name: /Edit/ })).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(onEdit).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('checkable and radio items keep the menu semantics and update state', async () => {
    const { user } = renderKit(<H />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const check = await screen.findByRole('menuitemcheckbox', { name: 'Show hidden' });
    expect(check).toHaveAttribute('aria-checked', 'true');
    await user.click(check);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Show hidden' })).toHaveAttribute('aria-checked', 'false');
    const radio = screen.getByRole('menuitemradio', { name: 'By ID' });
    expect(radio).toHaveAttribute('aria-checked', 'false');
    await user.click(radio);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(await screen.findByRole('menuitemradio', { name: 'By ID' })).toHaveAttribute('aria-checked', 'true');
  });

  it('marks disabled items and styles destructive ones', async () => {
    const onDelete = vi.fn();
    const { user } = renderKit(<H onDelete={onDelete} />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const disabled = await screen.findByRole('menuitem', { name: 'Disabled' });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    const del = screen.getByRole('menuitem', { name: 'Delete' });
    expect(del.className).toContain('text-danger');
    await user.click(del);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('Escape closes the menu', async () => {
    const { user } = renderKit(<H />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('RTL: the submenu opens with ArrowLeft (toward the inline end), not ArrowRight', async () => {
    const { user } = renderKit(<H />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const sub = await screen.findByRole('menuitem', { name: /Export to/ });
    sub.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.queryByRole('menuitem', { name: 'CSV' })).not.toBeInTheDocument();
    await user.keyboard('{ArrowLeft}');
    expect(await screen.findByRole('menuitem', { name: 'CSV' })).toBeInTheDocument();
  });

  it('LTR: the submenu opens with ArrowRight', async () => {
    const { user } = renderKit(<H />, { lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const sub = await screen.findByRole('menuitem', { name: /Export to/ });
    sub.focus();
    await user.keyboard('{ArrowRight}');
    expect(await screen.findByRole('menuitem', { name: 'CSV' })).toBeInTheDocument();
  });
});

describe('Popover', () => {
  it('is a named dialog, Escape closes it and focus returns to the trigger', async () => {
    const { user } = renderKit(
      <Popover label="More filters" title="More filters" showClose trigger={<Button>Filters</Button>}>
        <input aria-label="owner" />
      </Popover>,
      { lang: 'en' },
    );
    const trigger = screen.getByRole('button', { name: 'Filters' });
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'More filters' });
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});

describe('Tooltip', () => {
  it('shows on keyboard focus, describes the trigger, and Escape dismisses it', async () => {
    const { user } = renderKit(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="Add finding">
          <button type="button" aria-label="Add">
            +
          </button>
        </Tooltip>
      </TooltipProvider>,
      { lang: 'en' },
    );
    await user.tab();
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent('Add finding');
    expect(screen.getByRole('button', { name: 'Add' })).toHaveAccessibleDescription('Add finding');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  });

  it('shows on hover after the delay', async () => {
    const { user } = renderKit(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="Delete permanently">
          <button type="button">del</button>
        </Tooltip>
      </TooltipProvider>,
      { lang: 'en' },
    );
    await user.hover(screen.getByRole('button', { name: 'del' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Delete permanently');
  });
});
