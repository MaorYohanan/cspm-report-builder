import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { StateGate } from './StateGate';
import { parseScreenState, useScreenState } from './useScreenState';

beforeEach(() => {
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'he' });
  });
  initPrefs();
});

const parse = (qs: string) => parseScreenState(new URLSearchParams(qs));

describe('parseScreenState', () => {
  it('defaults to state=default, role=admin, writable', () => {
    expect(parse('')).toMatchObject({ state: 'default', role: 'admin', readonly: false, canWrite: true, isAdmin: true });
  });

  it('reads every state and ignores unknown values', () => {
    for (const s of ['default', 'empty', 'loading', 'error', 'readonly']) expect(parse(`state=${s}`).state).toBe(s);
    expect(parse('state=bogus').state).toBe('default');
    expect(parse('role=bogus').role).toBe('admin');
  });

  it('state=readonly implies the viewer role; role=viewer implies readonly', () => {
    expect(parse('state=readonly')).toMatchObject({ role: 'viewer', readonly: true, canWrite: false, isAdmin: false });
    expect(parse('role=viewer')).toMatchObject({ state: 'default', readonly: true, canWrite: false });
    expect(parse('role=editor')).toMatchObject({ readonly: false, canWrite: true, isAdmin: false });
  });

  it('exposes convenience flags', () => {
    expect(parse('state=loading').isLoading).toBe(true);
    expect(parse('state=error').isError).toBe(true);
    expect(parse('state=empty').isEmpty).toBe(true);
  });
});

function Probe() {
  const s = useScreenState();
  return <output data-testid="probe">{`${s.state}|${s.role}|${s.canWrite}`}</output>;
}

describe('useScreenState', () => {
  it('reads the query string from the router', () => {
    render(
      <MemoryRouter initialEntries={['/x?state=error&role=editor']}>
        <Probe />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('error|editor|true');
  });
});

function renderGate(qs: string, props: Partial<Parameters<typeof StateGate>[0]> = {}) {
  return render(
    <MemoryRouter initialEntries={[`/x${qs}`]}>
      <StateGate {...props}>
        <p>CONTENT</p>
      </StateGate>
    </MemoryRouter>,
  );
}

describe('StateGate', () => {
  it('renders children for default', () => {
    renderGate('');
    expect(screen.getByText('CONTENT')).toBeInTheDocument();
  });

  it('renders the generic empty state (Hebrew) and honours overrides', () => {
    const { unmount } = renderGate('?state=empty');
    expect(screen.queryByText('CONTENT')).toBeNull();
    expect(screen.getByText('אין עדיין נתונים להצגה')).toBeInTheDocument();
    unmount();
    renderGate('?state=empty', { empty: { title: 'אין ממצאים' } });
    expect(screen.getByText('אין ממצאים')).toBeInTheDocument();
  });

  it('renders an empty state when the screen reports isEmpty even in default state', () => {
    renderGate('', { isEmpty: true });
    expect(screen.queryByText('CONTENT')).toBeNull();
    expect(screen.getByTestId('state-empty')).toBeInTheDocument();
  });

  it('renders a labelled skeleton for loading', () => {
    renderGate('?state=loading');
    expect(screen.queryByText('CONTENT')).toBeNull();
    expect(screen.getByTestId('state-loading')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('טוען נתונים…')).toBeInTheDocument();
  });

  it('renders an error banner with a retry button that calls back', () => {
    const onRetry = vi.fn();
    renderGate('?state=error', { onRetry });
    expect(screen.getByRole('alert')).toHaveTextContent('טעינת הנתונים נכשלה');
    screen.getByRole('button', { name: 'נסו שוב' }).click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows a view-only notice above the content in readonly', () => {
    renderGate('?state=readonly');
    expect(screen.getByText('CONTENT')).toBeInTheDocument();
    expect(screen.getByText(/מצב צפייה בלבד/)).toBeInTheDocument();
  });
});
