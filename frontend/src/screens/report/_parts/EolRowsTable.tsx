import { useState } from "react";
import { useI18n } from "../../../i18n";
import { Checkbox, Input } from "../../../kit/forms";
import {
  EOL_APPENDIX_LABEL,
  rowLabel,
  type EolRow,
} from "../../../lib/wiz/eolRows";

const DASH = "—";

/** One editable cell: the draft is kept while typing and written back when the field loses focus (or on Enter), so a keystroke is not a document write. */
function TargetCell({
  row,
  label,
  onCommit,
}: {
  row: EolRow;
  label: string;
  onCommit: (target: string) => void;
}) {
  const [draft, setDraft] = useState(row.target);
  const [seen, setSeen] = useState(row.target);
  // The row changed from outside (an undo, a re-import): show it.
  if (seen !== row.target) {
    setSeen(row.target);
    setDraft(row.target);
  }
  const commit = () => {
    if (draft.trim() !== row.target) onCommit(draft);
  };
  return (
    <Input
      dir="ltr"
      inputSize="sm"
      wrapperClassName="w-28 min-w-0"
      value={draft}
      aria-label={label}
      placeholder={DASH}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
    />
  );
}

export interface EolRowsTableProps {
  rows: readonly EolRow[];
  /** Can edit the target version (otherwise it is shown as text). */
  canWrite: boolean;
  onSetTarget?: (index: number, target: string) => void;
}

/**
 * The rows of the combined End-of-Life finding as the PDF appendix prints them (component, current version, recommended version, EOL date, resources).
 * Wiz does not supply a recommended version for every component (never for packages): the cell is editable, and a filter shows what is still missing.
 */
export function EolRowsTable({
  rows,
  canWrite,
  onSetTarget,
}: EolRowsTableProps) {
  const { t, n } = useI18n();
  const [onlyMissing, setOnlyMissing] = useState(false);
  const missing = rows.filter((r) => !r.target).length;
  const shown = rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => !onlyMissing || !r.target);
  return (
    <section
      className="mt-4 flex flex-col gap-3"
      data-testid="eol-rows"
      aria-labelledby="eol-rows-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="eol-rows-title" className="text-md font-semibold text-heading">
          {t("scr.report-findings.eol.title", { count: n(rows.length) })}
        </h3>
        <Checkbox
          checked={onlyMissing}
          onCheckedChange={(c) => setOnlyMissing(!!c)}
          label={t("scr.report-findings.eol.onlyMissing", {
            count: n(missing),
          })}
        />
      </div>
      <p className="text-sm text-muted">
        {t("scr.report-findings.eol.hint", { appendix: EOL_APPENDIX_LABEL })}
      </p>
      <div className="max-h-[28rem] overflow-auto rounded-md border border-hairline bg-surface">
        <table className="w-full border-collapse text-start text-sm">
          <thead className="sticky top-0 bg-sunken text-muted">
            <tr>
              <th className="px-2 py-2 text-start font-semibold">
                {t("scr.report-findings.eol.colComponent")}
              </th>
              <th className="px-2 py-2 text-start font-semibold">
                {t("scr.report-findings.eol.colCurrent")}
              </th>
              <th className="px-2 py-2 text-start font-semibold">
                {t("scr.report-findings.eol.colTarget")}
              </th>
              <th className="px-2 py-2 text-start font-semibold">
                {t("scr.report-findings.eol.colDate")}
              </th>
              <th className="px-2 py-2 text-start font-semibold">
                {t("scr.report-findings.eol.colResources")}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ r, i }) => (
              <tr
                key={`${r.component}|${r.version}|${i}`}
                className="border-t border-hairline align-top"
              >
                <td className="px-2 py-2">
                  <bdi dir="auto" className="font-medium text-heading">
                    {r.component}
                  </bdi>
                  {r.note ? (
                    <div dir="auto" className="text-xs text-muted">
                      {r.note}
                    </div>
                  ) : null}
                </td>
                <td dir="ltr" className="px-2 py-2 font-mono">
                  {r.version || DASH}
                </td>
                <td className="px-2 py-2">
                  {canWrite && onSetTarget ? (
                    <TargetCell
                      row={r}
                      label={t("scr.report-findings.eol.targetLabel", {
                        name: rowLabel(r),
                      })}
                      onCommit={(v) => onSetTarget(i, v)}
                    />
                  ) : (
                    <span dir="ltr" className="font-mono">
                      {r.target || DASH}
                    </span>
                  )}
                </td>
                <td dir="ltr" className="px-2 py-2 font-mono whitespace-nowrap">
                  {r.eolDate || DASH}
                </td>
                <td className="px-2 py-2 tabular-nums">
                  {r.resources.length ? n(r.resources.length) : DASH}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
