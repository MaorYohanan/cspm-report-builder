import { MemoryNotice } from './ListChrome';

export interface MemoryStripProps {
  /** Findings restored from Product Memory that are still waiting for a decision. */
  count: number;
  /** The list is currently narrowed to those findings. */
  loose: boolean;
  /** Dismissed for this session (owned by the workspace so a view change does not bring the notice back). */
  hidden: boolean;
  onToggleLoose: () => void;
  onDismiss: () => void;
}

/** Package D seam: the loose-match notice under the list. Dismissing it hides it for the rest of the session. */
export function MemoryStrip({ count, loose, hidden, onToggleLoose, onDismiss }: MemoryStripProps) {
  if (count <= 0 || hidden) return null;
  return <MemoryNotice count={count} loose={loose} onToggleLoose={onToggleLoose} onDismiss={onDismiss} />;
}
