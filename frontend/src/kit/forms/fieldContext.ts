import { createContext, useContext, useId } from 'react';

export interface FieldContextValue {
  id: string;
  describedBy?: string;
  invalid: boolean;
  required: boolean;
  disabled: boolean;
}

export const FieldContext = createContext<FieldContextValue | null>(null);

interface ControlA11yProps {
  id?: string;
  invalid?: boolean;
  required?: boolean;
  disabled?: boolean;
  'aria-describedby'?: string;
}

/**
 * Merge a control's own props with the surrounding <Field>: gives the control its id (for the label's htmlFor),
 * aria-describedby (hint + error) and invalid/required/disabled flags. Works without a Field too.
 */
export function useFieldControl(props: ControlA11yProps) {
  const ctx = useContext(FieldContext);
  const fallbackId = useId();
  const describedBy = [props['aria-describedby'], ctx?.describedBy].filter(Boolean).join(' ') || undefined;
  return {
    id: props.id ?? ctx?.id ?? fallbackId,
    describedBy,
    invalid: props.invalid ?? ctx?.invalid ?? false,
    required: props.required ?? ctx?.required ?? false,
    disabled: props.disabled ?? ctx?.disabled ?? false,
  };
}

