import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { MEMORY_ENTRIES } from '../../mocks';
import { renderScreen } from '../governance/_parts/common/testUtils';
import { MemoryBulkBar } from './MemoryBulkBar';
import { MemoryStatusFilter } from './MemoryStatusFilter';
import { translate, translatePlural, type MessageKey, type Params, type PluralKey } from '../../i18n';
import { confirmRemoveEntries } from './confirmRemove';
import { countMemory, effectiveSelection, matchesFilter, productsAtCap, removalSpan, removeRisk, sweptWith } from './model';

afterEach(() => resetDialogs());

describe('memory model', () => {
  it('counts per kind chip, backed by the stored source', () => {
    const c = countMemory(MEMORY_ENTRIES);
    expect(c.all).toBe(MEMORY_ENTRIES.length);
    expect(c.exclude + c.acknowledge + c.dropped + c.temporary).toBe(c.all);
    expect(c.exclude).toBe(MEMORY_ENTRIES.filter((e) => e.source === 'excepted').length);
    expect(c.temporary).toBe(MEMORY_ENTRIES.filter((e) => e.source === 'temp_excepted').length);
    expect(countMemory([{ source: 'deleted' }, { source: 'acknowledged' }, { source: 'deleted' }])).toEqual({ all: 3, exclude: 0, acknowledge: 1, dropped: 2, temporary: 0 });
  });

  it('matchesFilter: all matches everything, the rest map source -> kind', () => {
    expect(matchesFilter({ source: 'excepted' }, 'all')).toBe(true);
    expect(matchesFilter({ source: 'excepted' }, 'exclude')).toBe(true);
    expect(matchesFilter({ source: 'excepted' }, 'acknowledge')).toBe(false);
    expect(matchesFilter({ source: 'deleted' }, 'dropped')).toBe(true);
    expect(matchesFilter({ source: 'temp_excepted' }, 'temporary')).toBe(true);
  });

  it('removeRisk: every non-empty removal is the high-risk case (the finding comes back as active)', () => {
    expect(removeRisk([]).hasActive).toBe(false);
    expect(removeRisk([{ source: 'deleted' }]).hasActive).toBe(true);
    expect(removeRisk([{ source: 'temp_excepted' }, { source: 'acknowledged' }]).counts).toMatchObject({ all: 2, acknowledge: 1, temporary: 1 });
  });

  it('effectiveSelection never includes an entry that is not currently matched', () => {
    const matching = [{ id: 'a' }, { id: 'b' }];
    expect(effectiveSelection(matching, new Set(['a', 'zzz-hidden'])).map((e) => e.id)).toEqual(['a']);
  });
});

describe('MemoryBulkBar', () => {
  it('labels the action with the selection count, offers "select all N matching" and never mentions a kind subset', () => {
    const onSelectAll = vi.fn();
    const onRemove = vi.fn();
    renderScreen(<MemoryBulkBar count={20} onRemove={onRemove} onClear={() => undefined} matching={{ total: 41, onSelectAll }} />, { lang: 'en' });
    const bar = screen.getByRole('region', { name: 'Actions on the selected entries' });
    expect(within(bar).getByText('20 entries selected')).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole('button', { name: 'Select all 41 matching the filter' }));
    expect(onSelectAll).toHaveBeenCalledOnce();
    fireEvent.click(within(bar).getByRole('button', { name: 'Remove 20 selected' }));
    expect(onRemove).toHaveBeenCalledOnce();
    expect(bar).not.toHaveTextContent(/dropped|not-active/i);
  });

  it('uses the singular form for one entry and, when everything matching is selected, says so instead of offering the link', () => {
    renderScreen(<MemoryBulkBar count={1} onRemove={() => undefined} onClear={() => undefined} allMatchingSelected />, { lang: 'en' });
    expect(screen.getByRole('button', { name: 'Remove 1 selected' })).toBeInTheDocument();
    expect(screen.getByText('All entries matching the filter are selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Select all .* matching/ })).toBeNull();
  });
});

describe('MemoryStatusFilter (kind chips)', () => {
  it('shows a count per kind and pressing the active chip returns to All', () => {
    const onChange = vi.fn();
    renderScreen(<MemoryStatusFilter label="Filter" value="dropped" onChange={onChange} counts={countMemory(MEMORY_ENTRIES)} />, { lang: 'en' });
    const chips = screen.getByRole('group', { name: 'Filter' });
    expect(within(chips).getAllByRole('button').map((b) => (b.textContent ?? '').replace(/\d+$/, ''))).toEqual(['All', 'Exclude', 'Acknowledge', 'Dropped', 'Temporary']);
    expect(within(chips).getByRole('button', { name: /^Dropped/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(chips).getByRole('button', { name: /^Dropped/ }));
    expect(onChange).toHaveBeenCalledWith('all');
    fireEvent.click(within(chips).getByRole('button', { name: /^Temporary/ }));
    expect(onChange).toHaveBeenCalledWith('temporary');
  });
});

describe('removal side effects (the server sweeps same-rule / same-source entries)', () => {
  const e = (id: string, over: Partial<(typeof MEMORY_ENTRIES)[number]> = {}) => ({ id, productId: 'p1', subscription: 's1', title: id, ruleKey: 'configurationfindings|r1', source: 'excepted' as const, reason: '', ...over });

  it('sweptWith: same product + subscription + rule key + source go too; other sources, subscriptions, products and keyless entries stay', () => {
    const picked = e('a');
    const all = [
      picked,
      e('same-rule-older-title'),
      e('other-source', { source: 'acknowledged' }),
      e('other-subscription', { subscription: 's2' }),
      e('other-product', { productId: 'p2' }),
      e('other-rule', { ruleKey: 'configurationfindings|r2' }),
      e('no-key', { ruleKey: null }),
    ];
    expect(sweptWith(all, [picked]).map((x) => x.id)).toEqual(['same-rule-older-title']);
    expect(removalSpan(all, [picked])).toEqual({ selected: 1, extra: 1, max: 2 });
  });

  it('an entry without a rule key sweeps nothing, and the extras never include the picked entries', () => {
    const keyless = e('k', { ruleKey: null });
    expect(sweptWith([keyless, e('x')], [keyless])).toEqual([]);
    const a = e('a');
    const b = e('b');
    expect(sweptWith([a, b], [a, b])).toEqual([]);
    expect(removalSpan([a, b], [a, b])).toEqual({ selected: 2, extra: 0, max: 2 });
  });

  it('productsAtCap flags a product that holds the 2000-entry maximum (a new entry is refused with 429)', () => {
    const rows = Array.from({ length: 2000 }, (_, i) => ({ productId: i < 1999 ? 'full' : 'other' }));
    expect(productsAtCap(rows)).toEqual([]);
    expect(productsAtCap([...rows, { productId: 'full' }])).toEqual([{ productId: 'full', count: 2000 }]);
    expect(productsAtCap([{ productId: 'a' }, { productId: 'a' }], 2)).toEqual([{ productId: 'a', count: 2 }]);
  });

  it('the confirm says "up to N, not exactly N" and names the extra entries it will clear', async () => {
    const picked = e('a');
    const all = [picked, e('older')];
    const i18n = { lang: 'en' as const, dir: 'ltr' as const, t: (k: MessageKey, p?: Params) => translate('en', k, p), tp: (b: PluralKey, c: number, p?: Params) => translatePlural('en', b, c, p), n: (v: number) => String(v), date: () => '', rel: () => '' };
    renderScreen(<span />, { lang: 'en' });
    const pending = confirmRemoveEntries(i18n, [picked], (x) => x.title, all);
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/so the removal can reach up to 2 entries; it is never guaranteed to be exactly the 1 selected/)).toBeInTheDocument();
    expect(within(dialog).getByText('1 more entries of the same rule and source will go with them.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(await pending).toBe(false);
  });

  it('without the loaded entries the confirm still never promises an exact count', async () => {
    const i18n = { lang: 'en' as const, dir: 'ltr' as const, t: (k: MessageKey, p?: Params) => translate('en', k, p), tp: (b: PluralKey, c: number, p?: Params) => translatePlural('en', b, c, p), n: (v: number) => String(v), date: () => '', rel: () => '' };
    renderScreen(<span />, { lang: 'en' });
    const pending = confirmRemoveEntries(i18n, [e('a')], (x) => x.title);
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/so more than the 1 selected may be removed/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(await pending).toBe(false);
  });

  it('the bulk bar states the bound (or a generic sentence) instead of promising an exact count', () => {
    renderScreen(<MemoryBulkBar count={2} removeMax={5} onRemove={() => undefined} onClear={() => undefined} />, { lang: 'en' });
    expect(screen.getByTestId('bulk-sweep-hint')).toHaveTextContent('up to 5');
  });

  it('without a bound the bulk bar shows the generic sentence', () => {
    renderScreen(<MemoryBulkBar count={2} onRemove={() => undefined} onClear={() => undefined} />, { lang: 'en' });
    expect(screen.getByTestId('bulk-sweep-hint')).toHaveTextContent('Removal may also clear other entries of the same rule and source.');
  });
});
