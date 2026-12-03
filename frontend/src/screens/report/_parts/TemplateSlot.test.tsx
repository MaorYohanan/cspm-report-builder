import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DataModeProvider } from '../../../api/dataMode';
import { createQueryClient } from '../../../api/queryClient';
import { messages, type MessageKey } from '../../../i18n';
import { initPrefs, usePrefs, type Lang } from '../../../lib/prefs';
import { FINDINGS } from '../../../mocks';
import { installFetchMock, type FetchMock } from '../../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../../test/fixtures';
import { emptyValues, newRow, valuesFromFinding, type FormValues } from './formModel';
import { toWork, type WorkFinding } from './model';
import { TemplateSlot } from './TemplateSlot';
import { formTechnicalLines } from './templateApply';

const T = (key: MessageKey, params: Record<string, string | number> = {}, lang: Lang = 'he') => messages[lang][key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => undefined;
});
beforeEach(() => {
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'he' }));
  initPrefs();
});

const ALL: WorkFinding[] = FINDINGS.slice(0, 5).map(toWork);

/** The form around the slot: the real `onApply` contract (`set` = merge a patch) and a read-out of what a template touched. */
function Harness({ initial, mode = 'add', base = null }: { initial: FormValues; mode?: 'add' | 'edit'; base?: WorkFinding | null }) {
  const [v, setV] = useState(initial);
  return (
    <>
      <TemplateSlot onApply={(patch) => setV((cur) => ({ ...cur, ...patch }))} category={v.category} values={v} mode={mode} all={ALL} base={base} />
      <pre data-testid="id">{v.id}</pre>
      <pre data-testid="category">{v.category}</pre>
      <pre data-testid="severity">{v.severity}</pre>
      <pre data-testid="priority">{v.priority}</pre>
      <pre data-testid="title">{v.title}</pre>
      <pre data-testid="description">{v.description}</pre>
      <pre data-testid="recs">{v.recommendations}</pre>
      <pre data-testid="technical">{formTechnicalLines(v).join('\n')}</pre>
      <pre data-testid="ref">{`${v.refName}|${v.refUrl}`}</pre>
    </>
  );
}

const renderSlot = (ui: React.ReactElement, url = '/') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      {ui}
    </MemoryRouter>,
  );

const pickOption = async (user: ReturnType<typeof userEvent.setup>, name: RegExp | string) => {
  await user.click(screen.getByRole('combobox', { name: T('scr.report-finding-edit.template.label') }));
  await user.click(await screen.findByRole('option', { name }));
};
const read = (id: string) => screen.getByTestId(id).textContent ?? '';

const withTech = (lines: Array<[string, string]>, patch: Partial<FormValues> = {}): FormValues => ({ ...emptyValues(ALL, 'EAPM'), technical: lines.map(([l, v]) => newRow(l, v)), ...patch });

describe('template picker: catalogue', () => {
  it('offers the generic, smart and organisation templates with the legacy labels (star-prefixed organisation ones) and filters by typing', async () => {
    const user = userEvent.setup();
    renderSlot(<Harness initial={emptyValues(ALL, 'CSPM')} />);
    await user.click(screen.getByRole('combobox', { name: T('scr.report-finding-edit.template.label') }));
    const options = await screen.findAllByRole('option');
    const names = options.map((o) => o.textContent ?? '');
    expect(names.some((n) => n.includes('[CSPM] S3 Bucket'))).toBe(true); // generic
    expect(names.some((n) => n.includes('[SECR] Private Key'))).toBe(true); // smart
    expect(names.some((n) => n.includes('[EAPM] GCP excessive access for service account'))).toBe(true); // smart
    expect(names.some((n) => n.startsWith('★ [CSPM] '))).toBe(true); // organisation (mock: the active fixtures)
    // The templates of the form's category (CSPM) come first.
    expect(names[0]).toMatch(/^.?\s?\[CSPM\]/);
    await user.type(screen.getByRole('combobox', { name: T('scr.report-finding-edit.template.label') }), 'Git Cred');
    const filtered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toContain('[SECR] Git Credentials');
  });
});

describe('template picker: applying', () => {
  it('a generic template fills the text, sets category / id / severity, shows the banner and Undo puts everything back', async () => {
    const user = userEvent.setup();
    renderSlot(<Harness initial={emptyValues(ALL, 'KSPM')} />);
    const before = { id: read('id'), severity: read('severity') };
    await pickOption(user, /\[CSPM\] S3 Bucket/);
    expect(read('title')).toBe('S3 Bucket ציבורי עם נתונים רגישים');
    expect(read('category')).toBe('CSPM');
    expect(read('id')).toMatch(/^CSPM-\d{3}$/);
    expect(read('severity')).toBe('critical');
    expect(read('recs').split('\n')).toHaveLength(4);
    expect(screen.getByRole('status')).toHaveTextContent(T('scr.report-finding-edit.template.applied', { name: '[CSPM] S3 Bucket ציבורי עם נתונים רגישים' }));
    await user.click(screen.getByRole('button', { name: T('scr.report-finding-edit.template.undo') }));
    expect(read('title')).toBe('');
    expect(read('category')).toBe('KSPM');
    expect(read('id')).toBe(before.id);
    expect(read('severity')).toBe(before.severity);
    expect(read('recs')).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('the priority follows the template severity only while it is empty or the old default (BL-39)', async () => {
    const user = userEvent.setup();
    const manual = { ...emptyValues(ALL, 'CSPM'), priority: 'custom-text', priorityManual: true };
    renderSlot(<Harness initial={manual} />);
    await pickOption(user, /\[CSPM\] S3 Bucket/);
    expect(read('severity')).toBe('critical');
    expect(read('priority')).toBe('custom-text');
  });

  it('a smart template reads the OPEN form: it rebuilds the text from the technical lines and keeps the Wiz title', async () => {
    const user = userEvent.setup();
    const v = withTech(
      [
        ['Cloud', 'AWS'],
        ['Principal', 'role-reports'],
        ['Remediation Type', 'DETACH_POLICY'],
      ],
      { title: 'AWS excessive access for role role-reports', description: 'policy `P1` has 2 unused permissions' },
    );
    renderSlot(<Harness initial={v} />);
    await pickOption(user, /\[EAPM\] AWS excessive access for role/);
    expect(read('description')).toContain('`role-reports`');
    expect(read('category')).toBe('EAPM');
    expect(screen.getByRole('status')).toHaveTextContent(T('scr.report-live-f.template.filled'));
    expect(screen.queryByTestId('template-missing')).toBeNull();
  });

  it('the severity of an EXISTING finding is kept by a smart template; a NEW finding gets the template severity', async () => {
    const user = userEvent.setup();
    const existing = toWork({ ...FINDINGS[0]!, id: 'SECR-001', category: 'SECR', severity: 'low', title: 'Git Credentials (https://u:---REDACTED---@github.com/o/r.git) in Scripts and Code' });
    const editValues = { ...valuesFromFinding(existing), technical: ['Cloud: AWS', 'Resource: x', 'Type: image', 'Secret Type: GIT_CREDENTIAL', 'Path: /a.sh'].map((l) => newRow(l.split(': ')[0], l.split(': ')[1])) };
    const { unmount } = renderSlot(<Harness initial={editValues} mode="edit" base={existing} />);
    await pickOption(user, /\[SECR\] Git Credentials/);
    expect(read('severity')).toBe('low');
    expect(read('id')).toBe('SECR-001');
    expect(read('description')).toContain('github.com/o/r.git');
    unmount();

    const fresh = { ...emptyValues(ALL, 'SECR'), severity: 'medium' as const, technical: editValues.technical, title: existing.title };
    renderSlot(<Harness initial={fresh} />);
    await pickOption(user, /\[SECR\] Git Credentials/);
    expect(read('severity')).toBe('high');
  });

  it('warns about the placeholders it could not fill (the legacy "no data found for" toast) and still applies', async () => {
    const user = userEvent.setup();
    renderSlot(<Harness initial={emptyValues(ALL, 'EAPM')} />);
    await pickOption(user, /\[EAPM\] GCP excessive access for service account/);
    const warning = await screen.findByTestId('template-missing');
    expect(warning).toHaveTextContent('<SERVICE_ACCOUNT_EMAIL>');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(read('description')).toContain('<SERVICE_ACCOUNT_EMAIL>');
  });

  it('puts reference URLs in the technical details only, keeping the pinned Wiz link last', async () => {
    const user = userEvent.setup();
    const v = withTech(
      [
        ['Cloud', 'GCP'],
        ['Entity', 'img-a, img-b'],
        ['Type', 'container image'],
      ],
      {
        category: 'CSPM',
        title: 'Internet-facing container using image affected by Broccoli2Shell and validated in runtime',
        description: 'see https://app.wiz.io/boards/threat-center/wiz-adv-2026-191.',
        refName: 'Wiz portal',
        refUrl: 'https://app.wiz.example/findings/x',
      },
    );
    renderSlot(<Harness initial={v} />);
    await pickOption(user, /\[CSPM\] Internet-facing container using image affected by/);
    expect(read('description')).not.toMatch(/https?:\/\//);
    expect(read('recs')).not.toMatch(/https?:\/\//);
    const lines = read('technical').split('\n');
    expect(lines.filter((l) => l.startsWith('Reference:')).length).toBeGreaterThanOrEqual(3);
    expect(lines.at(-1)).toBe('Reference: [Wiz portal](https://app.wiz.example/findings/x)');
    expect(read('technical')).toContain('Reference: https://app.wiz.io/boards/threat-center/wiz-adv-2026-191');
    expect(read('ref')).toBe('Wiz portal|https://app.wiz.example/findings/x');
    // the existing lines survive
    expect(lines).toContain('Entity: img-a, img-b');
    // Undo restores the technical rows too
    await userEvent.setup().click(screen.getByRole('button', { name: T('scr.report-finding-edit.template.undo') }));
    expect(read('technical').split('\n')).toEqual(['Cloud: GCP', 'Entity: img-a, img-b', 'Type: container image', 'Reference: [Wiz portal](https://app.wiz.example/findings/x)']);
  });

  it('does not list a URL twice when the template finds one the form already holds', async () => {
    const user = userEvent.setup();
    const url = 'https://kubernetes.io/docs/concepts/security/pod-security-standards';
    const v = withTech([['Namespace', 'payments']], { category: 'CSPM', title: 'Kubernetes namespace should have pod security level assigned', description: `rule detail ${url}` });
    const withRef = { ...v, technical: [...v.technical, newRow('Reference', url)] };
    renderSlot(<Harness initial={withRef} />);
    await pickOption(user, /Kubernetes namespace should have pod security level/);
    expect(read('technical').split(url).length - 1).toBe(1);
  });
});

describe('template picker: roles and live data', () => {
  it('is read-only for a viewer: no apply, an explanation instead of the hint', () => {
    renderSlot(<Harness initial={emptyValues(ALL, 'CSPM')} />, '/?role=viewer');
    expect(screen.getByRole('combobox', { name: T('scr.report-finding-edit.template.label') })).toBeDisabled();
    expect(screen.getByTestId('template-slot')).toHaveTextContent(T('scr.report-live-f.template.readOnly'));
  });

  describe('live', () => {
    let api: FetchMock;
    afterEach(() => api.restore());
    // A fresh query client per render: the module-level fallback client would cache the answer of an earlier test.
    const live = (ui: React.ReactElement) => {
      const client = createQueryClient();
      client.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
      return render(
        <QueryClientProvider client={client}>
          <DataModeProvider mode="live">
            <MemoryRouter>{ui}</MemoryRouter>
          </DataModeProvider>
        </QueryClientProvider>,
      );
    };
    /** An option by the START of its accessible name (the organisation options also carry the finding title as a description). */
    const optionStarting = (prefix: string) => screen.findByRole('option', { name: (n) => n.startsWith(prefix) });

    it('lists the ACTIVE organisation templates for an editor AND a viewer (star-prefixed)', async () => {
      for (const role of ['editor', 'viewer'] as const) {
        api = installFetchMock(liveRoutes({ extra: [meAs(role)] }));
        const user = userEvent.setup();
        const { unmount } = live(<Harness initial={emptyValues(ALL, 'CSPM')} />);
        const combo = screen.getByRole('combobox', { name: T('scr.report-finding-edit.template.label') });
        await waitFor(() => expect(api.callsTo('GET', '/api/templates/active')).toHaveLength(1));
        await waitFor(() => expect(combo).toHaveProperty('disabled', role === 'viewer'));
        if (role === 'editor') {
          await user.click(combo);
          const fixtureNames = (fixtureBody<Array<{ name: string; category: string }>>('templates.active')).map((t) => `★ [${t.category}] ${t.name}`);
          for (const name of fixtureNames) expect(await optionStarting(name)).toBeInTheDocument();
        } else {
          expect(screen.getByTestId('template-slot')).toHaveTextContent(T('scr.report-live-f.template.readOnly'));
        }
        unmount();
        api.restore();
      }
    });

    it('an organisation template applies like the legacy one (its recommendations, one per line)', async () => {
      api = installFetchMock(liveRoutes());
      const user = userEvent.setup();
      live(<Harness initial={emptyValues(ALL, 'EAPM')} />);
      await waitFor(() => expect(api.callsTo('GET', '/api/templates/active')).toHaveLength(1));
      const first = fixtureBody<Array<{ name: string; category: string; title: string; recommendations: string }>>('templates.active')[0]!;
      await user.click(screen.getByRole('combobox', { name: T('scr.report-finding-edit.template.label') }));
      await user.click(await optionStarting(`★ [${first.category}] ${first.name}`));
      expect(read('title')).toBe(first.title);
      expect(read('recs')).toBe(first.recommendations);
      expect(read('category')).toBe(first.category);
    });

    it('a failed read of the organisation templates keeps the built-in catalogue and says so', async () => {
      api = installFetchMock(liveRoutes({ extra: [{ url: '/api/templates/active', status: 500, body: { error: 'boom' } }] }));
      const user = userEvent.setup();
      live(<Harness initial={emptyValues(ALL, 'CSPM')} />);
      expect(await screen.findByTestId('template-org-error')).toHaveTextContent(T('scr.report-live-f.template.orgFailed'));
      await user.click(screen.getByRole('combobox', { name: T('scr.report-finding-edit.template.label') }));
      const names = screen.getAllByRole('option').map((o) => within(o).queryByText(/./)?.textContent ?? o.textContent ?? '');
      expect(names.some((n) => n.includes('S3 Bucket'))).toBe(true);
      expect(names.some((n) => n.startsWith('★'))).toBe(false);
    });
  });
});
