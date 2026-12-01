import type { ReactNode } from 'react';
import { Button } from '../forms/Button';
import { cx } from '../shared/cx';
import { LinkButton } from './AppLink';
import { Icon } from './Icon';

export interface StepBarAction {
  /** Whole visible label, already composed by the caller ("Back: Findings"). */
  label: string;
  /** Route (a link). Omit when `onSelect` is given. */
  to?: string;
  /** Not a navigation but an in-page action (e.g. scroll to the "save as version" card): renders a button. */
  onSelect?: () => void;
  /** Status of the destination, already formatted for display ("(2 warnings)"); shown after the label of the primary action. */
  hint?: string;
}

export interface ReportStepBarProps {
  /** Accessible name of the nav landmark. */
  label: string;
  back?: StepBarAction;
  /** The primary action at the inline-end: the next step, or the closing action of the last step. */
  next?: StepBarAction;
  /** Middle slot (Findings puts its keyboard-hint keycaps here). Gets the bar as its size container. */
  center?: ReactNode;
  className?: string;
}

const CHEVRON_BACK = <Icon name="chevron" directional width={16} height={16} className="rotate-180" />;
const CHEVRON_NEXT = <Icon name="chevron" directional width={16} height={16} />;
/** An in-page action (scrolls to something below) points down instead of onward. */
const ARROW_DOWN = <Icon name="arrow-down" width={16} height={16} />;

/**
 * Slim bar for the bottom of a report step: "Back" at the inline-start, the primary "Next" at the inline-end, an optional
 * middle slot. It draws no background of its own (the host makes it sticky and aligns it with the page content). Arrows
 * follow the reading direction (they flip in RTL). Navigation is a link, never a write action, so the bar works for
 * read-only roles too.
 */
export function ReportStepBar({ label, back, next, center, className }: ReportStepBarProps) {
  return (
    <nav aria-label={label} className={cx('@container flex min-h-12 items-center gap-4 py-1.5', className)}>
      <div className="flex min-w-0 shrink-0 items-center">
        {back && (
          <LinkButton variant="secondary" to={back.to ?? '#'} iconStart={CHEVRON_BACK} data-step-bar="back">
            {back.label}
          </LinkButton>
        )}
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-center">{center}</div>
      <div className="flex min-w-0 shrink-0 items-center">
        {next &&
          (next.onSelect ? (
            <Button variant="primary" onClick={next.onSelect} iconEnd={ARROW_DOWN} data-step-bar="next">
              {next.label}
            </Button>
          ) : (
            <LinkButton variant="primary" to={next.to ?? '#'} iconEnd={CHEVRON_NEXT} data-step-bar="next">
              {next.label}
              {next.hint && ' '}
              {next.hint && <span className="font-normal">{next.hint}</span>}
            </LinkButton>
          ))}
      </div>
    </nav>
  );
}
