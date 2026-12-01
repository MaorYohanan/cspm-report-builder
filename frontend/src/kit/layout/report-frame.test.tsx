import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { usePrefs } from '../../lib/prefs';
import type { ComponentProps } from 'react';
import { ReportRail, StepHeader } from '.';

const setLang = (lang: 'he' | 'en') => act(() => usePrefs.setState({ lang }));
beforeEach(() => {
  localStorage.clear();
  setLang('en');
});

describe('StepHeader', () => {
  it('eyebrow "Step n of 4", the single h1, the goal, the previous-step chip and the actions slot', () => {
    render(<StepHeader index={2} total={4} title="Findings" goal="Review and refine what goes into the report." status={<span>Details complete</span>} actions={<button type="button">Add finding</button>} />);
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Findings' })).toBeInTheDocument();
    expect(screen.getByText('Review and refine what goes into the report.')).toBeInTheDocument();
    expect(screen.getByText('Details complete')).toBeInTheDocument();
    const actions = screen.getByTestId('step-actions');
    expect(within(actions).getByRole('button', { name: 'Add finding' })).toBeInTheDocument();
    // actions are the LAST thing of the row: they sit at the inline-end in both directions
    expect(screen.getByTestId('step-header').lastElementChild).toBe(actions);
  });

  it('Hebrew eyebrow, and an eyebrow override for side pages', () => {
    setLang('he');
    const { rerender } = render(<StepHeader index={3} total={4} title="סקירה" />);
    expect(screen.getByText('שלב 3 מתוך 4')).toBeInTheDocument();
    rerender(<StepHeader index={2} total={4} eyebrow="Step 2 of 4 · Findings" title="Import" />);
    expect(screen.getByText('Step 2 of 4 · Findings')).toBeInTheDocument();
  });

  it('dense variant keeps the h1 and puts the goal on the title line; no actions = no actions slot', () => {
    render(<StepHeader dense index={2} total={4} title="Findings" goal="Goal" />);
    expect(screen.getByTestId('step-header')).toHaveAttribute('data-dense', 'true');
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByTestId('step-actions')).toBeNull();
  });
});

describe('ReportRail', () => {
  const rail = (props: Partial<ComponentProps<typeof ReportRail>> = {}) => (
    <MemoryRouter>
      <ReportRail title="Report card" id="demo" defaultOpen strip={<span data-testid="strip-content">55</span>} {...props}>
        <p>Body</p>
      </ReportRail>
    </MemoryRouter>
  );

  it('is a complementary landmark with an accessible name, open by default when told to', () => {
    render(rail());
    const aside = screen.getByRole('complementary', { name: 'Report card' });
    expect(aside).toHaveAttribute('data-state', 'open');
    expect(within(aside).getByRole('heading', { level: 2, name: 'Report card' })).toBeInTheDocument();
    expect(within(aside).getByText('Body')).toBeInTheDocument();
  });

  it('defaultOpen=false starts as a slim strip with an expand button and the strip content (no rotated text)', () => {
    render(rail({ defaultOpen: false }));
    const aside = screen.getByRole('complementary', { name: 'Report card' });
    expect(aside).toHaveAttribute('data-state', 'closed');
    expect(within(aside).getByTestId('strip-content')).toBeInTheDocument();
    expect(within(aside).queryByText('Body')).toBeNull();
    expect(within(aside).getByRole('button', { name: 'Open the panel' })).toHaveAttribute('aria-expanded', 'false');
    expect(aside.innerHTML).not.toContain('writing-mode');
  });

  it('remembers the choice per id (cspm2_rail_<id>) and another id keeps its own default', async () => {
    const user = userEvent.setup();
    const first = render(rail());
    await user.click(screen.getByRole('button', { name: 'Collapse the panel' }));
    expect(localStorage.getItem('cspm2_rail_demo')).toBe('closed');
    expect(screen.getByRole('complementary')).toHaveAttribute('data-state', 'closed');
    first.unmount();
    const second = render(rail());
    expect(screen.getByRole('complementary')).toHaveAttribute('data-state', 'closed'); // remembered
    second.unmount();
    render(rail({ id: 'other' }));
    expect(screen.getByRole('complementary')).toHaveAttribute('data-state', 'open'); // its own default
  });
});
