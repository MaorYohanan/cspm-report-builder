import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DuplicateDetection, DuplicatePair } from '../../../api/domain';
import { aiIssue, type AiIssue } from '../../../api/serverErrors';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner, EmptyState, IdPill, LoadingSpinner, SeverityBadge } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Dialog } from '../../../kit/overlays';
import { indexById, matchPair } from '../../../lib/report/duplicates';
import { isSeverity } from '../../../lib/report/legacy';
import { priorityLabel } from '../../../lib/priority';
import type { Severity } from '../../../mocks';
import type { WorkFinding } from './model';

/** Runs one detection (the report ports' `duplicates.detect`, wrapped by `useDuplicateActions`). */
export type DetectFn = (opts: { confirmed?: boolean; signal?: AbortSignal }) => Promise<DuplicateDetection>;

export interface DuplicatesDialogProps {
  /** The working report as it is NOW: pairs are matched against it (id AND title), never trusted blindly. */
  findings: readonly WorkFinding[];
  detect: DetectFn;
  /** false (viewer): the pairs can be read and skipped, not merged. */
  canMerge?: boolean;
  /** Called with the pairs of every finished detection (the readiness count). */
  onResult?: (pairs: readonly DuplicatePair[]) => void;
  /** Delete `dropId` and keep `keepId`: the caller removes it from the report and records the merge in product memory. */
  onKeep: (keepId: string, dropId: string) => void;
  onClose: () => void;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'confirm'; categories: ReadonlyArray<{ category: string; count: number }> }
  | { kind: 'error'; issue: AiIssue }
  | { kind: 'ready'; pairs: readonly DuplicatePair[]; warnings: readonly string[]; reason: 'noSnapshot' | 'tooFewFindings' | null };

/** What one side of a pair shows: the live finding when the pair still matches the report, else the SAVED finding the server compared. */
interface Side {
  id: string;
  title: string;
  severity: Severity | null;
  category: string;
  owner: string;
  priority: string;
  resources: number | null;
  description: string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const sideOfFinding = (f: WorkFinding): Side => ({ id: f.id, title: f.title, severity: f.severity, category: f.category, owner: f.owner, priority: f.priority, resources: f.resourceCount, description: f.description });
const sideOfSaved = (rec: Record<string, unknown>, id: string): Side => ({
  id,
  title: str(rec.title),
  severity: isSeverity(str(rec.severity)) ? (str(rec.severity) as Severity) : null,
  category: str(rec.category),
  owner: str(rec.owner),
  priority: str(rec.priority),
  resources: Array.isArray(rec._resources) ? rec._resources.length : null,
  description: str(rec.description),
});

const ERROR_COPY: Partial<Record<AiIssue, MessageKey>> = {
  notConfigured: 'scr.report-live-f.dup.error.notConfigured',
  upstream: 'scr.report-live-f.dup.error.upstream',
  invalid: 'scr.report-live-f.dup.error.invalid',
  notFound: 'scr.report-live-f.dup.error.notFound',
  forbidden: 'scr.report-live-f.dup.error.forbidden',
  rateLimit: 'scr.report-live-f.dup.error.rateLimit',
  network: 'scr.report-live-f.dup.error.network',
};

/**
 * Duplicate detection (legacy duplicates.js). The server reads the SAVED snapshot of the product (so unsaved edits are invisible),
 * may ask to confirm a large product (more than 150 findings in a category), and answers pairs plus warnings. Loading, the
 * confirmation step, the error copy per failure (501 no AI key, 502 service error, 400 ...), the empty answer with the 85% threshold
 * note, then a side-by-side comparison per pair: Keep A / Keep B / Skip.
 * A pair is acted on only while BOTH findings still exist in the report with their saved titles; otherwise it is shown as STALE
 * (the legacy dialog matched by id alone and deleted whatever sat behind the id). Viewers can read and skip, not merge.
 */
export function DuplicatesDialog({ findings, detect, canMerge = true, onResult, onKeep, onClose }: DuplicatesDialogProps) {
  const { t, n, lang } = useI18n();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [request, setRequest] = useState({ confirmed: false, nonce: 0 });
  const [handled, setHandled] = useState<ReadonlySet<number>>(new Set());
  const firstRef = useRef<HTMLButtonElement>(null);
  const detectRef = useRef(detect);
  const resultRef = useRef(onResult);
  useEffect(() => {
    detectRef.current = detect;
    resultRef.current = onResult;
  });

  useEffect(() => {
    const ac = new AbortController();
    detectRef
      .current({ confirmed: request.confirmed, signal: ac.signal })
      .then((d) => {
        if (ac.signal.aborted) return;
        if (d.kind === 'confirm') {
          setPhase({ kind: 'confirm', categories: d.categoriesOverLimit });
          return;
        }
        setHandled(new Set());
        setPhase({ kind: 'ready', pairs: d.pairs, warnings: d.warnings, reason: d.reason });
        resultRef.current?.(d.pairs);
      })
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        const issue = aiIssue(e);
        if (issue !== 'aborted') setPhase({ kind: 'error', issue });
      });
    return () => ac.abort();
  }, [request]);

  const byId = useMemo(() => indexById(findings), [findings]);
  const run = (confirmed: boolean) => {
    setPhase({ kind: 'loading' });
    setRequest((r) => ({ confirmed, nonce: r.nonce + 1 }));
  };

  let body: ReactNode;
  if (phase.kind === 'confirm') {
    body = (
      <div className="flex flex-col gap-4 pb-2" data-testid="dup-confirm">
        <Banner tone="warning" title={t('scr.report-findings.dup.large.title')}>
          {t('scr.report-findings.dup.large.body')} {t('scr.report-live-f.dup.large.limit')}
        </Banner>
        <ul className="flex flex-col gap-1 text-md text-ink">
          {phase.categories.map((c) => (
            <li key={c.category}>
              <bdi dir="ltr" className="font-mono">
                {c.category}
              </bdi>
              : {t('scr.report-findings.dup.large.count', { count: n(c.count) })}
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Button ref={firstRef} variant="primary" onClick={() => run(true)}>
            {t('scr.report-findings.dup.large.continue')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    );
  } else if (phase.kind === 'loading') {
    body = (
      <div role="status" aria-busy="true" className="flex items-center gap-3 py-8" data-testid="dup-loading">
        <LoadingSpinner size={20} label={t('scr.report-findings.dup.loading')} />
        <span className="text-md text-ink">{t('scr.report-findings.dup.loading')}</span>
      </div>
    );
  } else if (phase.kind === 'error') {
    const copy = ERROR_COPY[phase.issue] ?? 'scr.report-findings.dup.error.body';
    body = (
      <div className="flex flex-col gap-4 pb-2" data-testid="dup-error">
        <Banner tone="danger" title={t('scr.report-findings.dup.error.title')}>
          {t(copy)}
        </Banner>
        <div className="flex gap-2">
          {/* A missing AI key or a forbidden call does not heal by retrying; everything else might. */}
          {phase.issue !== 'notConfigured' && phase.issue !== 'forbidden' && (
            <Button ref={firstRef} variant="primary" onClick={() => run(request.confirmed)}>
              {t('scr.state.retry')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      </div>
    );
  } else {
    const { pairs, warnings, reason } = phase;
    const pending = pairs.map((_, i) => i).filter((i) => !handled.has(i));
    const index = pending[0];
    const pair = index === undefined ? undefined : pairs[index];
    const match = pair ? matchPair(pair, byId) : null;
    const sides: [Side, Side] | null = !pair || !match ? null : match.status === 'live' ? [sideOfFinding(match.a), sideOfFinding(match.b)] : [sideOfSaved(pair.a, pair.idA), sideOfSaved(pair.b, pair.idB)];
    const done = () => index !== undefined && setHandled(new Set([...handled, index]));

    const rows: Array<{ key: string; label: string; value: (s: Side) => string; node?: (s: Side) => ReactNode; multiline?: boolean }> = [
      { key: 'title', label: t('scr.report-findings.dup.title'), value: (s) => s.title },
      { key: 'severity', label: t('findings.col.severity'), value: (s) => s.severity ?? '', node: (s) => (s.severity ? <SeverityBadge severity={s.severity} /> : '—') },
      { key: 'category', label: t('scr.report-findings.dup.category'), value: (s) => s.category },
      { key: 'owner', label: t('findings.col.owner'), value: (s) => s.owner },
      { key: 'priority', label: t('scr.report-findings.col.priority'), value: (s) => s.priority, node: (s) => priorityLabel(s.priority, lang) || '—' },
      { key: 'resources', label: t('scr.report-findings.dup.resources'), value: (s) => (s.resources === null ? '' : String(s.resources)), node: (s) => (s.resources === null ? '—' : n(s.resources)) },
      { key: 'description', label: t('findings.detail.description'), value: (s) => s.description, multiline: true },
    ];

    body = (
      <div className="flex flex-col gap-4 pb-4">
        <div data-testid="dup-saved-only">
          <Banner tone="info">{t('scr.report-findings.dup.savedOnly')}</Banner>
        </div>
        {warnings.length > 0 && (
          <Banner tone="warning" title={t('scr.report-findings.dup.warnings')}>
            <ul className="mt-1 list-disc ps-5" data-testid="dup-warnings">
              {warnings.map((w, i) => (
                <li key={`${i}-${w}`}>{w}</li>
              ))}
            </ul>
          </Banner>
        )}
        {!sides || !pair || !match ? (
          pairs.length === 0 ? (
            <EmptyState
              icon="check-circle"
              title={t('scr.report-live-f.dup.empty.title')}
              hint={reason === 'noSnapshot' ? t('scr.report-findings.menu.duplicatesBlocked.noSnapshot') : reason === 'tooFewFindings' ? t('scr.report-findings.menu.duplicatesBlocked.tooFew') : t('scr.report-live-f.dup.empty.body')}
              actions={
                <Button ref={firstRef} variant="primary" onClick={onClose}>
                  {t('common.close')}
                </Button>
              }
            />
          ) : (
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
          )
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="flex flex-wrap items-center gap-2">
                <Badge tone="warning" icon="alert-triangle">
                  {t('scr.report-findings.dup.similarity', { pct: n(pair.similarity, { style: 'percent', maximumFractionDigits: 0 }) })}
                </Badge>
                {match.status === 'stale' && (
                  <span data-testid="dup-stale-badge">
                    <Badge tone="danger">{t('scr.report-live-f.dup.stale.badge')}</Badge>
                  </span>
                )}
              </span>
              <span className="text-sm text-muted tabular-nums">{t('scr.report-findings.dup.progress', { current: n(Math.min(pairs.length, handled.size + 1)), total: n(pairs.length) })}</span>
            </div>
            {match.status === 'stale' && (
              <div data-testid="dup-stale">
                <Banner tone="warning" title={t('scr.report-live-f.dup.stale.title')}>
                  {t('scr.report-live-f.dup.stale.body')}
                </Banner>
              </div>
            )}
            <div className="grid grid-cols-[96px_minmax(0,1fr)_minmax(0,1fr)] overflow-hidden rounded-md border border-hairline text-md">
              <div className="bg-sunken" />
              {sides.map((s, i) => (
                <div key={i} className="flex flex-col gap-1 border-s border-hairline bg-sunken px-3 py-2">
                  <span className="text-xs font-semibold text-muted">{i === 0 ? 'A' : 'B'}</span>
                  <IdPill>{s.id}</IdPill>
                </div>
              ))}
              {rows.map((r) => {
                const differs = r.value(sides[0]) !== r.value(sides[1]);
                return (
                  <div key={r.key} className="contents">
                    <div className="border-t border-hairline bg-sunken px-3 py-2 text-sm font-semibold text-muted">{r.label}</div>
                    {sides.map((s, i) => (
                      <div key={i} className={`min-w-0 border-s border-t border-hairline px-3 py-2 ${differs ? 'bg-warning-tint' : ''}`}>
                        <bdi dir="auto" className={r.multiline ? 'line-clamp-3 block' : 'block'}>
                          {r.node ? r.node(s) : r.value(s)}
                        </bdi>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
            {match.status === 'live' && !canMerge && (
              <p className="text-sm text-muted" data-testid="dup-readonly">
                {t('scr.report-live-f.dup.readOnly')}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {match.status === 'live' && (
                <>
                  <Button
                    ref={firstRef}
                    variant="primary"
                    disabled={!canMerge}
                    onClick={() => {
                      onKeep(match.a.id, match.b.id);
                      done();
                    }}
                  >
                    {t('scr.report-findings.dup.keepA')}
                  </Button>
                  <Button
                    variant="primary"
                    disabled={!canMerge}
                    onClick={() => {
                      onKeep(match.b.id, match.a.id);
                      done();
                    }}
                  >
                    {t('scr.report-findings.dup.keepB')}
                  </Button>
                </>
              )}
              <Button ref={match.status === 'stale' ? firstRef : undefined} variant="secondary" onClick={done}>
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
