import { act, configure, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';

beforeAll(() => {
  configure({ asyncUtilTimeout: 8000 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  localStorage.clear();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'he' }));
});
afterEach(() => resetDialogs());

function setup(path: string, lang: Lang, stored: Record<string, string> = {}) {
  localStorage.clear();
  resetReportStore();
  for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
  act(() => usePrefs.setState({ lang }));
  initPrefs();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  return { user, ...render(<RouterProvider router={router} />) };
}
const T = (lang: Lang, key: MessageKey) => translate(lang, key);

describe('Details layout: the form beside the report card', () => {
  for (const lang of ['he', 'en'] as const) {
    it(`the form column and the report card (complementary landmark, cover preview in its step section) share the body (${lang})`, async () => {
      setup('/mock/report/details', lang);
      const form = await screen.findByTestId('details-form');
      const rail = screen.getByRole('complementary', { name: T(lang, 'scr.nav.rail.title') });
      expect(screen.getByTestId('report-body')).toContainElement(form);
      expect(screen.getByTestId('report-body')).toContainElement(rail);
      // DOM order form -> rail; the rail carries the live cover as its step-specific section
      expect(form.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(rail).toContainElement(screen.getByTestId('cover-preview'));
      expect(rail).toHaveAttribute('data-state', 'open');
    });
  }

  it('collapsing the card keeps a slim strip (score and readiness count, no cover) and the choice is remembered per step', async () => {
    const { user } = setup('/mock/report/details', 'en');
    await screen.findByTestId('details-form');
    await user.click(screen.getByRole('button', { name: T('en', 'kit.layout.rail.collapse') }));
    const strip = await screen.findByTestId('rail-strip');
    expect(screen.getByRole('complementary', { name: T('en', 'scr.nav.rail.title') })).toHaveAttribute('data-state', 'closed');
    expect(strip).toHaveTextContent('55');
    expect(screen.queryByTestId('cover-preview')).toBeNull();
    expect(localStorage.getItem('cspm2_rail_details')).toBe('closed');
    await user.click(screen.getByRole('button', { name: T('en', 'kit.layout.rail.expand') }));
    expect(await screen.findByTestId('cover-preview')).toBeInTheDocument();
  });

  it('read-only mode keeps the same layout', async () => {
    setup('/mock/report/details?state=readonly', 'en');
    expect(await screen.findByTestId('details-form')).toBeInTheDocument();
    expect(screen.getByTestId('cover-preview')).toBeInTheDocument();
  });
});
