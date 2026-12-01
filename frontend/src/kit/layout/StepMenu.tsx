import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { DropdownMenu, type MenuEntry } from '../overlays/DropdownMenu';
import { Icon } from './Icon';
import { useKeepParams } from './keepParams';
import type { ReportStep } from './ReportStepper';

export interface StepMenuProps {
  steps: readonly ReportStep[];
  /** Id of the step the page belongs to. */
  currentId: string;
  /** Accessible name of the menu ("Go to step"). */
  label: string;
}

/**
 * Breadcrumb segment of a report page that opens a menu of the report's steps with their status. It is a single-choice
 * menu (the current step is the checked item): choosing another step navigates there and keeps `?state` / `?role`.
 * Radix gives arrow keys, type-ahead, Escape, and returns focus to the button on close.
 */
export function StepMenu({ steps, currentId, label }: StepMenuProps) {
  const { t, tp } = useI18n();
  const { navigate } = useKeepParams();
  const current = steps.find((s) => s.id === currentId);
  if (!current) return null;

  const note = (s: ReportStep) => s.detail ?? (s.state === 'attention' && s.warnings ? tp('kit.layout.stepper.warnings', s.warnings) : undefined);
  const entries: MenuEntry[] = [
    {
      id: 'steps',
      type: 'radio',
      value: currentId,
      onValueChange: (id) => {
        const target = steps.find((s) => s.id === id);
        if (target?.to) navigate(target.to);
      },
      options: steps.map((s) => ({
        value: s.id,
        disabled: s.state === 'disabled',
        label: (
          <span className="flex min-w-0 items-center gap-3">
            <span className="font-medium">{s.label}</span>{' '}
            <span className={cx('truncate text-xs', s.state === 'attention' ? 'font-semibold text-warning' : 'text-muted')}>{note(s) ?? (s.state === 'done' ? t('kit.layout.stepper.state.done') : s.stateLabel)}</span>
          </span>
        ),
      })),
    },
  ];

  return (
    <DropdownMenu
      aria-label={label}
      align="start"
      items={entries}
      trigger={
        <button
          type="button"
          aria-current="page"
          className="kit-focus -mx-1.5 inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-semibold text-heading [--kit-radius:var(--radius-sm)] hover:bg-hover data-[state=open]:bg-hover"
        >
          {current.label}
          <Icon name="chevron-down" width={13} height={13} />
        </button>
      }
    />
  );
}
