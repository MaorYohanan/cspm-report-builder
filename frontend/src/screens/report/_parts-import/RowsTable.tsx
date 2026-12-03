import { useMemo } from 'react';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, SeverityBadge } from '../../../kit/data';
import { Button, Checkbox } from '../../../kit/forms';
import { canIgnoreInWiz } from '../../../lib/wiz/rowView';
import type { WizDetail } from '../../../lib/wiz/types';
import { useSelectable, useWiz } from './ctx';
import { asRowView, type WizRowLike } from './legacyBridge';
import { KNOWN_RESULTS, statusText } from './rowText';
import { Glyph } from './shared/icons';

interface RowsTableProps {
  /** Derived rows. (The bulk screen still passes fixture rows until package S2 rewrites it: `legacyBridge.ts` maps them.) */
  rows: readonly WizRowLike[];
  selected: ReadonlySet<string>;
  onSelectedChange: (next: ReadonlySet<string>) => void;
  ariaLabel: string;
  className?: string;
  /** By-id rows are imported as Wiz returns them: no rule or built-in filter applies, so nothing is flagged or blocked. */
  byId?: boolean;
}

/** One type-specific fact of a row ("CVSS 9.8", "Exploit: yes"): the label comes from the key, booleans from yes / no. */
export function DetailLine({ details, ruleId }: { details: readonly WizDetail[]; ruleId: string }) {
  const { t } = useI18n();
  const text = (d: WizDetail): string => {
    if (d.key === 'exploit' || d.key === 'fix') return t(d.value === 'yes' ? 'scr.report-wiz-import.detail.yes' : 'scr.report-wiz-import.detail.no');
    if (d.key === 'remediation') return t(`scr.report-wiz-import.detail.remediation.${d.value}` as MessageKey);
    if (d.key === 'result') return KNOWN_RESULTS.includes(d.value) ? t(`scr.report-wiz-import.result.${d.value}` as MessageKey) : d.value;
    return d.value;
  };
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted" data-testid="row-details">
      <span>
        {t('scr.report-wiz-import.detail.ruleId')}: <bdi dir="ltr" className="font-mono">{ruleId}</bdi>
      </span>
      {details.map((d) => (
        <span key={d.key}>
          {t(`scr.report-wiz-import.detail.${d.key}` as MessageKey)}: <bdi dir="ltr" className="font-mono">{text(d)}</bdi>
        </span>
      ))}
    </span>
  );
}

/**
 * Result rows of one Wiz query: select checkbox, severity, title with resource and a per-type detail line, status (CSPM:
 * result) and the per-row "ignore in Wiz" action. That action exists ONLY for query types whose registry entry has
 * `ignoreInWiz` (never networkExposures or malware): the capability is read from the registry, not hard-coded here.
 * A row the built-in filter or an active rule excludes is shown dimmed with the reason and cannot be picked.
 */
export function RowsTable({ rows: given, selected, onSelectedChange, ariaLabel, className, byId = false }: RowsTableProps) {
  const { t } = useI18n();
  const { canWrite, connected, imported, ignored, ignoreRow } = useWiz();
  const rows = useMemo(() => given.map(asRowView), [given]);
  const selectable = useSelectable({ byId });
  const pickable = rows.filter(selectable);
  const selectedHere = pickable.filter((r) => selected.has(r.id));
  const allOn = pickable.length > 0 && selectedHere.length === pickable.length;

  const toggleAll = (on: boolean) => {
    const next = new Set(selected);
    for (const r of pickable) {
      if (on) next.add(r.id);
      else next.delete(r.id);
    }
    onSelectedChange(next);
  };
  const toggleOne = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    onSelectedChange(next);
  };

  return (
    <div className={className}>
      <table className="w-full border-collapse text-md">
        <caption className="sr-only">{ariaLabel}</caption>
        <thead>
          <tr className="border-b border-hairline bg-sunken text-xs font-semibold text-muted">
            <th scope="col" className="w-11 px-3 py-2 text-start">
              <Checkbox
                aria-label={t('scr.report-wiz-import.rows.selectAll')}
                checked={allOn ? true : selectedHere.length > 0 ? 'indeterminate' : false}
                disabled={pickable.length === 0}
                onCheckedChange={toggleAll}
              />
            </th>
            <th scope="col" className="w-24 px-2 py-2 text-start">{t('scr.report-wiz-import.rows.col.severity')}</th>
            <th scope="col" className="px-2 py-2 text-start">{t('scr.report-wiz-import.rows.col.finding')}</th>
            <th scope="col" className="w-28 px-2 py-2 text-start">{t('scr.report-wiz-import.rows.col.status')}</th>
            <th scope="col" className="w-40 px-3 py-2 text-end">
              <span className="sr-only">{t('scr.report-wiz-import.rows.col.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isImported = imported.has(r.id);
            const isIgnored = ignored.has(r.id);
            const why = byId ? null : r.exclusion;
            const dim = isImported || isIgnored || why !== null;
            const canIgnore = canIgnoreInWiz(r.typeId);
            return (
              <tr key={r.id} data-row-id={r.id} data-excluded={why ?? undefined} className={dim ? 'border-b border-hairline bg-sunken text-dimmed last:border-b-0' : 'border-b border-hairline last:border-b-0 hover:bg-hover'}>
                <td className="px-3 py-2.5 align-middle">
                  <Checkbox aria-label={t('scr.report-wiz-import.rows.select', { title: r.title })} checked={selected.has(r.id)} disabled={dim} onCheckedChange={(on) => toggleOne(r.id, on)} />
                </td>
                <td className="px-2 py-2.5 align-middle">
                  <SeverityBadge severity={r.severity} />
                </td>
                <td className="min-w-0 px-2 py-2.5 align-middle">
                  <div className="flex flex-col">
                    <span className={dim ? 'line-clamp-2' : 'line-clamp-2 text-ink'}>
                      <bdi dir="ltr" lang="en">
                        {r.title}
                      </bdi>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                      {r.resource && (
                        <span className="mono-pill">
                          <bdi dir="ltr">{r.resource}</bdi>
                        </span>
                      )}
                      {r.subscription && (
                        <bdi dir="ltr" className="font-mono">
                          {r.subscription}
                        </bdi>
                      )}
                    </span>
                    <DetailLine details={r.details} ruleId={r.ruleId} />
                  </div>
                </td>
                <td className="px-2 py-2.5 align-middle">
                  {isImported ? (
                    <Badge tone="success" icon="check-circle">{t('scr.report-wiz-import.rows.imported')}</Badge>
                  ) : isIgnored ? (
                    <Badge tone="neutral" icon="ban">{t('scr.report-wiz-import.rows.ignored')}</Badge>
                  ) : why === 'builtin' ? (
                    <Badge tone="warning" icon="ban" title={t('scr.report-wiz-import.exclusion.builtinHint')}>{t('scr.report-wiz-import.exclusion.builtin')}</Badge>
                  ) : why === 'rule' ? (
                    <Badge tone="warning" icon="ban" title={t('scr.report-wiz-import.exclusion.ruleHint')}>{t('scr.report-wiz-import.exclusion.rule')}</Badge>
                  ) : (
                    <span className="text-sm text-muted">{statusText(t, r)}</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-end align-middle">
                  {canIgnore && !dim && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!canWrite || !connected}
                      iconStart={<Glyph name="eyeOff" size={14} />}
                      aria-label={t('scr.report-wiz-import.rows.ignoreAria', { title: r.title })}
                      onClick={() => void ignoreRow(r)}
                    >
                      {t('scr.report-wiz-import.rows.ignore')}
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
