import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { MEMORY_ENTRIES } from '../../mocks';
import { renderScreen } from '../governance/_parts/common/testUtils';
import { MemoryBulkBar } from './MemoryBulkBar';
import { MemoryStatusFilter } from './MemoryStatusFilter';
import { StaleCleanupBanner } from './StaleCleanupBanner';
import { countMemory, effectiveSelection, matchesFilter, removeRisk } from './model';

afterEach(() => resetDialogs());

describe('memory model', () => {
  it('counts per chip, with loose match as a flag across statuses', () => {
    const c = countMemory(MEMORY_ENTRIES);
    expect(c.all).toBe(MEMORY_ENTRIES.length);
    expect(c.active + c.stale + c.tempConsumed).toBe(c.all);
    expect(c.loose).toBe(MEMORY_ENTRIES.filter((e) => e.looseMatch).length);
  });

  it('matchesFilter: all matches everything, loose is the flag, the rest are statuses', () => {
    const sample = { status: 'active', looseMatch: true } as const;
    expect(matchesFilter(sample, 'all')).toBe(true);
    expect(matchesFilter(sample, 'loose')).toBe(true);
    expect(matchesFilter(sample, 'active')).toBe(true);
    expect(matchesFilter(sample, 'stale')).toBe(false);
  });

  it('removeRisk is high only when an ACTIVE entry is in the list', () => {
    expect(removeRisk([{ status: 'stale', looseMatch: false }, { status: 'tempConsumed', looseMatch: false }]).hasActive).toBe(false);
    expect(removeRisk([{ status: 'stale', looseMatch: false }, { status: 'active', looseMatch: false }]).hasActive).toBe(true);
  });

  it('effectiveSelection never includes an entry that is not currently matched', () => {
    const matching = [{ id: 'a' }, { id: 'b' }];
    expect(effectiveSelection(matching, new Set(['a', 'zzz-hidden'])).map((e) => e.id)).toEqual(['a']);
  });
});

describe('MemoryBulkBar', () => {
  it('labels the action with the selection count, offers "select all N matching" and never mentions a status subset', () => {
    const onSelectAll = vi.fn();
    const onRemove = vi.fn();
    renderScreen(<MemoryBulkBar count={20} onRemove={onRemove} onClear={() => undefined} matching={{ total: 41, onSelectAll }} />, { lang: 'en' });
    const bar = screen.getByRole('region', { name: 'Actions on the selected entries' });
    expect(within(bar).getByText('20 entries selected')).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole('button', { name: 'Select all 41 matching the filter' }));
    expect(onSelectAll).toHaveBeenCalledOnce();
    fireEvent.click(within(bar).getByRole('button', { name: 'Remove 20 selected' }));
    expect(onRemove).toHaveBeenCalledOnce();
    expect(bar).not.toHaveTextContent(/stale|not-active/i);
  });

  it('uses the singular form for one entry and, when everything matching is selected, says so instead of offering the link', () => {
    renderScreen(<MemoryBulkBar count={1} onRemove={() => undefined} onClear={() => undefined} allMatchingSelected />, { lang: 'en' });
    expect(screen.getByRole('button', { name: 'Remove 1 selected' })).toBeInTheDocument();
    expect(screen.getByText('All entries matching the filter are selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Select all .* matching/ })).toBeNull();
  });
});

describe('StaleCleanupBanner', () => {
  it('renders nothing for 0 stale entries', () => {
    renderScreen(<StaleCleanupBanner count={0} onReview={() => undefined} onDismiss={() => undefined} />, { lang: 'en' });
    expect(screen.queryByTestId('stale-cleanup-banner')).toBeNull();
  });

  it('uses the singular text for one entry and wires review / dismiss', () => {
    const onReview = vi.fn();
    const onDismiss = vi.fn();
    renderScreen(<StaleCleanupBanner count={1} onReview={onReview} onDismiss={onDismiss} />, { lang: 'en' });
    expect(screen.getByText('1 entry was not seen in the last scan (stale).')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review stale entries' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss the suggestion' }));
    expect(onReview).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});

describe('MemoryStatusFilter', () => {
  it('pressing the active chip returns to All', () => {
    const onChange = vi.fn();
    renderScreen(<MemoryStatusFilter label="Filter" value="stale" onChange={onChange} counts={countMemory(MEMORY_ENTRIES)} />, { lang: 'en' });
    const chips = screen.getByRole('group', { name: 'Filter' });
    expect(within(chips).getByRole('button', { name: /^Stale/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(chips).getByRole('button', { name: /^Stale/ }));
    expect(onChange).toHaveBeenCalledWith('all');
    fireEvent.click(within(chips).getByRole('button', { name: /^Active/ }));
    expect(onChange).toHaveBeenCalledWith('active');
  });
});
