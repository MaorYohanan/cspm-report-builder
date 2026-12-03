import { useEffect, useMemo, useRef, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { wizErrorMessageKey } from '../../../data/wiz';
import { useI18n } from '../../../i18n';
import { Badge, Banner, Card, CategoryBadge, EmptyState, Pagination, SeverityBadge, Skeleton } from '../../../kit/data';
import { Button, Field, Input } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { isWizIdFormat } from '../../../lib/wiz/idFormat';
import { WIZ_QUERY_TYPE_BY_ID, wizTypesFor } from '../../../lib/wiz/registry';
import { buildRowViews, canIgnoreInWiz, itemsOf } from '../../../lib/wiz/rowView';
import type { WizQueryTypeId, WizRowView } from '../../../lib/wiz/types';
import { WIZ_ID_EXAMPLES } from '../../../mocks/ext-import-export';
import { useWiz } from './ctx';
import { DetailLine } from './RowsTable';
import { statusText } from './rowText';
import { Glyph } from './shared/icons';

/** The route's own default page size (`pageSize`, max 500): the legacy page listed 5 per page. */
const PAGE_SIZE = 5;

/** The answer on screen: one page of one query type's matches. `page` is 1-based here (the route's is 0-based). */
interface Found {
  kind: 'found';
  typeId: WizQueryTypeId;
  rows: WizRowView[];
  total: number;
  page: number;
  /** The page size the SERVER used (it may differ from the one asked for). */
  pageSize: number;
  /** The text this answer was fetched for (the "matched as ..." line and the page links keep using it). */
  text: string;
}
type Result = Found | { kind: 'not-found' };

/**
 * Find findings by short id, UUID, native rule id or free text. A rule id matches MANY findings, so the result is a list the SERVER pages (5 per page: `page` /
 * `hasMore` of find-by-id) with an import button per row. The ID format is only a hint: the server also searches free text. This path imports exactly what Wiz
 * returns: no filter rule, no built-in filter and no duplicate merge apply (legacy behaviour), so no row is ever flagged and the rules gate does not apply.
 */
export function ByIdMode({ startNotFound = false }: { startNotFound?: boolean }) {
  const { t, n, lang } = useI18n();
  const wiz = useWiz();
  const live = useDataMode() === 'live';
  const [value, setValue] = useState(startNotFound ? '0f0f0f0f' : '');
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [waitMs, setWaitMs] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Result | null>(startNotFound ? { kind: 'not-found' } : null);
  const abort = useRef<AbortController | null>(null);
  const request = useRef(0);
  useEffect(() => () => abort.current?.abort(), []);

  const trimmed = value.trim();
  const missing = touched && trimmed === '';
  const looksLikeText = trimmed !== '' && !isWizIdFormat(trimmed);
  const scopeLabel = wiz.scope?.subscription.trim() || t('scr.report-wiz-import.bulk.run.allSubs');
  const canLookUp = wiz.connected && wiz.canWrite;

  /** Fetches one page (1-based) of `text`. */
  const fetchPage = async (text: string, page: number) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    request.current += 1;
    const mine = request.current;
    setLoading(true);
    setWaitMs(0);
    setError(null);
    try {
      const answer = await wiz.actions.findById(
        { id: text, scope: wiz.scope, page: page - 1, pageSize: PAGE_SIZE },
        { signal: controller.signal, onWait: (ms) => mine === request.current && setWaitMs(ms) },
      );
      if (mine !== request.current) return;
      if (answer.kind === 'not-found') {
        setResult({ kind: 'not-found' });
        return;
      }
      setResult({ kind: 'found', typeId: answer.queryType, rows: buildRowViews(itemsOf(answer.queryType, answer.nodes), { byId: true }), total: answer.total, page: answer.page + 1, pageSize: Math.max(1, answer.pageSize), text });
    } catch (e) {
      if (mine !== request.current || controller.signal.aborted) return;
      setError(e);
    } finally {
      if (mine === request.current) setLoading(false);
    }
  };

  const fetchById = () => {
    setTouched(true);
    if (trimmed === '') {
      setResult(null);
      return;
    }
    setResult(null);
    void fetchPage(trimmed, 1);
  };

  const rows: readonly WizRowView[] = result?.kind === 'found' ? result.rows : [];
  const total = result?.kind === 'found' ? result.total : 0;
  const pageSize = result?.kind === 'found' ? result.pageSize : PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const findByIdCount = useMemo(() => wizTypesFor('findById').length, []);
  const errorKey = error === null ? null : wizErrorMessageKey(error);

  const example = (label: string, v: string) => (
    <button
      type="button"
      onClick={() => {
        setValue(v);
        setTouched(false);
      }}
      className="rounded-sm text-accent hover:underline"
    >
      <bdi dir="ltr" className="font-mono text-xs">
        {label}
      </bdi>
    </button>
  );

  return (
    <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-6">
      <Card headingLevel={2} title={t('scr.report-wiz-import.byId.title')} subtitle={t('scr.report-wiz-import.byId.subtitle')}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            fetchById();
          }}
        >
          <Field
            label={t('scr.report-wiz-import.byId.label')}
            error={missing ? t('scr.report-wiz-import.byId.required') : undefined}
            hint={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {looksLikeText ? t('scr.report-wiz-import.byId.textHint') : t('scr.report-wiz-import.byId.examples')}
                {/* The examples are the demo fixture's own ids: only the mock offers them. */}
                {!live && !looksLikeText && example(WIZ_ID_EXAMPLES.short, WIZ_ID_EXAMPLES.short)}
                {!live && !looksLikeText && example(WIZ_ID_EXAMPLES.rule, WIZ_ID_EXAMPLES.rule)}
              </span>
            }
          >
            <Input
              dir="ltr"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t('scr.report-wiz-import.byId.placeholder')}
              invalid={missing}
              disabled={!wiz.connected}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              startAdornment={<Glyph name="code" size={16} />}
            />
          </Field>
          <p className="rounded-md bg-sunken px-3 py-2 text-sm text-muted">{t('scr.report-wiz-import.byId.scope', { scope: scopeLabel })}</p>
          <Banner tone="info" title={t('scr.report-wiz-import.byId.noFilterTitle')}>
            <span data-testid="byid-no-exclusion">{t('scr.report-wiz-import.byId.noFilterBody')}</span>
          </Banner>
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" loading={loading} disabled={!canLookUp} iconStart={<Icon name="search" width={16} height={16} />}>
              {t('scr.report-wiz-import.byId.fetch')}
            </Button>
            <span className="text-xs text-muted">{t('scr.report-wiz-import.byId.types', { count: n(findByIdCount) })}</span>
          </div>
          {!wiz.canWrite && <p className="text-xs text-muted">{t('scr.report-wiz-import.viewerNote')}</p>}
        </form>
      </Card>

      <div aria-live="polite" className="min-w-0">
        {loading && (
          <Card headingLevel={2} title={t('scr.report-wiz-import.byId.loading')} subtitle={waitMs > 0 ? t('scr.report-wiz-a.query.waiting', { seconds: n(Math.ceil(waitMs / 1000)) }) : undefined}>
            <div data-testid="byid-loading" className="flex flex-col gap-3" role="status" aria-busy="true">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-28 w-full" />
            </div>
          </Card>
        )}
        {!loading && error !== null && (
          <Card>
            <div data-testid="byid-error">
              <EmptyState
                compact
                icon="alert-triangle"
                title={t('scr.report-wiz-import.byId.errorTitle')}
                hint={errorKey ? t(errorKey) : t('scr.report-wiz-import.byId.errorHint')}
                actions={<Button onClick={() => void fetchPage(result?.kind === 'found' ? result.text : trimmed, result?.kind === 'found' ? result.page : 1)}>{t('scr.state.retry')}</Button>}
              />
            </div>
          </Card>
        )}
        {!loading && error === null && result === null && (
          <Card>
            <EmptyState compact icon="search" title={t('scr.report-wiz-import.byId.idleTitle')} hint={t('scr.report-wiz-import.byId.idleHint')} />
          </Card>
        )}
        {!loading && result?.kind === 'not-found' && (
          <Card>
            <EmptyState compact icon="search-empty" title={t('scr.report-wiz-import.byId.notFoundTitle')} hint={t('scr.report-wiz-import.byId.notFoundHint', { scope: scopeLabel })} />
          </Card>
        )}
        {!loading && result?.kind === 'found' && (
          <Card
            flush
            headingLevel={2}
            title={t('scr.report-wiz-import.byId.resultsTitle', { count: n(total) })}
            subtitle={isWizIdFormat(result.text) ? t('scr.report-wiz-import.byId.matchedId') : t('scr.report-wiz-import.byId.matchedText')}
          >
            <ul className="flex flex-col divide-y divide-hairline border-t border-hairline" data-testid="byid-results" aria-label={t('scr.report-wiz-import.byId.resultsTitle', { count: n(total) })}>
              {rows.map((row) => {
                const type = WIZ_QUERY_TYPE_BY_ID.get(row.typeId);
                const done = wiz.imported.has(row.id);
                const ignored = wiz.ignored.has(row.id);
                return (
                  <li key={row.id} data-row-id={row.id} className="flex flex-wrap items-start gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={row.severity} />
                        <CategoryBadge code={row.category} />
                        {done && <Badge tone="success" icon="check-circle">{t('scr.report-wiz-import.rows.imported')}</Badge>}
                        {ignored && <Badge tone="neutral" icon="ban">{t('scr.report-wiz-import.rows.ignored')}</Badge>}
                      </p>
                      <p className="mt-1 text-md font-semibold text-heading" dir="ltr" lang="en">
                        <bdi>{row.title}</bdi>
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                        {type ? <span>{type.label[lang]}</span> : null}
                        {row.resource && (
                          <span className="mono-pill">
                            <bdi dir="ltr">{row.resource}</bdi>
                          </span>
                        )}
                        {row.subscription && (
                          <bdi dir="ltr" className="font-mono">
                            {row.subscription}
                          </bdi>
                        )}
                        <span>{statusText(t, row)}</span>
                      </p>
                      <DetailLine details={row.details} ruleId={row.ruleId} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="primary" disabled={!wiz.canWrite || !wiz.connected || done || ignored} onClick={() => wiz.importRows([row], { source: 'by-id' })}>
                        {t('scr.report-wiz-import.byId.import')}
                      </Button>
                      {canIgnoreInWiz(row.typeId) && !done && !ignored && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!wiz.canWrite || !wiz.connected}
                          iconStart={<Glyph name="eyeOff" size={14} />}
                          aria-label={t('scr.report-wiz-import.rows.ignoreAria', { title: row.title })}
                          onClick={() => void wiz.ignoreRow(row)}
                        >
                          {t('scr.report-wiz-import.rows.ignore')}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {total > pageSize && (
              <Pagination className="border-t border-hairline px-5 py-2" page={result.page} pageCount={pageCount} total={total} pageSize={pageSize} onPageChange={(p) => void fetchPage(result.text, p)} />
            )}
            {!wiz.canWrite && <p className="border-t border-hairline px-5 py-2 text-xs text-muted">{t('scr.report-wiz-import.viewerNote')}</p>}
          </Card>
        )}
      </div>
    </div>
  );
}
