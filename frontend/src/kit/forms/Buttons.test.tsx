import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button, IconButton } from './Button';
import { KitIcon } from './icons';
import { SplitButton } from './SplitButton';
import { renderKit } from './testUtils';

describe('Button', () => {
  it('renders each variant as a button and fires onClick', async () => {
    const onClick = vi.fn();
    const { user } = renderKit(
      <>
        {(['primary', 'secondary', 'ghost', 'danger'] as const).map((v) => (
          <Button key={v} variant={v} onClick={onClick}>
            {v}
          </Button>
        ))}
      </>,
    );
    expect(screen.getAllByRole('button')).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'danger' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('loading sets aria-busy, ignores clicks and stays focusable', async () => {
    const onClick = vi.fn();
    const { user } = renderKit(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b).toHaveAttribute('aria-busy', 'true');
    expect(b).toHaveAttribute('aria-disabled', 'true');
    await user.click(b);
    expect(onClick).not.toHaveBeenCalled();
    expect(b).toHaveFocus();
  });

  it('disabled buttons cannot be activated by keyboard', async () => {
    const onClick = vi.fn();
    const { user } = renderKit(
      <Button disabled onClick={onClick}>
        X
      </Button>,
    );
    await user.tab();
    await user.keyboard('{Enter}');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('IconButton exposes its aria-label as the accessible name', () => {
    renderKit(
      <IconButton aria-label="Add">
        <KitIcon name="plus" />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });
});

describe('SplitButton', () => {
  it('main part runs the default action; chevron opens a keyboard-operable menu', async () => {
    const main = vi.fn();
    const ack = vi.fn();
    const { user } = renderKit(
      <SplitButton
        label="Exclude"
        onClick={main}
        menuLabel="More"
        items={[
          { id: 'ack', label: 'Acknowledge', onSelect: ack },
          { id: 'temp', label: 'Temporary' },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Exclude' }));
    expect(main).toHaveBeenCalledTimes(1);

    const chevron = screen.getByRole('button', { name: 'More' });
    chevron.focus();
    await user.keyboard('{Enter}');
    const items = await screen.findAllByRole('menuitem');
    expect(items).toHaveLength(2);
    await user.keyboard('{Enter}');
    expect(ack).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(chevron).toHaveFocus(); // focus returns to the trigger
  });
});
