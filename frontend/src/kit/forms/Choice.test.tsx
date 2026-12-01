import { render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Checkbox } from './Checkbox';
import { ChipGroup } from './ChipFilter';
import { FormSection } from './FormSection';
import { RadioGroup } from './RadioGroup';
import { SegmentedControl } from './SegmentedControl';
import { Switch } from './Switch';
import { renderKit } from './testUtils';

describe('Checkbox', () => {
  it('toggles with Space, exposes indeterminate as mixed, and honours disabled', async () => {
    const onChange = vi.fn();
    const { user } = renderKit(
      <>
        <Checkbox label="Include" onCheckedChange={onChange} />
        <Checkbox label="Partial" checked="indeterminate" onCheckedChange={() => undefined} />
        <Checkbox label="Off" disabled onCheckedChange={onChange} />
        <Checkbox aria-label="Row select" />
      </>,
      { lang: 'en' },
    );
    const box = screen.getByRole('checkbox', { name: 'Include' });
    box.focus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(box).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Partial' })).toHaveAttribute('aria-checked', 'mixed');
    await user.click(screen.getByRole('checkbox', { name: 'Off' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('checkbox', { name: 'Row select' })).toBeInTheDocument();
  });

  it('clicking the label toggles it', async () => {
    const { user } = renderKit(<Checkbox label="Temporary" />, { lang: 'en' });
    await user.click(screen.getByText('Temporary'));
    expect(screen.getByRole('checkbox', { name: 'Temporary' })).toBeChecked();
  });
});

describe('Switch', () => {
  it('toggles with keyboard and exposes role=switch state', async () => {
    const { user } = renderKit(<Switch label="Auto sync" />, { lang: 'en' });
    const sw = screen.getByRole('switch', { name: 'Auto sync' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    sw.focus();
    await user.keyboard(' ');
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });
});

describe('RadioGroup', () => {
  const options = [
    { value: 'a', label: 'Exclude' },
    { value: 'b', label: 'Acknowledge' },
    { value: 'c', label: 'Off', disabled: true },
  ];

  it('arrow keys move focus (skipping disabled items) and Space selects', async () => {
    const onValueChange = vi.fn();
    const { user } = renderKit(<RadioGroup aria-label="Handling" options={options} defaultValue="a" onValueChange={onValueChange} />, { lang: 'en' });
    screen.getByRole('radio', { name: 'Exclude' }).focus();
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Acknowledge' })).toHaveFocus());
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Exclude' })).toHaveFocus()); // wraps, skipping the disabled "Off"
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Acknowledge' })).toHaveFocus());
    await user.keyboard(' ');
    expect(onValueChange).toHaveBeenLastCalledWith('b');
    expect(screen.getByRole('radio', { name: 'Acknowledge' })).toBeChecked();
  });

  it('in RTL the horizontal arrows are mirrored (ArrowLeft moves forward)', async () => {
    const { user } = renderKit(<RadioGroup aria-label="Mode" orientation="horizontal" options={options.slice(0, 2)} defaultValue="a" />);
    screen.getByRole('radio', { name: 'Exclude' }).focus();
    await user.keyboard('{ArrowLeft}');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Acknowledge' })).toHaveFocus());
  });
});

describe('SegmentedControl', () => {
  it('selects on click and never deselects when the active segment is clicked again', async () => {
    const onValueChange = vi.fn();
    function H() {
      const [v, setV] = useState('list');
      return (
        <SegmentedControl
          aria-label="View"
          value={v}
          onValueChange={(x) => {
            onValueChange(x);
            setV(x);
          }}
          options={[
            { value: 'list', label: 'List', count: 97 },
            { value: 'grouped', label: 'Grouped' },
          ]}
        />
      );
    }
    const { user } = renderKit(<H />, { lang: 'en' });
    await user.click(screen.getByRole('radio', { name: /Grouped/ }));
    expect(onValueChange).toHaveBeenLastCalledWith('grouped');
    await user.click(screen.getByRole('radio', { name: /Grouped/ }));
    expect(screen.getByRole('radio', { name: /Grouped/ })).toBeChecked();
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });
});

describe('ChipGroup', () => {
  function H({ onChange }: { onChange?: (v: string[]) => void }) {
    const [v, setV] = useState<string[]>(['critical']);
    return (
      <ChipGroup
        aria-label="Severity"
        showSummary
        value={v}
        onValueChange={(n) => {
          setV(n);
          onChange?.(n);
        }}
        options={[
          { value: 'critical', label: 'Critical', count: 6, tone: 'critical' },
          { value: 'high', label: 'High', count: 23, tone: 'high' },
        ]}
      />
    );
  }

  it('toggles chips with aria-pressed, shows counts and an "n selected" summary with clear all', async () => {
    const onChange = vi.fn();
    const { user } = renderKit(<H onChange={onChange} />, { lang: 'en' });
    const critical = screen.getByRole('button', { name: /Critical/ });
    expect(critical).toHaveAttribute('aria-pressed', 'true');
    expect(critical).toHaveTextContent('6');
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /High/ }));
    expect(onChange).toHaveBeenLastCalledWith(['critical', 'high']);
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByRole('button', { name: /High/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
  });

  it('uses Hebrew plural forms from the catalogue', () => {
    renderKit(<H />);
    expect(screen.getByText('נבחר 1')).toBeInTheDocument();
  });
});

describe('FormSection', () => {
  it('is a labelled group with a heading and a responsive grid', () => {
    render(
      <FormSection title="Client" description="Shown on the cover">
        <div>child</div>
      </FormSection>,
    );
    const region = screen.getByRole('region', { name: 'Client' });
    expect(region).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Client', level: 3 })).toBeInTheDocument();
    expect(region.querySelector('.grid')).toHaveClass('@md:grid-cols-2');
  });
});
