import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { formatDate } from '../../../i18n';
import { ExceptionTab } from './DetailTabs';
import type { WorkFinding } from './model';

/* A live report's exception carries no author and no date (`by: ''`, `date: ''`): opening the Exception tab used to throw "Invalid time value" and blank the screen. */

const noop = vi.fn();
const base = { state: 'excluded', history: [], exception: { kind: 'exclude', reason: 'Accepted risk', by: '', date: '' } } as unknown as WorkFinding;

describe('exception tab without author / date', () => {
  it('renders the reason and no author-date line instead of throwing', () => {
    render(<ExceptionTab finding={base} canWrite={false} onDismiss={noop} onRestore={noop} onUpdateReason={noop} />);
    expect(screen.getByText('Accepted risk')).toBeInTheDocument();
  });

  it('a history row without a date shows only the author', () => {
    const f = { ...base, history: [{ kind: 'exclude', by: 'someone', at: '', reason: '' }] } as unknown as WorkFinding;
    render(<ExceptionTab finding={f} canWrite={false} onDismiss={noop} onRestore={noop} onUpdateReason={noop} />);
    expect(screen.getByText('someone')).toBeInTheDocument();
  });

  it('a real date is still formatted', () => {
    const f = { ...base, exception: { kind: 'exclude', reason: 'r', by: 'someone', date: '2026-12-07T10:00:00Z' } } as unknown as WorkFinding;
    render(<ExceptionTab finding={f} canWrite={false} onDismiss={noop} onRestore={noop} onUpdateReason={noop} />);
    expect(screen.getByText(/someone · .*2026/)).toBeInTheDocument();
  });
});

describe('formatDate', () => {
  it('never throws on an empty or unparsable value: it returns the text as written', () => {
    expect(formatDate('en', '')).toBe('');
    expect(formatDate('en', 'not a date')).toBe('not a date');
    expect(formatDate('en', 'x' as unknown as number)).toBe('x');
  });
});
