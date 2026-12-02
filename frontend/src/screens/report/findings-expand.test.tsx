import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { messages, type MessageKey } from '../../i18n';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { EXPAND_KEY, EXPAND_LAST_KEY } from './_parts/expandMode';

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

const card = () => screen.getByTestId('findings-card');
const menuButton = () => screen.getByRole('button', { name: T('scr.report-findings.expand.menu', {}, 'en') });
const E = (key: MessageKey, params: Record<string, string | number> = {}) => T(key, params, 'en');

async function openMenuAndPick(user: ReturnType<typeof userEvent.setup>, label: MessageKey) {
  await user.click(menuButton());
  await user.click(await screen.findByRole('menuitem', { name: new RegExp(E(label)) }));
}

describe('Findings: expanded workspace', () => {
  it('starts normal: toolbar and step header visible, no expand bar, the menu offers both modes', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    expect(card()).toHaveAttribute('data-expand', 'off');
    expect(screen.queryByTestId('expand-bar')).toBeNull();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    await user.click(menuButton());
    expect(await screen.findByRole('menuitem', { name: new RegExp(E('scr.report-findings.expand.details')) })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: new RegExp(E('scr.report-findings.expand.workspace')) })).toBeInTheDocument();
  });

  it('whole workspace: filters and header are hidden, list AND detail stay, a single h1 remains', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await openMenuAndPick(user, 'scr.report-findings.expand.workspace');
    expect(card()).toHaveAttribute('data-expand', 'workspace');
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByTestId('active-filters')).toBeNull();
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(screen.getByTestId('detail-pane')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByTestId('expand-bar')).toHaveAttribute('data-mode', 'workspace');
  });

  it('details only: the list is hidden, the detail stays', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await openMenuAndPick(user, 'scr.report-findings.expand.details');
    expect(card()).toHaveAttribute('data-expand', 'details');
    expect(screen.queryByRole('grid')).toBeNull();
    expect(screen.getByTestId('detail-pane')).toBeInTheDocument();
  });

  it('the bar switches between the two modes without leaving the expanded view', async () => {
    const { user } = setup('/mock/report/findings', 'en', { [EXPAND_KEY]: 'details' });
    await screen.findByTestId('detail-pane');
    const bar = screen.getByTestId('expand-bar');
    await user.click(within(bar).getByRole('radio', { name: E('scr.report-findings.expand.modeWorkspace') }));
    expect(card()).toHaveAttribute('data-expand', 'workspace');
    expect(await screen.findByRole('grid')).toBeInTheDocument();
  });

  it('Esc restores the normal view; the filters are back', async () => {
    const { user } = setup('/mock/report/findings', 'en', { [EXPAND_KEY]: 'workspace' });
    await screen.findByRole('grid');
    expect(screen.queryByRole('searchbox')).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(card()).toHaveAttribute('data-expand', 'off'));
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(localStorage.getItem(EXPAND_KEY)).toBe('off');
  });

  it('the restore button in the bar and the icon in the detail both restore', async () => {
    const { user } = setup('/mock/report/findings', 'en', { [EXPAND_KEY]: 'workspace' });
    await screen.findByRole('grid');
    await user.click(screen.getByTestId('expand-restore'));
    await waitFor(() => expect(card()).toHaveAttribute('data-expand', 'off'));
    await openMenuAndPick(user, 'scr.report-findings.expand.details');
    await user.click(screen.getByTestId('expand-restore-icon'));
    await waitFor(() => expect(card()).toHaveAttribute('data-expand', 'off'));
  });

  it('F toggles, re-entering the last used mode', async () => {
    const { user } = setup('/mock/report/findings', 'en', { [EXPAND_LAST_KEY]: 'details' });
    await screen.findByRole('grid');
    await user.keyboard('f');
    await waitFor(() => expect(card()).toHaveAttribute('data-expand', 'details'));
    await user.keyboard('f');
    await waitFor(() => expect(card()).toHaveAttribute('data-expand', 'off'));
    await user.keyboard('f');
    await waitFor(() => expect(card()).toHaveAttribute('data-expand', 'details'));
  });

  it('the choice and the last mode are remembered per user and survive a reload', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await openMenuAndPick(user, 'scr.report-findings.expand.details');
    expect(localStorage.getItem(EXPAND_KEY)).toBe('details');
    expect(localStorage.getItem(EXPAND_LAST_KEY)).toBe('details');
  });

  it('a stored garbage value falls back to the normal view', async () => {
    setup('/mock/report/findings', 'en', { [EXPAND_KEY]: 'sideways' });
    await screen.findByRole('grid');
    expect(card()).toHaveAttribute('data-expand', 'off');
  });

  it('active filters stay in effect while hidden and are announced on the bar; clicking it brings the filters back', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.type(screen.getByRole('searchbox'), 'bucket');
    const shown = screen.getAllByRole('row').length;
    await openMenuAndPick(user, 'scr.report-findings.expand.workspace');
    const hint = await screen.findByTestId('expand-filters');
    expect(hint).toHaveTextContent(E('scr.report-findings.expand.filters_one'));
    // the filtered list survives the expand
    expect(screen.getAllByRole('row').length).toBe(shown);
    await user.click(hint);
    await waitFor(() => expect(card()).toHaveAttribute('data-expand', 'off'));
    expect(screen.getByRole('searchbox')).toHaveValue('bucket');
  });

  it('J / K and E keep working while expanded', async () => {
    const { user } = setup('/mock/report/findings', 'en', { [EXPAND_KEY]: 'workspace' });
    await screen.findByRole('grid');
    const before = screen.getByTestId('detail-pane').textContent;
    await user.keyboard('j');
    await waitFor(() => expect(screen.getByTestId('detail-pane').textContent).not.toBe(before));
    await user.keyboard('e');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    // Esc closes the drawer first and must NOT also restore the view
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card()).toHaveAttribute('data-expand', 'workspace');
  });

  it('the stored expanded state does not apply to the empty / loading states', async () => {
    setup('/mock/report/findings?state=empty', 'en', { [EXPAND_KEY]: 'workspace' });
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('expand-bar')).toBeNull();
  });

  it('works in Hebrew too (labels come from the catalogue)', async () => {
    const { user } = setup('/mock/report/findings', 'he');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.expand.menu', {}, 'he') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.expand.workspace', {}, 'he')) }));
    expect(card()).toHaveAttribute('data-expand', 'workspace');
    expect(screen.getByRole('toolbar', { name: T('scr.report-findings.expand.bar', {}, 'he') })).toBeInTheDocument();
  });
});
