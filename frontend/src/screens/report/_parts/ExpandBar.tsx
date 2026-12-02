import { useI18n } from "../../../i18n";
import { Button, Kbd, SegmentedControl } from "../../../kit/forms";
import { LIcon } from "./icons";
import type { ExpandedKind } from "./expandMode";

export interface ExpandBarProps {
  mode: ExpandedKind;
  onMode: (kind: ExpandedKind) => void;
  onRestore: () => void;
  /** 1-based position of the open finding and the size of the (filtered) list. */
  position: number;
  total: number;
  /** Filters / search in effect while the toolbar is hidden: never a surprise. */
  filterCount: number;
}

/**
 * The one thin row above an expanded Findings workspace (the real toolbar and header are hidden): the choice of what is
 * expanded, a visible reminder when filters are still in effect, and the way back (button, Esc).
 */
export function ExpandBar({
  mode,
  onMode,
  onRestore,
  position,
  total,
  filterCount,
}: ExpandBarProps) {
  const { t, tp, n } = useI18n();
  return (
    <div
      role="toolbar"
      aria-label={t("scr.report-findings.expand.bar")}
      data-testid="expand-bar"
      data-mode={mode}
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2"
    >
      <SegmentedControl
        size="sm"
        aria-label={t("scr.report-findings.expand.mode")}
        value={mode}
        onValueChange={(v) =>
          (v === "details" || v === "workspace") && onMode(v)
        }
        options={[
          {
            value: "details",
            label: t("scr.report-findings.expand.modeDetails"),
          },
          {
            value: "workspace",
            label: t("scr.report-findings.expand.modeWorkspace"),
          },
        ]}
      />
      <span className="text-sm text-muted tabular-nums" aria-live="polite">
        {t("scr.report-findings.expand.count", {
          current: n(position),
          total: n(total),
        })}
      </span>
      {filterCount > 0 && (
        <Button
          size="sm"
          variant="secondary"
          onClick={onRestore}
          data-testid="expand-filters"
          iconStart={<LIcon name="funnel" size={14} />}
        >
          {tp("scr.report-findings.expand.filters", filterCount)}
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        className="ms-auto"
        onClick={onRestore}
        iconStart={<LIcon name="shrink" size={14} />}
        aria-keyshortcuts="Escape"
        data-testid="expand-restore"
      >
        {t("scr.report-findings.expand.restore")}
        <span
          aria-hidden="true"
          className="ms-1 inline-flex items-center gap-1"
        >
          <Kbd>Esc</Kbd>
        </span>
      </Button>
    </div>
  );
}
