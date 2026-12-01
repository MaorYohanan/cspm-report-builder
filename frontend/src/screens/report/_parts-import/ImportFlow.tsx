import { useState } from 'react';
import { useI18n } from '../../../i18n';
import { Badge, Card, ProgressBar, SeverityBadge } from '../../../kit/data';
import { Button, Checkbox } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { Dialog } from '../../../kit/overlays';
import { useAiSettings } from '../../../lib/aiSettings';
import { cx } from '../../../kit/shared/cx';
import type { WizRow } from '../../../mocks/ext-import-export';
import { Glyph } from './shared/icons';
import type { EnrichState, MemoryReport, TemplateOffer } from './useImportFlow';

interface TemplateOfferDialogProps {
  offer: TemplateOffer | null;
  onApply: (rows: readonly WizRow[], templatesApplied: number) => void;
  onCancel: () => void;
}

/**
 * Smart-template offer: the planned templates with a per-finding yes/no and a preview of the rewritten text.
 * Imports with the chosen templates, without any template, or cancels (nothing is imported on cancel).
 */
export function TemplateOfferDialog({ offer, onApply, onCancel }: TemplateOfferDialogProps) {
  if (!offer) return null;
  return <OfferBody key={offer.rows.map((r) => r.id).join('|')} offer={offer} onApply={onApply} onCancel={onCancel} />;
}

function OfferBody({ offer, onApply, onCancel }: { offer: TemplateOffer; onApply: TemplateOfferDialogProps['onApply']; onCancel: () => void }) {
  const { t, tp, n } = useI18n();
  const [apply, setApply] = useState<ReadonlySet<string>>(() => new Set(offer.planned.map((p) => p.row.id)));
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(offer.planned[0] ? [offer.planned[0].row.id] : []));
  const toggle = (set: ReadonlySet<string>, id: string, on: boolean) => (on ? new Set([...set, id]) : new Set([...set].filter((x) => x !== id)));

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onCancel()}
      size="lg"
      title={t('scr.report-wiz-import.tpl.title')}
      description={tp('scr.report-wiz-import.tpl.description', offer.planned.length, { total: n(offer.rows.length) })}
      footer={
        <>
          <Button variant="primary" onClick={() => onApply(offer.rows, apply.size)}>
            {apply.size > 0 ? tp('scr.report-wiz-import.tpl.applyImport', apply.size) : t('scr.report-wiz-import.tpl.importPlain')}
          </Button>
          {apply.size > 0 && <Button onClick={() => onApply(offer.rows, 0)}>{t('scr.report-wiz-import.tpl.skip')}</Button>}
          <Button variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-2 pb-2">
        {offer.planned.map(({ row, template }) => {
          const expanded = open.has(row.id);
          return (
            <li key={row.id} className="rounded-md border border-hairline bg-surface">
              <div className="flex items-start gap-3 px-3 py-2.5">
                <Checkbox
                  aria-label={t('scr.report-wiz-import.tpl.apply', { title: row.title })}
                  checked={apply.has(row.id)}
                  onCheckedChange={(on) => setApply((s) => toggle(s, row.id, on))}
                />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={row.severity} />
                    <bdi dir="ltr" className="min-w-0 text-md font-medium text-ink">
                      {row.title}
                    </bdi>
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-xs text-muted">
                    <Glyph name="layers" size={13} />
                    {t('scr.report-wiz-import.tpl.uses')}
                    <span className="mono-pill">
                      <bdi dir="ltr">{template.name}</bdi>
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen((s) => toggle(s, row.id, !expanded))}
                  className="rounded-md px-2 py-1 text-sm font-medium text-accent hover:bg-hover"
                >
                  {expanded ? t('scr.report-wiz-import.tpl.hidePreview') : t('scr.report-wiz-import.tpl.preview')}
                </button>
              </div>
              {expanded && (
                <div className="grid grid-cols-2 gap-3 border-t border-hairline bg-sunken px-3 py-3 text-sm">
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted">{t('scr.report-wiz-import.tpl.before')}</p>
                    <p className="text-ink" dir="ltr" lang="en">
                      {row.title}
                    </p>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted">{apply.has(row.id) ? t('scr.report-wiz-import.tpl.after') : t('scr.report-wiz-import.tpl.afterOff')}</p>
                    <p className={cx(apply.has(row.id) ? 'text-ink' : 'text-dimmed line-through')} dir="auto">
                      {template.rewrite}
                    </p>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

/**
 * Floating AI-enrichment card (bottom corner, polite live region, never blocks the page). Enrichment is OPT-IN: after an
 * import the card only offers it, and says plainly that the finding text is sent to Gemini; nothing runs until the user
 * presses the button. With AI switched off on the server (no key, `ai_enabled: false`) the button is disabled with the reason.
 */
export function EnrichmentCard({ state, onStart, onClose }: { state: EnrichState | null; onStart: () => void; onClose: () => void }) {
  const { t, n } = useI18n();
  const { aiEnabled, model } = useAiSettings();
  if (!state) return null;
  const finished = state.phase === 'finished';
  return (
    <div className="fixed start-[calc(var(--sidebar-w)+24px)] bottom-6 z-toast w-80 rounded-lg border border-hairline bg-raised p-4 shadow-3" data-testid="enrich-card">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={cx('mt-0.5 grid size-8 shrink-0 place-items-center rounded-pill', finished ? 'bg-success-tint text-success' : 'bg-accent-tint text-accent')}>
          {finished ? <Icon name="check-circle" width={18} height={18} /> : <Glyph name="refresh" size={16} className={state.phase === 'running' ? 'animate-spin' : undefined} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-md font-semibold text-heading">{t('scr.report-wiz-import.enrich.title')}</p>
          <p role="status" aria-live="polite" className="text-sm text-muted">
            {state.phase === 'offer'
              ? t('scr.report-wiz-import.enrich.offer', { count: n(state.total) })
              : finished
                ? t('scr.report-wiz-import.enrich.done', { count: n(state.total) })
                : t('scr.report-wiz-import.enrich.progress', { done: n(state.done), total: n(state.total) })}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={t('scr.report-wiz-import.enrich.dismiss')} className="-m-1 grid size-7 shrink-0 place-items-center rounded-sm text-muted hover:bg-hover hover:text-heading">
          <Icon name="x" width={16} height={16} />
        </button>
      </div>
      {state.phase === 'offer' ? (
        <>
          <p className="mt-3 text-xs text-muted" data-testid="enrich-consent">
            {aiEnabled ? t('scr.report-wiz-import.enrich.consent', { model }) : t('scr.report-wiz-import.enrich.off')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={!aiEnabled} onClick={onStart}>
              {t('scr.report-wiz-import.enrich.start')}
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose}>
              {t('scr.report-wiz-import.enrich.notNow')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <ProgressBar className="mt-3" value={state.done} max={state.total} label={t('scr.report-wiz-import.enrich.title')} tone={finished ? 'success' : 'accent'} />
          <p className="mt-2 text-xs text-muted">{t('scr.report-wiz-import.enrich.note')}</p>
        </>
      )}
    </div>
  );
}

/** Result of the product-memory carry-forward of the last import. */
export function MemoryPanel({ report }: { report: MemoryReport | null }) {
  const { t, n } = useI18n();
  if (!report) return null;
  const { matched, loose, unmatched } = report.result;
  const cells: Array<{ key: string; value: number; label: string; tone: 'success' | 'warning' | 'neutral' }> = [
    { key: 'matched', value: matched, label: t('scr.report-wiz-import.memory.matched'), tone: 'success' },
    { key: 'loose', value: loose, label: t('scr.report-wiz-import.memory.loose'), tone: 'warning' },
    { key: 'unmatched', value: unmatched, label: t('scr.report-wiz-import.memory.unmatched'), tone: 'neutral' },
  ];
  return (
    <Card headingLevel={2}
      title={t('scr.report-wiz-import.memory.title')}
      subtitle={t('scr.report-wiz-import.memory.subtitle', { count: n(report.total) })}
      actions={
        <AppLink to="/mock/governance/memory" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          {t('scr.report-wiz-import.memory.open')}
          <Icon name="chevron" directional width={14} height={14} />
        </AppLink>
      }
    >
      <dl className="grid grid-cols-3 gap-3" data-testid="memory-panel">
        {cells.map((c) => (
          <div key={c.key} className="rounded-md border border-hairline bg-sunken px-4 py-3">
            <dt className="flex items-center gap-2 text-sm text-muted">
              <Badge tone={c.tone} dot>
                {c.label}
              </Badge>
            </dt>
            <dd className="mt-1 text-3xl font-bold text-heading tabular-nums">{n(c.value)}</dd>
          </div>
        ))}
      </dl>
      {(loose > 0 || unmatched > 0) && <p className="mt-3 text-sm text-muted">{t('scr.report-wiz-import.memory.next', { loose: n(loose), unmatched: n(unmatched) })}</p>}
      {report.staleSkipped && (
        <p className="mt-2 text-sm text-warning" data-testid="memory-stale-guard">
          {t('scr.report-wiz-import.memory.staleGuard')}
        </p>
      )}
    </Card>
  );
}
