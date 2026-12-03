import { act, configure, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { buildCatalogue } from '../../lib/report/templates/catalogue';
import { routes } from '../../router';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';

/* Admin > Templates: the templates built into the app are listed read only (text + smart), with a preview and a static copy. */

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

const T = (key: MessageKey, params?: Params) => translate('en', key, params);
let api: FetchMock;

beforeEach(() => {
  localStorage.clear();
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
});

function setup() {
  api = installFetchMock(liveRoutes({ extra: [meAs('admin'), { url: '/api/admin/templates', body: fixtureBody('templates.admin') }] }));
  const router = createMemoryRouter(routes, { initialEntries: ['/admin/templates'] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { user };
}

const builtin = async () => {
  const box = await screen.findByTestId('builtin-templates');
  box.setAttribute('open', ''); // <details>: open it like a click on the summary would
  return box;
};

describe('built-in templates (admin)', () => {
  it('lists every text and smart template of the app, none of them an organization (database) template', async () => {
    setup();
    const box = await builtin();
    const expected = buildCatalogue().filter((e) => e.kind !== 'org');
    expect(expected.filter((e) => e.kind === 'smart').length).toBeGreaterThan(10);
    const table = within(box).getByRole('table', { name: T('scr.admin-templates.builtin.caption') });
    expect(within(table).getAllByRole('row')).toHaveLength(expected.length + 1);
    expect(within(box).getByText(`(${expected.length})`)).toBeInTheDocument();
    expect(within(table).getAllByText(T('scr.admin-templates.builtin.smart')).length).toBe(expected.filter((e) => e.kind === 'smart').length);
    expect(api.callsTo('POST', '/api/admin/templates')).toHaveLength(0); // read only: nothing is written by listing
  });

  it('previews a smart template as its skeleton (placeholders named), and a text template with its wording', async () => {
    const { user } = setup();
    const box = await builtin();
    const smart = buildCatalogue().find((e) => e.kind === 'smart' && e.variant === 'gcp-sa')!;
    await user.click(within(box).getByRole('button', { name: T('scr.admin-templates.builtin.previewNamed', { name: smart.title }) }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(T('scr.admin-templates.builtin.previewSmart'))).toBeInTheDocument();
    expect(within(dialog).getAllByText(/<SERVICE_ACCOUNT_EMAIL>/).length).toBeGreaterThan(0);
    await user.click(within(dialog).getAllByRole('button', { name: T('common.close') }).at(-1)!);
    const text = buildCatalogue().find((e) => e.kind === 'generic')!;
    await user.click(within(box).getByRole('button', { name: T('scr.admin-templates.builtin.previewNamed', { name: text.title }) }));
    const second = await screen.findByRole('dialog');
    expect(within(second).getByText(T('scr.admin-templates.builtin.previewText'))).toBeInTheDocument();
    expect(within(second).getByTestId('builtin-preview').textContent).toContain(text.kind === 'generic' ? text.description.slice(0, 20) : '');
  });

  it('"Copy as organization template" opens the NEW template form pre-filled (nothing is saved until Save)', async () => {
    const { user } = setup();
    const box = await builtin();
    const smart = buildCatalogue().find((e) => e.kind === 'smart' && e.variant === 'gcp-sa')!;
    await user.click(within(box).getByRole('button', { name: T('scr.admin-templates.builtin.copyNamed', { name: smart.title }) }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.admin-templates.drawer.newTitle') });
    expect((within(drawer).getByRole('textbox', { name: new RegExp(T('scr.admin-templates.field.name')) }) as HTMLInputElement).value).toContain('<SERVICE_ACCOUNT_EMAIL>');
    expect(api.callsTo('POST', '/api/admin/templates')).toHaveLength(0);
  });
});
