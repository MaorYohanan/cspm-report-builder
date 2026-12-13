import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePrefs } from '../../lib/prefs';
import { SEVERITY_ORDER } from '../../lib/syntheticFindings';
import { AnchorTabs, Banner, BarList, CategoryBadge, DistributionBar, Donut, EmptyState, EnvChip, IdPill, KeyValueList, Keycap, LineTrend, Pagination, ProgressBar, RiskTierBadge, SeverityBadge, Sparkline, StatCard, StateBadge, StatusBadge, Table, Tabs, TierGauge, deltaVerdict, pageList, tierForScore } from '.';

const setLang = (lang: 'he' | 'en') => act(() => usePrefs.setState({ lang }));
beforeEach(() => setLang('en'));

describe('badges: a text label is always present (never colour-only)', () => {
  it('SeverityBadge shows the severity word for every level, with and without the signal glyph', () => {
    for (const s of SEVERITY_ORDER) {
      const { container, unmount } = render(<SeverityBadge severity={s} signal />);
      expect(container.textContent?.trim().length).toBeGreaterThan(0);
      expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      unmount();
    }
    render(<SeverityBadge severity="critical" />);
    expect(screen.getByText('Critical')).toBeInTheDocument();
  });

  it('SeverityBadge is Hebrew in he', () => {
    setLang('he');
    render(<SeverityBadge severity="high" />);
    expect(screen.getByText('גבוה')).toBeInTheDocument();
  });

  it('StateBadge supports every state and the legacy aliases', () => {
    const { rerender } = render(<StateBadge state="temporary" />);
    expect(screen.getByText('Temporary')).toBeInTheDocument();
    rerender(<StateBadge state="temp" />);
    expect(screen.getByText('Temporary')).toBeInTheDocument();
    rerender(<StateBadge state="ack" />);
    expect(screen.getByText('Acknowledged')).toBeInTheDocument();
    rerender(<StateBadge state="excluded" />);
    expect(screen.getByText('Excluded')).toBeInTheDocument();
    rerender(<StateBadge state="looseMatch" />);
    expect(screen.getByText('Loose match')).toBeInTheDocument();
  });

  it('StatusBadge, RiskTierBadge, EnvChip, CategoryBadge, IdPill, Keycap render text; codes are LTR-isolated', () => {
    render(
      <>
        <StatusBadge status="overdue" />
        <StatusBadge status="noScans" />
        <RiskTierBadge tier={3} score={47} />
        <EnvChip env="preprod" />
        <CategoryBadge code="CSPM" />
        <IdPill>EAPM-003</IdPill>
        <Keycap>Ctrl</Keycap>
      </>,
    );
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('No scans')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('47')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('preprod')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('CSPM')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('EAPM-003')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('Ctrl').tagName).toBe('KBD');
  });
});

describe('StatCard delta carries meaning, not direction', () => {
  it('a decrease is good for lower-is-better, bad for higher-is-better', () => {
    expect(deltaVerdict({ value: -2, polarity: 'lower-is-better' })).toBe('good');
    expect(deltaVerdict({ value: 3, polarity: 'lower-is-better' })).toBe('bad');
    expect(deltaVerdict({ value: -2, polarity: 'higher-is-better' })).toBe('bad');
    expect(deltaVerdict({ value: 0, polarity: 'higher-is-better' })).toBe('flat');
  });

  it('renders the signed number plus a spoken verdict', () => {
    render(<StatCard label="Critical" value={6} delta={{ value: -2, polarity: 'lower-is-better', label: 'vs previous' }} />);
    expect(screen.getByText('-2')).toBeInTheDocument();
    expect(screen.getByText('(improved)')).toBeInTheDocument();
    expect(screen.getByText('vs previous')).toBeInTheDocument();
  });
});

describe('charts: accessible name + data table', () => {
  const data = [
    { key: 'critical', label: 'Critical', value: 6, tone: 'critical' as const },
    { key: 'high', label: 'High', value: 24, tone: 'high' as const },
  ];

  it('DistributionBar exposes a named image and a data table with counts and percentages', () => {
    render(<DistributionBar data={data} label="Findings by severity" />);
    expect(screen.getByRole('img', { name: 'Findings by severity' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Findings by severity' });
    expect(within(table).getByRole('row', { name: /Critical.*6 \(20%\)/ })).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /High.*24 \(80%\)/ })).toBeInTheDocument();
  });

  it('Donut shows the total and a data table', () => {
    render(<Donut data={data} label="Severity donut" centerLabel="findings" />);
    expect(screen.getByRole('img', { name: 'Severity donut' })).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Severity donut' })).getAllByRole('row')).toHaveLength(3);
  });

  it('BarList is a named list with a value per row', () => {
    render(<BarList label="By category" items={[{ key: 'a', label: 'CSPM', value: 38 }, { key: 'b', label: 'EAPM', value: 24 }]} />);
    const list = screen.getByRole('list', { name: 'By category' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('38')).toBeInTheDocument();
  });

  it('Sparkline and TierGauge are named images with a hidden table', () => {
    render(
      <>
        <Sparkline values={[63, 58, 53, 47]} label="Risk trend" />
        <TierGauge score={47} label="Risk score" />
      </>,
    );
    expect(screen.getByRole('img', { name: 'Risk trend' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Risk score: 47 / 100' })).toBeInTheDocument();
    const gauge = screen.getByRole('table', { name: 'Risk score' });
    expect(within(gauge).getByText('High')).toBeInTheDocument();
  });

  it('tierForScore maps the design-data scores to tiers 1-4', () => {
    expect([9, 22, 47, 71].map((s) => tierForScore(s))).toEqual([1, 2, 3, 4]);
  });

  describe('LineTrend time direction', () => {
    const points = [
      { label: 'v1.0', value: 63 },
      { label: 'v1.1', value: 58 },
      { label: 'v2.0', value: 53 },
      { label: 'v2.1', value: 47 },
    ];
    const xs = (container: HTMLElement) => [...container.querySelectorAll('circle')].map((c) => Number(c.getAttribute('cx')));

    it('default follows reading direction: oldest at the inline-start (right in RTL, left in LTR)', () => {
      setLang('he');
      const he = render(<LineTrend points={points} label="Risk per version" />);
      const rtl = xs(he.container);
      expect(rtl[0]).toBeGreaterThan(rtl[3] as number);
      he.unmount();
      setLang('en');
      const en = render(<LineTrend points={points} label="Risk per version" />);
      const ltr = xs(en.container);
      expect(ltr[0]).toBeLessThan(ltr[3] as number);
    });

    it('timeDirection="ltr" pins the oldest point to the left even in RTL', () => {
      setLang('he');
      const { container } = render(<LineTrend points={points} label="Risk per version" timeDirection="ltr" />);
      const x = xs(container);
      expect(x[0]).toBeLessThan(x[3] as number);
    });

    it('lists every point in the hidden table in chronological order', () => {
      render(<LineTrend points={points} label="Risk per version" />);
      const rows = within(screen.getByRole('table', { name: 'Risk per version' })).getAllByRole('row').slice(1);
      expect(rows.map((r) => r.textContent)).toEqual(['v1.063', 'v1.158', 'v2.053', 'v2.147']);
    });
  });
});

describe('Tabs', () => {
  const items = [
    { value: 'a', label: 'One', content: <p>Panel A</p> },
    { value: 'b', label: 'Two', content: <p>Panel B</p> },
    { value: 'c', label: 'Three', content: <p>Panel C</p> },
  ];

  it('LTR: ArrowRight moves to the next tab and activates it', async () => {
    const user = userEvent.setup();
    render(<Tabs items={items} label="Sections" />);
    const tabs = screen.getAllByRole('tab');
    tabs[0]?.focus();
    await user.keyboard('{ArrowRight}');
    expect(tabs[1]).toHaveFocus();
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Panel B')).toBeInTheDocument();
    await user.keyboard('{End}');
    expect(tabs[2]).toHaveFocus();
  });

  it('RTL: ArrowLeft moves to the NEXT tab', async () => {
    setLang('he');
    const user = userEvent.setup();
    render(<Tabs items={items} label="Sections" />);
    const tabs = screen.getAllByRole('tab');
    tabs[0]?.focus();
    await user.keyboard('{ArrowLeft}');
    expect(tabs[1]).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(tabs[0]).toHaveFocus();
  });

  it('skips disabled tabs and shows counts', async () => {
    const user = userEvent.setup();
    render(<Tabs label="x" items={[{ value: 'a', label: 'A', count: 3, content: 'a' }, { value: 'b', label: 'B', disabled: true }, { value: 'c', label: 'C', content: 'c' }]} />);
    expect(screen.getByRole('tab', { name: /A.*3/ })).toBeInTheDocument();
    screen.getAllByRole('tab')[0]?.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'C' })).toHaveFocus();
  });
});

describe('AnchorTabs', () => {
  it('links to section ids, marks the active one, and scrolls on click', async () => {
    const user = userEvent.setup();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(
      <>
        <AnchorTabs label="Sections" items={[{ id: 'sec-1', label: 'First' }, { id: 'sec-2', label: 'Second', count: 2 }]} />
        <section id="sec-1" />
        <section id="sec-2" />
      </>,
    );
    expect(screen.getByRole('link', { name: 'First' })).toHaveAttribute('aria-current', 'location');
    await user.click(screen.getByRole('link', { name: /Second/ }));
    expect(screen.getByRole('link', { name: /Second/ })).toHaveAttribute('aria-current', 'location');
    expect(screen.getByRole('link', { name: 'First' })).not.toHaveAttribute('aria-current');
    expect(scroll).toHaveBeenCalled();
  });
});

describe('Pagination', () => {
  it('pageList keeps first, last, current and siblings with gaps', () => {
    expect(pageList(1, 5)).toEqual([1, 2, 'gap-end', 5]);
    expect(pageList(6, 12)).toEqual([1, 'gap-start', 5, 6, 7, 'gap-end', 12]);
    expect(pageList(1, 1)).toEqual([1]);
  });

  it('marks the current page, disables prev on page 1, and reports changes', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function Host() {
      const [p, setP] = useState(1);
      return <Pagination page={p} pageCount={8} total={160} pageSize={20} onPageChange={(n) => { setP(n); onChange(n); }} />;
    }
    render(<Host />);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('1–20 of 160')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onChange).toHaveBeenLastCalledWith(2);
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('button', { name: 'Page 8' }));
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
  });
});

describe('misc data components', () => {
  it('KeyValueList renders a definition list, mono values and a safe external Reference link', () => {
    render(
      <KeyValueList
        items={[
          { key: 'p', label: 'Project', value: 'acme-prod', mono: true },
          { key: 'r', label: 'Reference', value: 'Wiz portal', reference: { href: 'https://example.com/issue' } },
        ]}
      />,
    );
    expect(screen.getByText('acme-prod')).toHaveAttribute('dir', 'ltr');
    const link = screen.getByRole('link', { name: 'Wiz portal' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('a Reference link only becomes a link for http(s) hrefs; javascript: / data: stay plain text (FE-3)', () => {
    render(
      <KeyValueList
        items={[
          { key: 'a', label: 'A', value: 'evil one', reference: { href: 'javascript:alert(1)' } },
          { key: 'b', label: 'B', value: 'evil two', reference: { href: 'data:text/html;base64,PHNjcmlwdD4=' } },
          { key: 'c', label: 'C', value: 'fine', reference: { href: 'https://example.com/x' } },
        ]}
      />,
    );
    expect(screen.getByText('evil one').closest('a')).toBeNull();
    expect(screen.getByText('evil two').closest('a')).toBeNull();
    expect(screen.getByText('fine').closest('a')).toHaveAttribute('href', 'https://example.com/x');
    expect(document.querySelectorAll('a[href^="javascript:"], a[href^="data:"]')).toHaveLength(0);
  });

  it('Banner uses alert for danger/warning and status otherwise; dismiss works', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    const { rerender } = render(<Banner tone="danger" title="Failed" onDismiss={onDismiss} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Failed');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onDismiss).toHaveBeenCalled();
    rerender(<Banner tone="info" title="FYI" />);
    expect(screen.getByRole('status')).toHaveTextContent('FYI');
  });

  it('EmptyState, ProgressBar and Table', () => {
    render(
      <>
        <EmptyState title="No findings" hint="Import some" actions={<button>Import</button>} />
        <ProgressBar value={40} label="Import progress" />
        <Table caption="Scans" data={[{ id: 'x', n: 'payments' }]} getRowId={(r) => r.id} columns={[{ id: 'n', header: 'Product', cell: (r) => r.n }]} />
      </>,
    );
    expect(screen.getByText('No findings')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Import progress' })).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByRole('table', { name: 'Scans' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Product' })).toBeInTheDocument();
  });

  it('Table rows: clickable rows get the hover state, static rows opt out, dimmed rows are recessed, the header is a group bar', () => {
    const data = [
      { id: 'a', n: 'alpha' },
      { id: 'b', n: 'beta' },
    ];
    const cols = [{ id: 'n', header: 'Product', cell: (r: { n: string }) => r.n }];
    const { rerender } = render(<Table caption="T" data={data} getRowId={(r) => r.id} columns={cols} onRowClick={() => undefined} isRowDimmed={(r) => r.id === 'b'} />);
    const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
    expect(rowOf('alpha')).toHaveClass('row-state', 'cursor-pointer');
    expect(rowOf('alpha')).not.toHaveClass('row-static');
    expect(rowOf('beta')).toHaveAttribute('data-dimmed', 'true');
    expect(rowOf('beta')).toHaveClass('border-dashed');
    expect(screen.getByRole('columnheader', { name: 'Product' }).closest('tr')).toHaveClass('bg-group-header');
    rerender(<Table caption="T" data={data} getRowId={(r) => r.id} columns={cols} />);
    expect(rowOf('alpha')).toHaveClass('row-static');
    expect(rowOf('alpha')).not.toHaveClass('cursor-pointer');
  });
});
