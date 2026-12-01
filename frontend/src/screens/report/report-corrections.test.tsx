import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { messages, type MessageKey } from '../../i18n';
import { useAiSettings } from '../../lib/aiSettings';
import { defaultPriorityForSeverity, PRIORITY_VALUES, priorityCode } from '../../lib/priority';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { FINDINGS, REPORT } from '../../mocks';
import { AI_RECS_MARK, WAS_TEMP_ACTIONED_IDS } from '../../mocks/ext-report-core';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { routes } from '../../router';
import { resetReportStore, useReportStore } from '../_lib';
import { REPORT_CLOUDS, validateDetails, initialDetails } from './_parts/detailsModel';
import { blockedKinds, buildFinding, emptyValues, formHints, isPriorityManual, validateForm, valuesFromFinding, withCategory, withSeverity } from './_parts/formModel';
import { linkName, linkSegments } from './_parts/linkText';
import { memoryNoteText, memorySubscriptions, removeNote, transitionNote, withMemory, writeNote } from './_parts/memoryEffects';
import { duplicatesBlockedReason, readMockFlags } from './_parts/mockFlags';
import { enrichable, findingCopyText, idForCategory, nextId, pickGolden5, recategorize, seedWorkFindings, sortRows, toWork } from './_parts/model';
import { linesToTopics, topicsToLines } from './_parts/reviewModel';
import { parseTechnicalLine, parseTechnicalLines, serializeTechnical, technicalLineText } from './_parts/technicalLines';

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

function setup(path: string, lang: Lang = 'he') {
  localStorage.clear();
  resetReportStore();
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang }));
  initPrefs();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

beforeEach(() => {
  resetDialogs();
  toast.dismiss();
  useAiSettings.setState({ aiEnabled: true });
});
afterEach(() => useAiSettings.setState({ aiEnabled: true }));

/** Radix submenus close on a pointer move in jsdom, so go through the keyboard: click the entry (opens it), step into it, move down `down` times, Enter. */
async function chooseInSubmenu(user: ReturnType<typeof userEvent.setup>, entry: string, down: number | 'last') {
  await user.click(await screen.findByRole('menuitem', { name: entry }));
  await user.keyboard('{ArrowLeft}');
  await user.keyboard(down === 'last' ? '{End}' : '{ArrowDown}'.repeat(down));
  await user.keyboard('{Enter}');
}

const list = FINDINGS.map(toWork);
const byId = (id: string) => list.find((f) => f.id === id) as (typeof list)[number];

/* ================================================================== pure logic */
describe('priority: the stored value is the legacy Hebrew tier (A2, A9)', () => {
  it('a new finding gets the severity default as the Hebrew string, P-codes are display only', () => {
    const v = emptyValues(list);
    expect(v.priority).toBe(defaultPriorityForSeverity('medium'));
    expect(PRIORITY_VALUES).toContain(v.priority);
    expect(priorityCode(v.priority)).toBe('P3');
    expect(buildFinding(v, null).priority).toBe('בינונית (30–60 ימים)');
  });

  it('the follow-up tier is kept as a tier of its own (למעקב) and a custom text is stored as typed', () => {
    expect(PRIORITY_VALUES).toContain('למעקב');
    expect(priorityCode('למעקב')).toBe('FU');
    expect(priorityCode('עד סוף הרבעון')).toBe('עד סוף הרבעון');
  });

  it('a severity change moves the priority only while it is empty or the OLD default; a manual one stays', () => {
    const base = { ...emptyValues(list), title: 'x' };
    const followed = withSeverity(base, 'critical');
    expect(followed.priority).toBe(defaultPriorityForSeverity('critical'));
    expect(followed.priorityManual).toBe(false);
    const manual = withSeverity({ ...base, priority: 'נמוכה (60–120 ימים)', priorityManual: true }, 'critical');
    expect(manual.priority).toBe('נמוכה (60–120 ימים)');
    expect(manual.priorityManual).toBe(true);
    const custom = withSeverity({ ...base, priority: 'דחוף מאוד', priorityManual: true }, 'high');
    expect(custom.priority).toBe('דחוף מאוד');
    const empty = withSeverity({ ...base, priority: '', priorityManual: false, severity: 'info' }, 'high');
    expect(empty.priority).toBe(defaultPriorityForSeverity('high'));
    expect(isPriorityManual(defaultPriorityForSeverity('high'), 'high')).toBe(false);
  });
});

describe('validation: legacy rules only (A3)', () => {
  it('only the title blocks a save; description, impact, recommendations and the reason are optional', () => {
    const v = { ...emptyValues(list), title: 'T' };
    expect(validateForm(v)).toEqual({});
    expect(validateForm({ ...v, title: '   ' })).toHaveProperty('title');
    expect(validateForm({ ...v, isException: true, exceptionKind: 'exclude', exceptionReason: '' })).toEqual({});
  });

  it('a reference URL that is not http(s) and a free technical line are hints or fine, never errors', () => {
    const v = { ...emptyValues(list), title: 'T', refUrl: 'wiz portal', technical: [{ key: 'k', label: '', value: 'free line' }] };
    expect(validateForm(v)).toEqual({});
    expect(formHints(v).refUrl).toBe('scr.report-finding-edit.hint.refUrl');
    expect(formHints({ ...v, refUrl: 'https://x.example' }).refUrl).toBeUndefined();
  });

  it('a reason is a hint for exclude / acknowledge and not even that for temporary', () => {
    const v = { ...emptyValues(list), title: 'T', isException: true, exceptionReason: '' };
    expect(formHints({ ...v, exceptionKind: 'acknowledge' }).exceptionReason).toBeDefined();
    expect(formHints({ ...v, exceptionKind: 'temporary' }).exceptionReason).toBeUndefined();
  });

  it('an imported finding with no optional field, and a memory-restored exception with an empty reason, round-trip through the form', () => {
    const imported = { ...byId('EAPM-003'), description: '', impact: '', recommendations: [], standards: [] };
    expect(validateForm(valuesFromFinding(imported))).toEqual({});
    const restored = byId('SECR-004');
    const v = { ...valuesFromFinding(restored), exceptionReason: '' };
    expect(validateForm(v)).toEqual({});
    const saved = buildFinding(v, restored);
    expect(saved.state).toBe('excluded');
    expect(saved.exception?.reason).toBe('');
  });

  it('Details: the version and the subscription ids accept legacy values', () => {
    const v = { ...initialDetails(), version: '1.0-draft', subscriptions: ['sub-1', 'projects/acme:prod'] };
    const e = validateDetails(v, new Set());
    expect(e.version).toBeUndefined();
    expect(e.subscriptions).toBeUndefined();
    expect(validateDetails({ ...v, subscriptions: ['has space'] }, new Set()).subscriptions).toBeDefined();
    expect(REPORT_CLOUDS).toEqual(expect.arrayContaining(['GCP', 'AWS', 'Azure', 'Multi-Cloud', 'Other']));
  });
});

describe('kind rules (A12, A13)', () => {
  it('temporary is blocked only for an acknowledged finding', () => {
    expect(blockedKinds('acknowledged')).toEqual(['temporary']);
    expect(blockedKinds('excluded')).toEqual([]);
    expect(blockedKinds('normal')).toEqual([]);
    expect(blockedKinds(undefined)).toEqual([]);
  });

  it('the "was temporary last time" reminder exists on active findings and is cleared by a new action; it is not the current state', () => {
    const flagged = list.filter((f) => f.wasTempActioned);
    expect(flagged.map((f) => f.id).sort()).toEqual([...WAS_TEMP_ACTIONED_IDS].sort());
    expect(flagged.every((f) => f.state === 'normal')).toBe(true);
    // Saving an edit keeps the reminder while the finding stays active ...
    const f = flagged[0] as (typeof list)[number];
    expect(buildFinding(valuesFromFinding(f), f).wasTempActioned).toBe(true);
    // ... and dismissing it settles the reminder.
    expect(buildFinding({ ...valuesFromFinding(f), isException: true, exceptionKind: 'exclude' }, f).wasTempActioned).toBeUndefined();
  });
});

describe('Product Memory feedback (A1, A56, A74, A75, A81)', () => {
  const wiz = byId('EAPM-003');
  const manual = { ...wiz, source: 'manual' as const };

  it('a Wiz finding contributes one entry per subscription of its environment; a manual one contributes none', () => {
    expect(memorySubscriptions(wiz)).toEqual(['acme-prod', 'acme-data']);
    expect(memorySubscriptions(manual)).toEqual([]);
  });

  it('writes say saved, or why nothing was saved (no product / no source subscription / a rule covers it)', () => {
    expect(writeNote(wiz, { hasProduct: true })).toEqual({ kind: 'saved', count: 2 });
    expect(writeNote(wiz, { hasProduct: false })).toEqual({ kind: 'noProduct' });
    expect(writeNote(manual, { hasProduct: true })).toEqual({ kind: 'noSubscription' });
    expect(writeNote(wiz, { hasProduct: true }, { ruleCovered: true })).toEqual({ kind: 'ruleCovered' });
  });

  it('dismissing writes, restoring removes (only when something was there), staying put is silent', () => {
    const ctx = { hasProduct: true };
    expect(transitionNote('normal', 'excluded', wiz, ctx)?.kind).toBe('saved');
    expect(transitionNote('excluded', 'acknowledged', wiz, ctx)?.kind).toBe('saved');
    expect(transitionNote('acknowledged', 'normal', wiz, ctx)?.kind).toBe('removed');
    expect(transitionNote('acknowledged', 'normal', manual, ctx)).toBeNull();
    expect(transitionNote('excluded', 'excluded', wiz, ctx)).toBeNull();
    expect(removeNote(wiz, { hasProduct: false })).toBeNull();
  });

  it('the copy never claims an exact removal count and joins the notes into one toast line', () => {
    const t = (key: MessageKey, params?: Record<string, string | number>) => T(key, params);
    const tp = (base: Parameters<typeof messages.he.hasOwnProperty>[0] extends never ? never : string, count: number, params: Record<string, string | number> = {}) => T(`${base}_${count === 1 ? 'one' : count === 2 ? 'two' : 'other'}` as MessageKey, { count, ...params });
    expect(memoryNoteText({ kind: 'removed' }, t, tp as never)).toBe(T('scr.report-findings.memory.removed'));
    expect(T('scr.report-findings.memory.removed')).not.toMatch(/\d/);
    const line = withMemory('נמחק', [{ kind: 'noProduct' }, { kind: 'noProduct' }, null], t, tp as never);
    expect(line).toBe(T('scr.report-findings.toast.withMemory', { message: 'נמחק', memory: T('scr.report-findings.memory.noProduct') }));
    expect(withMemory('נמחק', [null], t, tp as never)).toBe('נמחק');
  });
});

describe('IDs follow the category (A8)', () => {
  const cspm = byId('CSPM-002');

  it('editing: a new category takes the next free number of it, putting it back returns the original id', () => {
    const next = idForCategory('EAPM', cspm, list);
    expect(next).toBe(nextId('EAPM', list));
    expect(idForCategory('CSPM', cspm, list)).toBe('CSPM-002');
    const v = valuesFromFinding(cspm);
    expect(withCategory(v, 'EAPM', 'edit', list, cspm).id).toBe(next);
    expect(withCategory(withCategory(v, 'EAPM', 'edit', list, cspm), 'CSPM', 'edit', list, cspm).id).toBe('CSPM-002');
    expect(withCategory(emptyValues(list), 'SECR', 'add', list, null).id).toBe(nextId('SECR', list));
  });

  it('bulk: every selected finding gets the new prefix with unique, increasing numbers; nothing else is renumbered', () => {
    const [first, second] = list.filter((f) => f.category === 'CSPM').map((f) => f.id);
    const ids = new Set([first as string, second as string, 'EAPM-003']);
    const { list: out, idMap } = recategorize(list, ids, 'EAPM');
    expect(idMap.has('EAPM-003')).toBe(false);
    const start = Number(nextId('EAPM', list).split('-')[1]);
    expect(idMap.get(first as string)).toBe(`EAPM-${String(start).padStart(3, '0')}`);
    expect(idMap.get(second as string)).toBe(`EAPM-${String(start + 1).padStart(3, '0')}`);
    expect(new Set(out.map((f) => f.id)).size).toBe(list.length);
    expect(out.filter((f) => f.id.startsWith('EAPM-')).every((f) => f.category === 'EAPM')).toBe(true);
    // Untouched findings keep their ids (no renumbering after a change or a delete).
    const untouched = list.find((f) => f.category === 'CSPM' && !ids.has(f.id)) as (typeof list)[number];
    expect(out.find((f) => f.id === untouched.id)).toBeDefined();
  });

  it('the session mirror finds a re-prefixed finding again by its original id', () => {
    resetReportStore();
    const moved = list.map((f) => (f.id === 'CSPM-002' ? { ...f, id: 'EAPM-099', category: 'EAPM' as const } : f));
    useReportStore.getState().syncFindings(moved);
    const seeded = seedWorkFindings(FINDINGS);
    expect(seeded.find((f) => f.id === 'EAPM-099')?.category).toBe('EAPM');
    expect(seeded.some((f) => f.id === 'CSPM-002')).toBe(false);
    expect(seeded).toHaveLength(FINDINGS.length);
    resetReportStore();
  });
});

describe('technical details round trip (A15)', () => {
  it('a line without a label is kept as a label-less row, and written back unchanged', () => {
    const row = parseTechnicalLine('Detected on 3 hosts');
    expect(row).toEqual({ label: '', value: 'Detected on 3 hosts' });
    expect(technicalLineText(row)).toBe('Detected on 3 hosts');
  });

  it('labels, duplicate labels and colons inside values survive, in order', () => {
    const lines = ['Entity: sa-deploy', 'Namespace: payments', 'Namespace: billing', 'Path: C:\\temp\\x', 'URL: https://a.example/x?y=1'];
    const rows = parseTechnicalLines(lines);
    expect(rows.map((r) => r.label)).toEqual(['Entity', 'Namespace', 'Namespace', 'Path', 'URL']);
    expect(rows[3]?.value).toBe('C:\\temp\\x');
    expect(serializeTechnical(rows)).toEqual(lines);
  });

  it('the Reference line(s) become a named link and always go LAST', () => {
    const rows = parseTechnicalLines(['Reference: [Wiz portal](https://app.wiz.io/issues/1)', 'Entity: x', 'Reference: https://docs.wiz.io/a']);
    expect(rows[0]).toEqual({ label: 'Reference', value: 'Wiz portal', href: 'https://app.wiz.io/issues/1' });
    expect(rows[2]).toEqual({ label: 'Reference', value: 'https://docs.wiz.io/a', href: 'https://docs.wiz.io/a' });
    expect(serializeTechnical(rows)).toEqual(['Entity: x', 'Reference: [Wiz portal](https://app.wiz.io/issues/1)', 'Reference: https://docs.wiz.io/a']);
  });

  it('building a finding from the form keeps label-less rows and puts the pinned reference last', () => {
    const f = byId('EAPM-003');
    const v = valuesFromFinding(f);
    const out = buildFinding({ ...v, technical: [...v.technical, { key: 'free', label: '', value: 'free line' }], refName: 'Docs', refUrl: 'https://docs.wiz.io/x' }, f);
    expect(out.technical.at(-1)).toEqual({ label: 'Reference', value: 'Docs', href: 'https://docs.wiz.io/x' });
    expect(out.technical.some((l) => l.label === '' && l.value === 'free line')).toBe(true);
  });
});

describe('links in text (A14)', () => {
  it('a bare URL becomes a link named after its host; trailing punctuation and a lone ")" are not part of it', () => {
    const segs = linkSegments('See https://docs.wiz.io/guide, then (https://example.com/a).');
    const links = segs.filter((s) => s.type === 'link');
    expect(links.map((l) => (l.type === 'link' ? l.url : ''))).toEqual(['https://docs.wiz.io/guide', 'https://example.com/a']);
    expect(links.map((l) => (l.type === 'link' ? l.label : ''))).toEqual(['Wiz Docs', 'example.com']);
  });

  it('markdown links show their text, only http(s) is ever a link, lookalike hosts get their own name', () => {
    const md = linkSegments('[Open the console](https://console.example.com/x(1)) done');
    expect(md[0]).toMatchObject({ type: 'link', label: 'Open the console', url: 'https://console.example.com/x(1)' });
    expect(linkSegments('javascript:alert(1) and [x](javascript:alert(1))').every((s) => s.type === 'text')).toBe(true);
    expect(linkName('https://evilwiz.io/a', 'en')).toBe('evilwiz.io');
    expect(linkName('https://app.wiz.io/issues', 'he')).toBe('פתיחה ב-Wiz');
    expect(linkName('https://user:pw@app.wiz.io/x', 'en')).toBe('Open in Wiz');
  });

  it('userinfo never reaches the href, plain text comes back unchanged', () => {
    const [seg] = linkSegments('https://user:secret@host.example/p');
    expect(seg).toMatchObject({ type: 'link', url: 'https://host.example/p' });
    expect(linkSegments('no links here')).toEqual([{ type: 'text', text: 'no links here' }]);
  });
});

describe('list order, sort and copy (A21, A22)', () => {
  it('sorts by id and by category, ascending and descending; no sort keeps the report order', () => {
    const rows = list.slice(0, 20);
    expect(sortRows(rows, []).map((f) => f.id)).toEqual(rows.map((f) => f.id));
    const byIdAsc = sortRows(rows, [{ id: 'id', desc: false }]).map((f) => f.id);
    expect(byIdAsc).toEqual([...rows.map((f) => f.id)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
    expect(sortRows(rows, [{ id: 'id', desc: true }]).map((f) => f.id)).toEqual([...byIdAsc].reverse());
    const cats = sortRows(rows, [{ id: 'category', desc: false }]).map((f) => f.category);
    expect(cats).toEqual([...cats].sort());
  });

  it('copy carries id, title, severity, category, description, impact and recommendations', () => {
    const f = byId('EAPM-003');
    const text = findingCopyText(f, (k) => T(k));
    for (const part of [f.id, f.title, T('severity.critical'), f.category, f.description, f.impact, f.recommendations.join('; ')]) expect(text).toContain(part);
  });

  it('batch enrichment skips findings that are already summarised or only hold the generic fallback', () => {
    const f = byId('EAPM-003');
    expect(enrichable(f)).toBe(true);
    expect(enrichable({ recommendations: [`${AI_RECS_MARK} summary`, 'x'] })).toBe(false);
    expect(enrichable({ recommendations: ['לטפל בממצא בהתאם לרמת החומרה (גבוהה)'] })).toBe(false);
    expect(enrichable({ recommendations: [] })).toBe(false);
  });

  it('Golden 5 ignores every dismissed finding, temporary included', () => {
    const ids = pickGolden5(list);
    expect(ids.every((id) => byId(id).state === 'normal')).toBe(true);
    expect(pickGolden5(list.map((f) => ({ ...f, state: 'temporary' as const })))).toEqual([]);
  });

  it('key topics are lines: an old {title, body} topic reads as "title: body", lines round-trip', () => {
    const text = topicsToLines(REPORT.keyTopics);
    expect(text.split('\n')).toHaveLength(REPORT.keyTopics.length);
    expect(text.split('\n')[0]).toContain(': ');
    expect(linesToTopics('a\n\n b \n').map((k) => k.title)).toEqual(['a', 'b']);
    expect(topicsToLines(linesToTopics('a\nb'))).toBe('a\nb');
  });

  it('duplicate detection needs a product, a saved snapshot and at least 2 findings', () => {
    const ok = { hasProduct: true, hasSnapshot: true };
    expect(duplicatesBlockedReason(ok, 5)).toBeNull();
    expect(duplicatesBlockedReason({ ...ok, hasProduct: false }, 5)).toBe('noProduct');
    expect(duplicatesBlockedReason({ ...ok, hasSnapshot: false }, 5)).toBe('noSnapshot');
    expect(duplicatesBlockedReason(ok, 1)).toBe('tooFew');
    expect(readMockFlags(new URLSearchParams('product=none&dups=large'))).toMatchObject({ hasProduct: false, hasSnapshot: true, dups: 'large' });
  });
});

/* ================================================================== screens */
describe('Findings: kind switching, temp guard and memory feedback (UI)', () => {
  const openSwitchMenu = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.switch.menu') }));
  };

  it('an acknowledged finding offers Restore plus a switch menu: temporary is disabled, exclude switches in place and keeps the reason', async () => {
    const { user } = setup('/mock/report/findings?finding=EAPM-001');
    expect(await screen.findByRole('button', { name: T('scr.report-findings.exception.restore') })).toBeInTheDocument();
    await openSwitchMenu(user);
    const temp = await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.dismiss.temporary')) });
    expect(temp).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('menuitem', { name: new RegExp(T('scr.report-findings.dismiss.exclude')) }));
    // Now it is excluded (not acknowledged): the menu lists the other two kinds and temporary is allowed.
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: /./ })).toBeNull());
    await openSwitchMenu(user);
    const temp2 = await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.dismiss.temporary')) });
    expect(temp2).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: new RegExp(T('scr.report-findings.dismiss.acknowledge')) })).toBeInTheDocument();
    // The reason of the acknowledgement was kept.
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('tab', { name: T('scr.report-findings.tab.exception') }));
    expect((await screen.findAllByText(/הספק הוא צוות פנימי/)).length).toBeGreaterThan(0);
  });

  it('the edit form blocks the temporary radio for an acknowledged finding', async () => {
    const { user } = setup('/mock/report/findings?finding=EAPM-001');
    await user.click(await screen.findByRole('button', { name: T('common.edit') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    const radio = within(drawer).getByRole('radio', { name: new RegExp(T('scr.report-findings.dismiss.temporary')) });
    expect(radio).toBeDisabled();
  });

  it('the "was temporary last time" reminder is shown on an active finding and is a different banner from the temporary one', async () => {
    setup(`/mock/report/findings?finding=${WAS_TEMP_ACTIONED_IDS[0]}`);
    const banner = await screen.findByTestId('was-temp-banner');
    expect(banner).toHaveTextContent(T('scr.report-findings.banner.wasTemp.title'));
    expect(screen.queryByText(T('scr.report-findings.banner.temporary.title'))).toBeNull();
  });

  it('a temporary exception asks for no reason and says where it was saved', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.dismiss.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.dismiss.temporary')) }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.temporary') });
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.temporary') }));
    expect(await screen.findByText(/נשמר בזיכרון המוצר/)).toBeInTheDocument();
  });

  it('with the memory write failing nothing is applied and the failure copy shows', async () => {
    const { user } = setup('/mock/report/findings?memory=fail');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.dismiss.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.dismiss.temporary')) }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.temporary') });
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.temporary') }));
    expect(await screen.findByText(T('scr.report-findings.toast.tempFailed', { error: 'HTTP 500' }))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: T('scr.report-findings.exception.restore') })).toBeNull();
  });

  it('without a selected product the fallback copy replaces "saved", and duplicate detection is disabled with its reason', async () => {
    const { user } = setup('/mock/report/findings?product=none');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.dismiss.action') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.exclude') });
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.exclude') }));
    expect(await screen.findByText(new RegExp(T('scr.report-findings.memory.noProduct').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.filter.menu') }));
    const dups = await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.duplicates')) });
    expect(dups).toHaveAttribute('aria-disabled', 'true');
    expect(dups).toHaveTextContent(T('scr.report-findings.menu.duplicatesBlocked.noProduct'));
  });

  it('duplicates: the saved-snapshot note, the large-product confirmation and the failure with retry', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.filter.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.duplicates')) }));
    expect(await screen.findByTestId('dup-saved-only')).toHaveTextContent(T('scr.report-findings.dup.savedOnly'));
  });

  it('duplicates of a large product ask before running; a failing check offers a retry', async () => {
    const large = setup('/mock/report/findings?dups=large');
    await screen.findByRole('grid');
    await large.user.click(screen.getByRole('button', { name: T('scr.report-findings.filter.menu') }));
    await large.user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.duplicates')) }));
    expect(await screen.findByTestId('dup-confirm')).toBeInTheDocument();
    await large.user.click(screen.getByRole('button', { name: T('scr.report-findings.dup.large.continue') }));
    expect(await screen.findByTestId('dup-saved-only')).toBeInTheDocument();
  });

  it('duplicates failure shows an error with a retry button', async () => {
    const { user } = setup('/mock/report/findings?dups=error');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.filter.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.duplicates')) }));
    const err = await screen.findByTestId('dup-error');
    expect(within(err).getByRole('button', { name: T('scr.state.retry') })).toBeInTheDocument();
  });
});

describe('Findings: form behaviour (UI)', () => {
  it('saves with only a title (no description, impact or recommendations) and the detail shows it', async () => {
    const { user } = setup('/mock/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    await user.type(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) }), 'Only a title');
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.report-finding-edit.title.add') })).toBeNull());
    expect(await screen.findByText(T('scr.report-finding-edit.toast.added', { id: 'CSPM-' + String(Number(nextId('CSPM', list).split('-')[1])).padStart(3, '0') }))).toBeInTheDocument();
  });

  it('the owner is free text: a typed new name is kept', async () => {
    const { user } = setup('/mock/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    await user.type(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) }), 'Owned by a new person');
    const owner = within(drawer).getByPlaceholderText(T('scr.report-finding-edit.field.ownerPlaceholder'));
    await user.type(owner, 'גילי חדשה');
    await user.keyboard('{Enter}');
    expect(owner).toHaveValue('גילי חדשה');
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    expect((await screen.findAllByRole('img', { name: 'גילי חדשה' })).length).toBeGreaterThan(0);
  });

  it('the edit form follows a category change with a new id and shows where it came from', async () => {
    const { user } = setup('/mock/report/findings?finding=CSPM-002');
    await user.click(await screen.findByRole('button', { name: T('common.edit') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    await user.click(within(drawer).getByRole('combobox', { name: new RegExp(T('scr.report-finding-edit.field.category')) }));
    await user.click(await screen.findByRole('option', { name: /^EAPM/ }));
    expect(within(drawer).getByText(T('scr.report-finding-edit.field.idFollows', { from: 'CSPM-002' }))).toBeInTheDocument();
    expect(within(drawer).getByDisplayValue(nextId('EAPM', list))).toBeInTheDocument();
  });

  it('evidence accepts images only', async () => {
    setup('/mock/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    const input = drawer.querySelector('input[type="file"]');
    expect(input?.getAttribute('accept')).toBe('image/png,image/jpeg');
    expect(within(drawer).getByText(T('scr.report-findings.evidence.hint'))).toBeInTheDocument();
  });

  it('a technical line without a label is allowed and the Reference stays pinned', async () => {
    const { user } = setup('/mock/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    await user.type(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) }), 'Free line');
    await user.type(within(drawer).getByRole('textbox', { name: `${T('scr.report-finding-edit.technical.value')} 1` }), 'a free line');
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.report-finding-edit.title.add') })).toBeNull());
    await user.click(screen.getByRole('tab', { name: T('scr.report-findings.tab.technical') }));
    expect(await screen.findByText('a free line')).toBeInTheDocument();
  });
});

describe('Findings: bulk edits (UI)', () => {
  it('a bulk category change moves the findings to the new prefix with fresh ids', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('checkbox', { name: /CSPM-002/ }));
    const bar = await screen.findByTestId('bulk-bar');
    await user.click(within(bar).getByRole('button', { name: T('scr.report-findings.bulk.edit') }));
    await chooseInSubmenu(user, T('scr.report-findings.bulk.category'), 1);
    const fresh = nextId('EAPM', list);
    expect(await screen.findByRole('checkbox', { name: new RegExp(fresh) })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /CSPM-002/ })).toBeNull();
    expect(screen.getByRole('checkbox', { name: new RegExp(fresh) })).toBeChecked();
  });

  it('a bulk severity change lets the priority follow, shown in the detail meta', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    expect(within(screen.getByTestId('meta-strip')).getByText('P1')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /EAPM-003/ }));
    const bar = await screen.findByTestId('bulk-bar');
    await user.click(within(bar).getByRole('button', { name: T('scr.report-findings.bulk.edit') }));
    await chooseInSubmenu(user, T('scr.report-findings.bulk.severity'), 3);
    await waitFor(() => expect(within(screen.getByTestId('meta-strip')).getByText('P4')).toBeInTheDocument());
  });

  it('the owner submenu offers "Other" for a free-text name', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('checkbox', { name: /EAPM-003/ }));
    const bar = await screen.findByTestId('bulk-bar');
    await user.click(within(bar).getByRole('button', { name: T('scr.report-findings.bulk.edit') }));
    await chooseInSubmenu(user, T('scr.report-findings.bulk.owner'), 'last');
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'שם חדש לגמרי');
    await user.click(within(dialog).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(within(screen.getByTestId('meta-strip')).getByRole('img', { name: 'שם חדש לגמרי' })).toBeInTheDocument());
  });

  it('deleting asks with the memory hint and the toast says what was saved', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.detail.more') }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.detail.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.report-findings.delete.memoryHint'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('common.delete') }));
    expect(await screen.findByText(/נשמר בזיכרון המוצר/)).toBeInTheDocument();
  });
});

describe('Findings: AI gating (A5)', () => {
  it('with AI off the detail, bulk and overflow AI actions are disabled with the hint', async () => {
    useAiSettings.setState({ aiEnabled: false });
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    expect(screen.getByRole('button', { name: T('scr.report-findings.detail.ai') })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.filter.menu') }));
    const enrich = await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.enrichAll')) });
    expect(enrich).toHaveAttribute('aria-disabled', 'true');
    expect(enrich).toHaveTextContent(T('scr.report.ai.off'));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('checkbox', { name: /EAPM-003/ }));
    expect(within(await screen.findByTestId('bulk-bar')).getByRole('button', { name: T('scr.report-findings.bulk.enrich') })).toBeDisabled();
  });

  it('enrichment is per finding with progress, skips summarised findings and adds the marked summary', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('checkbox', { name: /EAPM-003/ }));
    await user.click(within(await screen.findByTestId('bulk-bar')).getByRole('button', { name: T('scr.report-findings.bulk.enrich') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.report-findings.enrich.model', { model: useAiSettings.getState().model }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.enrich.start') }));
    expect(await screen.findByText(T('scr.report-findings.toast.enriched_one'))).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: T('findings.detail.recommendations') }));
    expect(await screen.findByText(new RegExp(AI_RECS_MARK))).toBeInTheDocument();
    // A second run over the same finding has nothing to do.
    await user.click(within(screen.getByTestId('bulk-bar')).getByRole('button', { name: T('scr.report-findings.bulk.enrich') }));
    expect(await screen.findByText(T('scr.report-findings.enrich.allDone'))).toBeInTheDocument();
  });

  it('the AI improve button of a form field says it is unavailable when AI is off', async () => {
    useAiSettings.setState({ aiEnabled: false });
    setup('/mock/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    expect(within(drawer).getByTestId('ai-off-banner')).toBeInTheDocument();
    for (const b of within(drawer).getAllByRole('button', { name: T('scr.report.ai.unavailable') })) expect(b).toBeDisabled();
  });
});

describe('Export options have ONE source (A18, C1, C5, C11)', () => {
  it('Details has no language control: it shows the export option and points to Export', async () => {
    setup('/mock/report/details');
    const box = await screen.findByTestId('language-readonly');
    expect(within(box).queryByRole('radio')).toBeNull();
    expect(within(box).getByText(T('scr.report-details.lang.he'))).toBeInTheDocument();
    expect(within(box).getByRole('link', { name: T('scr.report-details.field.languageChange') })).toHaveAttribute('href', expect.stringContaining('/mock/report/export'));
    act(() => useReportStore.getState().setExportOptions({ language: 'en' }));
    expect(within(box).getByText(T('scr.report-details.lang.en'))).toBeInTheDocument();
  });

  it('Details offers Multi-Cloud and Other', async () => {
    const { user } = setup('/mock/report/details');
    await user.click(await screen.findByRole('combobox', { name: T('scr.report-details.field.cloud') }));
    expect(await screen.findByRole('option', { name: 'Multi-Cloud' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Other' })).toBeInTheDocument();
  });

  it('Review shows a read-only summary of the options and links to Export; no switches, no Golden 5 pin / reorder / exclude', async () => {
    setup('/mock/report/review');
    const summary = await screen.findByTestId('options-summary');
    expect(within(summary).queryByRole('switch')).toBeNull();
    expect(within(summary).queryByRole('radio')).toBeNull();
    expect(summary.querySelector('[data-option="sort"]')).toHaveTextContent(T('scr.report-review.options.off'));
    expect(summary.querySelector('[data-option="golden5"]')).toHaveTextContent(T('scr.report-review.options.on'));
    const list5 = screen.getByTestId('golden-list');
    expect(within(list5).getAllByRole('listitem')).toHaveLength(5);
    expect(within(list5).queryByRole('button')).toBeNull();
    // A change made elsewhere (Export) shows up here.
    act(() => useReportStore.getState().setExportOptions({ severitySort: true, golden5: false }));
    expect(summary.querySelector('[data-option="sort"]')).toHaveTextContent(T('scr.report-review.options.on'));
    expect(await screen.findByTestId('golden-off')).toBeInTheDocument();
  });

  it('Review: the executive summary has no length limit, key topics are plain lines', async () => {
    const { user } = setup('/mock/report/review');
    const summary = await screen.findByRole('textbox', { name: T('scr.report-review.summary.title') });
    expect(summary).not.toHaveAttribute('maxlength');
    const topics = screen.getByRole('textbox', { name: T('scr.report-review.topics.title') });
    expect((topics as HTMLTextAreaElement).value.split('\n')).toHaveLength(REPORT.keyTopics.length);
    await user.type(topics, '{Control>}{End}{/Control}{Enter}נושא חדש');
    expect((topics as HTMLTextAreaElement).value.split('\n')).toHaveLength(REPORT.keyTopics.length + 1);
  });

  it('Review: with AI off the summary action is disabled with the hint, and the model line says so', async () => {
    useAiSettings.setState({ aiEnabled: false });
    setup('/mock/report/review');
    const generate = await screen.findByRole('button', { name: T('scr.report-review.summary.generate') });
    expect(generate).toBeDisabled();
    expect(screen.getAllByText(T('scr.report.ai.off')).length).toBeGreaterThan(0);
  });

  it('Review: the summary shows the model chosen in settings', async () => {
    setup('/mock/report/review');
    await screen.findByRole('textbox', { name: T('scr.report-review.summary.title') });
    expect(screen.getByText(T('scr.report-review.summary.model', { model: useAiSettings.getState().model }))).toBeInTheDocument();
  });
});
