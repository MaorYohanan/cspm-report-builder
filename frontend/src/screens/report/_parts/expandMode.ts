import { useCallback } from "react";
import { useStoredString } from "../../../kit/layout";

/** What the Findings workspace has expanded: nothing, only the detail pane, or list + detail together. */
export type ExpandMode = "off" | "details" | "workspace";
/** The two expanded modes (what the user chooses between). */
export type ExpandedKind = Exclude<ExpandMode, "off">;

export const EXPAND_KEY = "cspm2_findings_expand";
export const EXPAND_LAST_KEY = "cspm2_findings_expand_last";

const asKind = (v: string, fallback: ExpandedKind): ExpandedKind =>
  v === "details" || v === "workspace" ? v : fallback;

export interface ExpandControl {
  /** Current mode (`off` when the stored value is missing or unknown). */
  mode: ExpandMode;
  /** The mode used last: what the F shortcut re-enters. */
  last: ExpandedKind;
  /** Enter an expanded mode (also remembered as the last one). */
  expand: (kind: ExpandedKind) => void;
  restore: () => void;
  toggle: () => void;
}

/**
 * Expand state of the Findings workspace, remembered per user: the current mode under `cspm2_findings_expand` and the
 * last used expanded mode under `cspm2_findings_expand_last` (so F / the first click re-enters the one you prefer).
 */
export function useExpandMode(): ExpandControl {
  const [stored, setStored] = useStoredString(EXPAND_KEY, "off");
  const [lastStored, setLast] = useStoredString(EXPAND_LAST_KEY, "workspace");
  const mode: ExpandMode =
    stored === "details" || stored === "workspace" ? stored : "off";
  const last = asKind(lastStored, "workspace");
  const expand = useCallback(
    (kind: ExpandedKind) => {
      setStored(kind);
      setLast(kind);
    },
    [setStored, setLast],
  );
  const restore = useCallback(() => setStored("off"), [setStored]);
  const toggle = useCallback(
    () => (mode === "off" ? expand(last) : restore()),
    [mode, last, expand, restore],
  );
  return { mode, last, expand, restore, toggle };
}
