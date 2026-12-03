import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TechnicalTab } from './DetailTabs';
import type { WorkFinding } from './model';

/* The technical-details table is mostly English identifiers and values: it reads left to right even in the Hebrew (RTL) UI. */

const finding = {
  technical: [
    { label: 'Resource', value: 'projects/example-project/instances/vm-1' },
    { label: 'Rule', value: 'Example rule' },
  ],
} as unknown as WorkFinding;

describe('technical details table', () => {
  it('is a left-to-right table', () => {
    render(
      <div dir="rtl">
        <TechnicalTab finding={finding} />
      </div>,
    );
    const table = screen.getByTestId('technical-list');
    expect(table).toHaveAttribute('dir', 'ltr');
    expect(table.textContent).toContain('projects/example-project/instances/vm-1');
  });
});
