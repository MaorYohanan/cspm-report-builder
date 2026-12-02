import { describe, expect, it, vi } from 'vitest';
import { adaptAuditPage } from '../api/adapters';
import type { AuditPage } from '../api/domain';
import type { AuditLogResponse } from '../api/types';
import { NO_FILTERS } from '../screens/admin/_parts/audit';
import { fixtureBody } from '../test/fixtures';
import { gatherAuditPages, toAuditQuery } from './auditLog';

describe('toAuditQuery: the screen filters -> the API query', () => {
  it('no filter sends only the paging', () => {
    expect(toAuditQuery(NO_FILTERS, 1, 25)).toEqual({ page: 1, page_size: 25 });
  });

  it('trims, renames (entityType -> entity_type, ip -> source_ip, from/to -> date_from/date_to) and drops blanks', () => {
    const q = toAuditQuery({ actor: ' a@b.c ', action: 'version.publish', entityType: '', entityId: ' 1.2', productId: 'product-b ', ip: '10.0.0.1', from: '2026-11-01', to: '2026-11-30' }, 3, 100);
    expect(q).toEqual({ actor: 'a@b.c', action: 'version.publish', entity_id: '1.2', product_id: 'product-b', source_ip: '10.0.0.1', date_from: '2026-11-01', date_to: '2026-11-30', page: 3, page_size: 100 });
    expect(Object.keys(q)).not.toContain('entity_type');
  });

  it('whitespace-only values are not filters', () => {
    expect(toAuditQuery({ ...NO_FILTERS, actor: '   ', ip: '\t' }, 1, 25)).toEqual({ page: 1, page_size: 25 });
  });
});

/** A fake server page source over `total` events with ids total..1 (newest first). */
function source(total: number, onCall?: (page: number, size: number) => void) {
  const base = adaptAuditPage(fixtureBody<AuditLogResponse>('audit-log')).items[0]!;
  return async (page: number, size: number): Promise<AuditPage> => {
    onCall?.(page, size);
    const items = Array.from({ length: Math.max(0, Math.min(size, total - (page - 1) * size)) }, (_, i) => ({ ...base, id: String(total - (page - 1) * size - i) }));
    return { items, page, pageSize: size, total, pageCount: Math.max(1, Math.ceil(total / size)) };
  };
}

describe('gatherAuditPages: the export loop', () => {
  it('pages with page_size 100 until the last page, one request after the other', async () => {
    const calls: Array<[number, number]> = [];
    const res = await gatherAuditPages(source(230, (p, s) => calls.push([p, s])));
    expect(calls).toEqual([
      [1, 100],
      [2, 100],
      [3, 100],
    ]);
    expect(res).toMatchObject({ requests: 3, truncated: false, total: 230 });
    expect(res.rows).toHaveLength(230);
    expect(res.rows[0]!.id).toBe('230');
    expect(res.rows.at(-1)!.id).toBe('1');
  });

  it('an exact multiple of 100 does not ask for a trailing empty page', async () => {
    const fetchPage = vi.fn(source(200));
    const res = await gatherAuditPages(fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(res.rows).toHaveLength(200);
  });

  it('an empty set is one request and no rows', async () => {
    const res = await gatherAuditPages(source(0));
    expect(res).toMatchObject({ requests: 1, rows: [], truncated: false, total: 0 });
  });

  it('reports progress after every page (rows so far of the rows that will be exported)', async () => {
    const progress: Array<[number, number]> = [];
    await gatherAuditPages(source(230), { onProgress: (d, t) => progress.push([d, t]) });
    expect(progress).toEqual([
      [100, 230],
      [200, 230],
      [230, 230],
    ]);
  });

  it('stops at the cap: the NEWEST rows, `truncated` true, and no request beyond the cap', async () => {
    const fetchPage = vi.fn(source(950));
    const res = await gatherAuditPages(fetchPage, { maxRows: 300 });
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(res.rows).toHaveLength(300);
    expect(res.rows[0]!.id).toBe('950');
    expect(res).toMatchObject({ truncated: true, total: 950 });
  });

  it('drops a row that slid onto the next page while the log grew (de-duplicated by id)', async () => {
    const base = source(300);
    let n = 0;
    const res = await gatherAuditPages(async (p, s) => {
      const page = await base(p, s);
      n += 1;
      // after the first request a new event arrives: page 2 starts with the last row of page 1 again
      return n === 2 ? { ...page, items: [{ ...page.items[0]!, id: '201' }, ...page.items.slice(0, -1).map((e, i) => ({ ...e, id: String(200 - i - 1 + 0) }))] } : page;
    });
    const ids = res.rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('an aborted export rejects before the next request', async () => {
    const abort = new AbortController();
    const fetchPage = vi.fn(source(450));
    const run = gatherAuditPages(fetchPage, {
      signal: abort.signal,
      onProgress: () => abort.abort(),
    });
    await expect(run).rejects.toThrow();
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('a failing request rejects with that error and keeps nothing', async () => {
    const boom = new Error('boom');
    let calls = 0;
    await expect(
      gatherAuditPages(async (p, s) => {
        calls += 1;
        if (calls === 2) throw boom;
        return source(450)(p, s);
      }),
    ).rejects.toBe(boom);
  });
});
