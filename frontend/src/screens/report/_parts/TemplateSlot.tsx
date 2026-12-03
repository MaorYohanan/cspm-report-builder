import type { FormValues } from './formModel';

export interface TemplateSlotProps {
  /** Merge a template's values into the open form (the form keeps its own undo). */
  onApply: (patch: Partial<FormValues>) => void;
  /** Current category of the form, so a picker can offer the matching templates first. */
  category: string;
}

/**
 * Package F seam: the template dropdown of the add/edit form belongs here (top of the form body).
 * It renders nothing today; the picker that is still inline in `FindingForm` moves into this component in package F.
 */
export function TemplateSlot(props: TemplateSlotProps) {
  void props;
  return null;
}
