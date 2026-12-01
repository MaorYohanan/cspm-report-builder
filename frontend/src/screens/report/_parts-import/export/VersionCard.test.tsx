import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../i18n';
import { initPrefs, usePrefs } from '../../../../lib/prefs';
import type { ProductVersion } from '../../../../mocks';
import { resetReportStore } from '../../../_lib';
import { VersionCard } from './VersionCard';

const holder = vi.hoisted(() => ({ versions: [] as unknown[] }));

// The card reads the product's versions through `versionsOf`: feed it the histories these tests are about.
vi.mock('../../../../mocks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../mocks')>();
  return { ...real, versionsOf: (id: string) => (id === 'payments-platform' ? (holder.versions as typeof real.PRODUCT_VERSIONS[number][]) : real.versionsOf(id)) };
});

const v = (version: string, status: 'draft' | 'published'): ProductVersion => ({ id: `v-${version}`, productId: 'payments-platform', version, status, risk: 10, tier: 1, findingsCount: 1, date: '2026-01-01', author: 'x', note: '' }) as unknown as ProductVersion;
const T = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate('en', key, params);

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});
beforeEach(() => {
  resetReportStore();
  act(() => usePrefs.setState({ lang: 'en' }));
  initPrefs();
});

describe('version card: the next version after the product\'s latest one', () => {
  it('a minor version after x.9 rolls over to the next major, and the card says so', () => {
    holder.versions = [v('2.8', 'published'), v('2.9', 'published')];
    render(
      <MemoryRouter>
        <VersionCard canWrite findings={10} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('radio', { name: T('scr.report-export.ver.minor', { version: '3.0' }) })).toBeChecked();
    expect(screen.getByRole('radio', { name: T('scr.report-export.ver.major', { version: '3.0' }) })).toBeInTheDocument();
    expect(screen.getByTestId('version-rollover')).toHaveTextContent('A minor version after 2.9 rolls over to 3.0.');
    expect(screen.getByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '3.0' }) })).toBeEnabled();
  });

  it('no rollover hint below x.9; minor adds one to the minor part', () => {
    holder.versions = [v('2.3', 'published')];
    render(
      <MemoryRouter>
        <VersionCard canWrite findings={10} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('radio', { name: T('scr.report-export.ver.minor', { version: '2.4' }) })).toBeChecked();
    expect(screen.queryByTestId('version-rollover')).toBeNull();
  });

  it('a draft on top hides Major and Minor and offers to update the draft (the version string stays)', () => {
    holder.versions = [v('2.0', 'published'), v('2.1', 'draft')];
    render(
      <MemoryRouter>
        <VersionCard canWrite findings={10} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('radio', { name: /Minor|Major/ })).toBeNull();
    const update = screen.getByRole('button', { name: T('scr.report-export.ver.updateDraft', { version: '2.1' }) });
    expect(update).toBeEnabled();
    expect(screen.getByTestId('version-draft-open')).toHaveTextContent(/publish or delete it first/);
  });

  it('a product without versions starts at 1.0', () => {
    holder.versions = [];
    render(
      <MemoryRouter>
        <VersionCard canWrite findings={10} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('version-first')).toHaveTextContent('1.0');
    expect(screen.getByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '1.0' }) })).toBeEnabled();
  });

  it('with no findings the save is blocked', () => {
    holder.versions = [v('2.3', 'published')];
    render(
      <MemoryRouter>
        <VersionCard canWrite findings={0} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '2.4' }) })).toBeDisabled();
  });
});
