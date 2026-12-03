import { describe, expect, it } from 'vitest';
import { COLUMN_IDS, moveColumn, parseColumnOrder, parseHiddenColumns, serializeColumns, shiftColumn } from './columnPrefs';

describe('column prefs', () => {
  it('hidden: keeps known optional ids, drops unknown ids and the locked title column', () => {
    expect([...parseHiddenColumns('owner,title,bogus,priority,')].sort()).toEqual(['owner', 'priority']);
    expect(parseHiddenColumns('').size).toBe(0);
  });

  it('order: empty or garbage gives the default order', () => {
    expect(parseColumnOrder('')).toEqual([...COLUMN_IDS]);
    expect(parseColumnOrder('x,,y')).toEqual([...COLUMN_IDS]);
  });

  it('order: saved order wins, duplicates collapse, missing columns are appended in default order', () => {
    expect(parseColumnOrder('priority,owner,priority')).toEqual(['priority', 'owner', 'severity', 'id', 'title']);
  });

  it('order saved before the ID column existed: the new ID column lands right before the title', () => {
    expect(parseColumnOrder('priority,title,severity,owner')).toEqual(['priority', 'id', 'title', 'severity', 'owner']);
    expect(parseColumnOrder('severity,title,owner,priority')).toEqual([...COLUMN_IDS]);
    expect(parseColumnOrder('priority,id,title')).toEqual(['priority', 'id', 'title', 'severity', 'owner']);
  });

  it('moveColumn: the dragged column takes the target position in both directions', () => {
    const o = [...COLUMN_IDS];
    expect(moveColumn(o, 'priority', 'severity')).toEqual(['priority', 'severity', 'id', 'title', 'owner']);
    expect(moveColumn(o, 'severity', 'owner')).toEqual(['id', 'title', 'owner', 'severity', 'priority']);
    expect(moveColumn(o, 'owner', 'owner')).toEqual(o);
    expect(o).toEqual([...COLUMN_IDS]);
  });

  it('shiftColumn: moves one step and stops at the ends', () => {
    const o = [...COLUMN_IDS];
    expect(shiftColumn(o, 'title', -1)).toEqual(['severity', 'title', 'id', 'owner', 'priority']);
    expect(shiftColumn(o, 'severity', -1)).toEqual(o);
    expect(shiftColumn(o, 'priority', 1)).toEqual(o);
  });

  it('serialize round trips through parse', () => {
    const order = moveColumn([...COLUMN_IDS], 'priority', 'title');
    expect(parseColumnOrder(serializeColumns(order))).toEqual(order);
  });
});
