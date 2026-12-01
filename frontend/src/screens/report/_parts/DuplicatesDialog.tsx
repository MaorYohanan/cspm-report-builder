import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { priorityLabel } from '../../../lib/priority';
import { Badge, Banner, EmptyState, IdPill, LoadingSpinner, SeverityBadge } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Dialog } from '../../../kit/overlays';
import type { DuplicatePair } from '../../../mocks/ext-report-core';
import type { MockFlags } from './mockFlags';
import type { WorkFinding } from './model';

export interface DuplicatesDialogProps {
  pairs: readonly DuplicatePair[];
  findings: readonly WorkFinding[];
  /** Mock scenario (large product / failure / warnings), see `mockFlags.ts`. */
  scenario?: MockFlags['dups'];
  onKeep: (keepId: string, dropId: string) => void;
  onClose: () => void;
}

type DupPhase = 'confirm' | 'loading' | 'error' | 'ready';

/** Mock numbers of the "large product" confirmation (legacy `categoriesOverLimit`). */
const LARGE_CATEGORIES: ReadonlyArray<{ category: string; count: number }> = [
  { category: 'CSPM', count: 3400 },
  { category: 'VULN', count: 2100 },
];

/**
 * Duplicate detection. Legacy flow (duplicates.js 64-177): the server reads the SAVED snapshot (so unsaved edits are
 * invisible), may ask to confirm a large product, shows loading and errors, and lists warnings above the pairs. Then a
 * side-by-side comparison: similarity badge, differing rows highlighted, Keep A / Keep B / Skip.
 */
export function DuplicatesDialog({ pairs, findings, scenario = 'normal', onKeep, onClose }: DuplicatesDialogProps) {
  const { t, n, lang } = useI18n();
  const [phase, setPhase] = useState<DupPhase>(scenario === 'large' ? 'confirm' : 'loading');
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const byId = useMemo(() => new Map(findings.map((f) => [f.id, f])), [findings]);
  const live = pairs.filter((p) => byId.has(p.a) && byId.has(p.b) && !skipped.has(`${p.a}|${p.b}`));
  const total = pairs.length;
  const pair = live[Math.min(index, live.length - 1)];
  const a = pair ? byId.get(pair.a) : undefined;
  const b = pair ? byId.get(pair.b) : undefined;
  const firstRef = useRef<HTMLButtonElement>(null);
  const warnings = scenario === 'warn' ? [t('scr.report-findings.dup.warning')] : [];

  useEffect(() => {
    if (phase !== 'loading') return;
    const id = window.setTimeout(() => setPhase(scenario === 'error' ? 'error' : 'ready'), 450);
    return () => window.clearTimeout(id);
  }, [phase, attempt, scenario]);

  const rows: Array<{ key: string; label: string; value: (f: WorkFinding) => string; node?: (f: WorkFinding) => ReactNode }> = [
    { key: 'title', label: t('scr.report-findings.dup.title'), value: (f) => f.title },
    { key: 'severity', label: t('findings.col.severity'), value: (f) => f.severity, node: (f) => <SeverityBadge severity={f.severity} /> },
    { key: 'category', label: t('scr.report-findings.dup.category'), value: (f) => f.category },
    { key: 'owner', label: t('findings.col.owner'), value: (f) => f.owner },
    { key: 'priority', label: t('scr.report-findings.col.priority'), value: (f) => f.priority, node: (f) => priorityLabel(f.priority, lang) || '—' },
    { key: 'resources', label: t('scr.report-findings.dup.resources'), value: (f) => String(f.resourceCount), node: (f) => n(f.resourceCount) },
    { key: 'description', label: t('findings.detail.description'), value: (f) => f.description },
  ];

  const next = () => setIndex((i) => Math.max(0, Math.min(i, live.length - 2)));

  let body: ReactNode;
  if (phase === 'confirm') {
    body = (
      <div className="flex flex-col gap-4 pb-2" data-testid="dup-confirm">
        <Banner tone="warning" title={t('scr.report-findings.dup.large.title')}>
          {t('scr.report-findings.dup.large.body')}
        </Banner>
        <ul className="flex flex-col gap-1 text-md text-ink">
          {LARGE_CATEGORIES.map((c) => (
            <li key={c.category}>
              <bdi dir="ltr" className="font-mono">
                {c.category}
              </bdi>
              : {t('scr.report-findings.dup.large.count', { count: n(c.count) })}
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Button ref={firstRef} variant="primary" onClick={() => setPhase('loading')}>
            {t('scr.report-findings.dup.large.continue')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    );
  } else if (phase === 'loading') {
    body = (
      <div role="status" aria-busy="true" className="flex items-center gap-3 py-8" data-testid="dup-loading">
        <LoadingSpinner size={20} label={t('scr.report-findings.dup.loading')} />
        <span className="text-md text-ink">{t('scr.report-findings.dup.loading')}</span>
      </div>
    );
  } else if (phase === 'error') {
    body = (
      <div className="flex flex-col gap-4 pb-2" data-testid="dup-error">
        <Banner tone="danger" title={t('scr.report-findings.dup.error.title')}>
          {t('scr.report-findings.dup.error.body')}
        </Banner>
        <div className="flex gap-2">
          <Button
            ref={firstRef}
            variant="primary"
            onClick={() => {
              setAttempt((x) => x + 1);
              setPhase('loading');
            }}
          >
            {t('scr.state.retry')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-4 pb-4">
        <div data-testid="dup-saved-only">
          <Banner tone="info">{t('scr.report-findings.dup.savedOnly')}</Banner>
        </div>
        {warnings.length > 0 && (
          <Banner tone="warning" title={t('scr.report-findings.dup.warnings')}>
            <ul className="mt-1 list-disc ps-5" data-testid="dup-warnings">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Banner>
        )}
        {!a || !b || !pair ? (
          <EmptyState
            icon="check-circle"
            title={t('scr.report-findings.dup.none')}
            hint={t('scr.report-findings.dup.noneHint')}
            actions={
              <Button ref={firstRef} variant="primary" onClick={onClose}>
                {t('scr.report-findings.dup.done')}
              </Button>
            }
          />
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <Badge tone="warning" icon="alert-triangle">
                {t('scr.report-findings.dup.similarity', { pct: n(pair.similarity, { style: 'percent', maximumFractionDigits: 0 }) })}
              </Badge>
              <span className="text-sm text-muted tabular-nums">{t('scr.report-findings.dup.progress', { current: n(total - live.length + 1), total: n(total) })}</span>
            </div>
            <div className="grid grid-cols-[96px_minmax(0,1fr)_minmax(0,1fr)] overflow-hidden rounded-md border border-hairline text-md">
              <div className="bg-sunken" />
              {[a, b].map((f, i) => (
                <div key={f.id} className="flex flex-col gap-1 border-s border-hairline bg-sunken px-3 py-2">
                  <span className="text-xs font-semibold text-muted">{i === 0 ? 'A' : 'B'}</span>
                  <IdPill>{f.id}</IdPill>
                </div>
              ))}
              {rows.map((r) => {
                const differs = r.value(a) !== r.value(b);
                return (
                  <div key={r.key} className="contents">
                    <div className="border-t border-hairline bg-sunken px-3 py-2 text-sm font-semibold text-muted">{r.label}</div>
                    {[a, b].map((f) => (
                      <div key={f.id} className={`min-w-0 border-s border-t border-hairline px-3 py-2 ${differs ? 'bg-warning-tint' : ''}`}>
                        <bdi dir="auto" className={r.key === 'description' ? 'line-clamp-3 block' : 'block'}>
                          {r.node ? r.node(f) : r.value(f)}
                        </bdi>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                ref={firstRef}
                variant="primary"
                onClick={() => {
                  onKeep(a.id, b.id);
                  next();
                }}
              >
                {t('scr.report-findings.dup.keepA')}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  onKeep(b.id, a.id);
                  next();
                }}
              >
                {t('scr.report-findings.dup.keepB')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setSkipped(new Set([...skipped, `${pair.a}|${pair.b}`]));
                  next();
                }}
              >
                {t('scr.report-findings.dup.skip')}
              </Button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('scr.report-findings.dup.dialogTitle')} description={t('scr.report-findings.dup.dialogHint')} size="lg" initialFocusRef={firstRef}>
      {body}
    </Dialog>
  );
}
