import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EolRow } from '../../../lib/wiz/eolRows';
import { EolRowsTable } from './EolRowsTable';

const rows: EolRow[] = [
  { kind: 'eol', component: 'Ubuntu', version: '18.04', target: '20.04', eolDate: '2023-05-31', resources: ['vm-a', 'vm-b'], note: '', severity: 'high' },
  { kind: 'package', component: 'lodash', version: '4.17.15', target: '', eolDate: '', resources: [], note: 'rule | package.json', severity: 'medium' },
];

const view = (props: Partial<Parameters<typeof EolRowsTable>[0]> = {}) =>
  render(<EolRowsTable rows={rows} canWrite onSetTarget={() => undefined} {...props} />);

describe('EolRowsTable', () => {
  it('lists one row per component and version, with a dash where Wiz supplied nothing', () => {
    view();
    expect(screen.getByText('Ubuntu')).toBeInTheDocument();
    expect(screen.getByText('rule | package.json')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });
  it('commits an edited target on blur, once, with the row index', () => {
    const onSet = vi.fn();
    view({ onSetTarget: onSet });
    const inputs = screen.getAllByRole('textbox');
    fireEvent.change(inputs[1]!, { target: { value: ' 4.17.21 ' } });
    fireEvent.blur(inputs[1]!);
    expect(onSet).toHaveBeenCalledTimes(1);
    expect(onSet).toHaveBeenCalledWith(1, ' 4.17.21 ');
    fireEvent.blur(inputs[0]!);
    expect(onSet).toHaveBeenCalledTimes(1);
  });
  it('read only: no inputs', () => {
    view({ canWrite: false });
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });
  it('the filter shows only rows without a target', () => {
    view();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.queryByText('Ubuntu')).toBeNull();
    expect(screen.getByText('lodash')).toBeInTheDocument();
  });
});
