import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { messages, type MessageKey } from '../../i18n';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';

const T = (key: MessageKey, params: Record<string, string | number> = {}, lang: Lang = 'he') => messages[lang][key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

const protoHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
const protoWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
beforeAll(() => {
  configure({ asyncUtilTimeout: 10000 });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 900 });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 900 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.scrollTo = () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterAll(() => {
  if (protoHeight) Object.defineProperty(Element.prototype, 'clientHeight', protoHeight);
  if (protoWidth) Object.defineProperty(Element.prototype, 'clientWidth', protoWidth);
});
beforeEach(() => resetDialogs());

function setup(path: string, lang: Lang = 'en', storage: Record<string, string> = {}) {
  localStorage.clear();
  resetReportStore();
  for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang }));
  initPrefs();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

const E = (key: MessageKey, params: Record<string, string | number> = {}) => T(key, params, 'en');
const ORDER_KEY = 'cspm2_findings_col_order';
const HIDDEN_KEY = 'cspm2_findings_hidden_cols';

const headerOrder = () => Array.from(document.querySelectorAll('[role="grid"] [role="columnheader"][data-col]')).map((el) => el.getAttribute('data-col'));
const header = (id: string) => document.querySelector(`[role="grid"] [role="columnheader"][data-col="${id}"]`) as HTMLElement;
const dt = () => ({ setData: () => undefined, effectAllowed: '', dropEffect: '' });

async function openSettings(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: E('scr.report-findings.columns.settings') }));
  return screen.findByRole('dialog', { name: E('scr.report-findings.columns.title') });
}

describe('Findings table: column settings and header drag', () => {
  it('shows the default order and the settings icon in the header', async () => {
    setup('/mock/report/findings');
    await screen.findByRole('button', { name: E('scr.report-findings.columns.settings') });
    expect(headerOrder()).toEqual(['severity', 'id', 'title', 'owner', 'priority']);
  });

  it('the check list hides and shows a column, remembers it, and keeps the title locked', async () => {
    const { user } = setup('/mock/report/findings');
    const dlg = await openSettings(user);
    expect(within(dlg).getByRole('checkbox', { name: new RegExp(E('findings.col.title')) })).toBeDisabled();
    await user.click(within(dlg).getByRole('checkbox', { name: new RegExp(E('scr.report-findings.col.priority')) }));
    await waitFor(() => expect(headerOrder()).toEqual(['severity', 'id', 'title', 'owner']));
    expect(localStorage.getItem(HIDDEN_KEY)).toContain('priority');
    await user.click(within(dlg).getByRole('checkbox', { name: new RegExp(E('scr.report-findings.col.priority')) }));
    await waitFor(() => expect(headerOrder()).toEqual(['severity', 'id', 'title', 'owner', 'priority']));
  });

  it('the arrows reorder the columns and Reset restores the defaults', async () => {
    const { user } = setup('/mock/report/findings');
    const dlg = await openSettings(user);
    await user.click(within(dlg).getByRole('button', { name: E('scr.report-findings.columns.moveUp', { name: E('scr.report-findings.col.priority') }) }));
    await waitFor(() => expect(headerOrder()).toEqual(['severity', 'id', 'title', 'priority', 'owner']));
    expect(localStorage.getItem(ORDER_KEY)).toBe('severity,id,title,priority,owner');
    await user.click(within(dlg).getByRole('button', { name: E('scr.report-findings.columns.reset') }));
    await waitFor(() => expect(headerOrder()).toEqual(['severity', 'id', 'title', 'owner', 'priority']));
  });

  it('dragging a header onto another moves it there and saves the order', async () => {
    setup('/mock/report/findings');
    await screen.findByRole('button', { name: E('scr.report-findings.columns.settings') });
    expect(header('priority')).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(header('priority'), { dataTransfer: dt() });
    fireEvent.dragOver(header('severity'), { dataTransfer: dt() });
    fireEvent.drop(header('severity'), { dataTransfer: dt() });
    await waitFor(() => expect(headerOrder()).toEqual(['priority', 'severity', 'id', 'title', 'owner']));
    expect(localStorage.getItem(ORDER_KEY)).toBe('priority,severity,id,title,owner');
  });

  it('a drop on the same header, or a drag that never started, changes nothing', async () => {
    setup('/mock/report/findings');
    await screen.findByRole('button', { name: E('scr.report-findings.columns.settings') });
    fireEvent.dragStart(header('owner'), { dataTransfer: dt() });
    fireEvent.drop(header('owner'), { dataTransfer: dt() });
    fireEvent.drop(header('title'), { dataTransfer: dt() });
    expect(headerOrder()).toEqual(['severity', 'id', 'title', 'owner', 'priority']);
    expect(localStorage.getItem(ORDER_KEY)).toBeNull();
  });

  it('restores a saved order and hidden set, and survives a garbage value', async () => {
    setup('/mock/report/findings', 'en', { [ORDER_KEY]: 'priority,owner,id,title,severity', [HIDDEN_KEY]: 'owner' });
    await screen.findByRole('button', { name: E('scr.report-findings.columns.settings') });
    expect(headerOrder()).toEqual(['priority', 'id', 'title', 'severity']);
  });

  it('a garbage saved value falls back to the defaults', async () => {
    setup('/mock/report/findings', 'en', { [ORDER_KEY]: '??,;;', [HIDDEN_KEY]: 'title,zzz' });
    await screen.findByRole('button', { name: E('scr.report-findings.columns.settings') });
    expect(headerOrder()).toEqual(['severity', 'id', 'title', 'owner', 'priority']);
  });

  it('the ID is its own column: an ID pill cell and a title cell that no longer carries the ID', async () => {
    setup('/mock/report/findings');
    await screen.findByRole('button', { name: E('scr.report-findings.columns.settings') });
    expect(header('id')).toHaveTextContent(E('findings.col.id'));
    const row = document.querySelector('[role="grid"] [role="row"][aria-rowindex="2"]') as HTMLElement;
    const cells = Array.from(row.querySelectorAll('[role="gridcell"]'));
    const idCell = cells.find((c) => /^[A-Z]{3,5}-\d{3}$/.test(c.textContent?.trim() ?? ''));
    expect(idCell).toBeTruthy();
    const titleCell = cells.find((c) => c !== idCell && c.textContent && !/^[A-Z]{3,5}-\d{3}$/.test(c.textContent.trim()) && c.textContent.length > 12);
    expect(titleCell?.textContent).not.toContain(idCell!.textContent!.trim());
  });

  it('the ID column can be hidden from the check list and the title still shows', async () => {
    const { user } = setup('/mock/report/findings');
    const dlg = await openSettings(user);
    await user.click(within(dlg).getByRole('checkbox', { name: new RegExp(E('findings.col.id')) }));
    await waitFor(() => expect(headerOrder()).toEqual(['severity', 'title', 'owner', 'priority']));
  });

  it('Hebrew: the settings icon is named in Hebrew', async () => {
    setup('/mock/report/findings', 'he');
    expect(await screen.findByRole('button', { name: T('scr.report-findings.columns.settings', {}, 'he') })).toBeInTheDocument();
  });
});
