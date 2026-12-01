import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { usePrefs } from '../../lib/prefs';
import { Breadcrumb, MasterDetail, NotificationsBell, PageHeader, PreviewRail, ReportStepBar, ReportStepper, SaveStatus, Sidebar, StepMenu, type ReportStep, type SidebarItem } from '.';

const setLang = (lang: 'he' | 'en') => act(() => usePrefs.setState({ lang }));
beforeEach(() => {
  localStorage.clear();
  setLang('en');
});

const STEPS: ReportStep[] = [
  { id: 'details', label: 'Details', state: 'done', to: '/d' },
  { id: 'findings', label: 'Findings', state: 'current', detail: '97 findings', to: '/f' },
  { id: 'review', label: 'Review', state: 'attention', warnings: 2, to: '/r' },
  { id: 'export', label: 'Export', state: 'disabled', to: '/e' },
];

describe('ReportStepper (slim strip)', () => {
  it('renders steps as links with aria-current on the current one and speaks every state', () => {
    render(
      <MemoryRouter>
        <ReportStepper steps={STEPS} label="Report steps" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Report steps' });
    expect(within(nav).getAllByRole('link')).toHaveLength(3); // the disabled step is not a link
    expect(within(nav).getByRole('link', { name: /Findings/ })).toHaveAttribute('aria-current', 'step');
    expect(within(nav).getByRole('link', { name: /Details.*Done/ })).toHaveAttribute('href', '/d');
    expect(within(nav).getByRole('link', { name: /Review.*Needs attention/ })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByText('2 warnings')).toBeInTheDocument();
    expect(within(nav).getByText(/Export/).closest('[aria-disabled="true"]')).toBeInTheDocument();
    expect(within(nav).getAllByText(/Not available yet/).length).toBeGreaterThan(0);
  });

  it('is one slim row: h-11 strip, each tab fills the height, markers per state (check / dot / warning count / hollow / lock)', () => {
    render(
      <MemoryRouter>
        <ReportStepper steps={[...STEPS.slice(0, 3), { id: 'x', label: 'Later', state: 'todo', stateLabel: 'Not started', to: '/x' }, { id: 'e', label: 'Export', state: 'disabled' }]} label="Report steps" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Report steps' });
    expect(nav.className).toContain('h-11');
    for (const l of within(nav).getAllByRole('link')) expect(l.className).toContain('h-full');
    const kinds = [...nav.querySelectorAll('[data-marker]')].map((m) => m.getAttribute('data-marker'));
    expect(kinds).toEqual(['done', 'current', 'attention', 'todo', 'disabled']);
    expect(nav.querySelectorAll('[data-marker="attention"] bdi')[0]).toHaveTextContent('2');
  });

  it('shows the compact "n/4 ready" summary (done steps) at the inline-end', () => {
    render(
      <MemoryRouter>
        <ReportStepper steps={STEPS} label="Report steps" />
      </MemoryRouter>,
    );
    const summary = screen.getByTestId('stepper-summary');
    expect(summary).toHaveTextContent('1/4');
    expect(summary).toHaveTextContent('ready');
  });

  it('the long description is the tab tooltip; the short note stays a secondary text', () => {
    render(
      <MemoryRouter>
        <ReportStepper steps={[{ id: 'f', label: 'Findings', state: 'attention', warnings: 4, detail: '4 pending', title: '97 findings, 4 awaiting a decision', to: '/f' }]} label="Steps" />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: /Findings/ });
    expect(link).toHaveAttribute('title', '97 findings, 4 awaiting a decision');
    expect(link).toHaveTextContent('4 pending');
  });

  it('a step can be both attention and current, and a custom link renderer is honoured', () => {
    render(
      <ReportStepper
        label="Steps"
        steps={[{ id: 'r', label: 'Review', state: 'attention', isCurrent: true, warnings: 1 }]}
        renderLink={(_step, { children, ...rest }) => (
          <button type="button" {...rest}>
            {children}
          </button>
        )}
      />,
    );
    const btn = screen.getByRole('button', { name: /Review/ });
    expect(btn).toHaveAttribute('aria-current', 'step');
    expect(btn).toHaveTextContent('One warning');
  });

  it('works in Hebrew', () => {
    setLang('he');
    render(
      <ReportStepper
        label="שלבי הדוח"
        steps={[
          { id: 'a', label: 'פרטים', state: 'done', to: '/a' },
          { id: 'b', label: 'ממצאים', state: 'attention', warnings: 2, to: '/b' },
        ]}
      />,
    );
    expect(screen.getByRole('navigation', { name: 'שלבי הדוח' })).toBeInTheDocument();
    expect(screen.getByText('2 אזהרות')).toBeInTheDocument();
    expect(screen.getByTestId('stepper-summary')).toHaveTextContent('מוכנים');
  });
});

describe('ReportStepBar', () => {
  it('Back at the inline-start, primary Next at the inline-end with the destination hint; arrows flip in RTL via the directional class', () => {
    render(
      <MemoryRouter>
        <ReportStepBar label="Steps" back={{ label: 'Back: Details', to: '/d' }} next={{ label: 'Next: Review', hint: '(2 warnings)', to: '/r' }} center={<span>mid</span>} />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Steps' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Back: Details', 'Next: Review (2 warnings)']);
    expect(links[1]!.className).toContain('bg-accent');
    // back chevron = directional + rotated half a turn; next chevron = directional only
    expect(links[0]!.querySelector('svg')!.getAttribute('class')).toMatch(/flip-rtl.*rotate-180/);
    expect(links[1]!.querySelector('svg')!.getAttribute('class')).toMatch(/flip-rtl/);
    expect(links[1]!.querySelector('svg')!.getAttribute('class')).not.toMatch(/rotate-180/);
    expect(within(nav).getByText('mid')).toBeInTheDocument();
  });

  it('an action without a route is a button; Back may be absent', async () => {
    const user = userEvent.setup();
    let hits = 0;
    render(
      <MemoryRouter>
        <ReportStepBar label="Steps" next={{ label: 'Save as product version', onSelect: () => (hits += 1) }} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save as product version' }));
    expect(hits).toBe(1);
  });
});

function LocationProbe() {
  const l = useLocation();
  return <span data-testid="loc">{l.pathname + l.search}</span>;
}

describe('StepMenu', () => {
  it('lists every step with its note, checks the current one and navigates on choice keeping the view params', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/f?role=editor']}>
        <Breadcrumb items={[{ label: 'Report', to: '/' }, { label: 'Findings', node: <StepMenu steps={STEPS} currentId="findings" label="Go to step" /> }]} />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: /Findings/ }));
    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false']);
    await user.click(screen.getByRole('menuitemradio', { name: /Review/ }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/r?role=editor');
  });
});

describe('Sidebar (controlled, no router)', () => {
  const items: SidebarItem[] = [
    { id: 'o', to: '/', label: 'Overview', icon: 'overview', badge: { value: 2, tone: 'danger', label: '2 overdue scans' } },
    { id: 'a', to: '/admin', label: 'Admin', icon: 'admin', adminOnly: true, pinned: true },
  ];

  it('marks the active item, calls onNavigate, and shows only an icon rail when collapsed', async () => {
    const user = userEvent.setup();
    const seen: string[] = [];
    const { rerender } = render(
      <Sidebar items={items} isAdmin activeId="o" onNavigate={(i) => seen.push(i.id)} collapsed={false} onToggleCollapsed={() => undefined} brand={{ title: 'App' }} navLabel="Main" />,
    );
    expect(screen.getByRole('link', { name: /Overview/ })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('link', { name: /Admin/ }));
    expect(seen).toEqual(['a']);
    rerender(<Sidebar items={items} isAdmin activeId="o" collapsed onToggleCollapsed={() => undefined} brand={{ title: 'App' }} navLabel="Main" />);
    expect(screen.queryByText('App')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Overview/ })).toBeInTheDocument(); // still named for assistive tech
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('Topbar parts', () => {
  it('SaveStatus renders each state', async () => {
    const user = userEvent.setup();
    let retried = 0;
    const { rerender } = render(<SaveStatus state="saving" />);
    expect(screen.getByRole('status')).toHaveTextContent('Saving');
    rerender(<SaveStatus state="saved" savedAt="12:16" />);
    expect(screen.getByRole('status')).toHaveTextContent('Saved 12:16');
    rerender(<SaveStatus state="error" onRetry={() => retried++} />);
    expect(screen.getByRole('status')).toHaveTextContent('Save failed');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retried).toBe(1);
  });

  it('NotificationsBell puts the count in the accessible name', () => {
    const { rerender } = render(<NotificationsBell count={3} />);
    expect(screen.getByRole('button', { name: 'Notifications: 3 new' })).toBeInTheDocument();
    rerender(<NotificationsBell count={0} />);
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('Breadcrumb marks the last item as the current page', () => {
    render(
      <MemoryRouter>
        <Breadcrumb items={[{ label: 'Report', to: '/r' }, { label: 'Findings' }]} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Findings')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Report' })).toHaveAttribute('href', '/r');
  });

  it('PageHeader renders title, subtitle and actions', () => {
    render(<PageHeader title="Findings" subtitle="97 total" actions={<button>Add</button>} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Findings' })).toBeInTheDocument();
    expect(screen.getByText('97 total')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });
});

describe('MasterDetail width persistence', () => {
  const setup = () => render(<MasterDetail id="t1" defaultWidth={400} minMaster={300} maxMaster={600} master={<p>list</p>} detail={<p>detail</p>} />);

  it('uses the default width, resizes with arrow keys and stores it under a cspm2_ key', async () => {
    const user = userEvent.setup();
    setup();
    const sep = screen.getByRole('separator', { name: 'Resize the list' });
    expect(sep).toHaveAttribute('aria-valuenow', '400');
    sep.focus();
    await user.keyboard('{ArrowRight}'); // LTR: master at the left, ArrowRight widens it
    expect(sep).toHaveAttribute('aria-valuenow', '416');
    expect(localStorage.getItem('cspm2_split_t1')).toBe('416');
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(localStorage.getItem('cspm2_split_t1')).toBe('480');
  });

  it('restores the stored width on remount and respects min/max', async () => {
    const user = userEvent.setup();
    localStorage.setItem('cspm2_split_t1', '520');
    setup();
    const sep = screen.getByRole('separator');
    expect(sep).toHaveAttribute('aria-valuenow', '520');
    sep.focus();
    await user.keyboard('{End}');
    expect(sep).toHaveAttribute('aria-valuenow', '600');
    await user.keyboard('{Home}');
    expect(sep).toHaveAttribute('aria-valuenow', '300');
  });

  it('RTL: ArrowLeft widens the master (it sits at the right edge)', async () => {
    setLang('he');
    const user = userEvent.setup();
    setup();
    const sep = screen.getByRole('separator');
    sep.focus();
    await user.keyboard('{ArrowLeft}');
    expect(sep).toHaveAttribute('aria-valuenow', '416');
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(sep).toHaveAttribute('aria-valuenow', '384');
  });
});

describe('PreviewRail', () => {
  it('opens from the strip, collapses again and remembers the choice', async () => {
    const user = userEvent.setup();
    render(
      <PreviewRail id="t" title="Preview" foldBelow={100000}>
        <p>rail body</p>
      </PreviewRail>,
    );
    // jsdom has no matchMedia: "auto" resolves to folded until the user opens it
    const open = screen.getByRole('button', { name: 'Open the panel' });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    await user.click(open);
    expect(screen.getByText('rail body')).toBeInTheDocument();
    expect(localStorage.getItem('cspm2_rail_t')).toBe('open');
    await user.click(screen.getByRole('button', { name: 'Collapse the panel' }));
    expect(screen.queryByText('rail body')).not.toBeInTheDocument();
    expect(localStorage.getItem('cspm2_rail_t')).toBe('closed');
  });
});
