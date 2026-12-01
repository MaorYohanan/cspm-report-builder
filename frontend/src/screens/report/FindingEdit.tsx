import { useSearchParams } from 'react-router';
import { FindingsWorkspace } from './_parts/FindingsWorkspace';

/**
 * The Findings screen behind the Add / Edit slide-over (`?mode=add|edit`, optional `?finding=<id>` to edit a specific
 * one). The form itself lives in `_parts/FindingForm` and is shared with the Findings screen (Edit button, E, Duplicate).
 */
export function FindingEdit() {
  const [search] = useSearchParams();
  const mode = search.get('mode') === 'add' ? 'add' : 'edit';
  const findingId = search.get('finding') ?? undefined;
  return <FindingsWorkspace initialEditor={{ mode, ...(findingId && mode === 'edit' ? { findingId } : {}) }} />;
}
