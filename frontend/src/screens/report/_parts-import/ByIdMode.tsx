import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner, Card, CategoryBadge, EmptyState, Pagination, SeverityBadge, Skeleton } from '../../../kit/data';
import { Button, Field, Input } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { WIZ_QUERY_TYPE_BY_ID, loc } from '../../../mocks';
import { WIZ_ID_EXAMPLES, isWizIdFormat, lookupWizId, resolveScope, type ByIdLookup, type WizRow } from '../../../mocks/ext-import-export';
import { useWiz } from './ctx';
import { DetailLine } from './RowsTable';
import { Glyph } from './shared/icons';

const FETCH_MS = 700;
/** Legacy page size of the by-id result list (the route's `pageSize` defaults to 5). */
const PAGE_SIZE = 5;

/**
 * Find findings by short id, UUID, native rule id or free text. A rule id matches MANY findings, so the result is a paged list
 * (5 per page) with an import button per row. The ID format is only a hint: the server also searches free text. This path
 * imports exactly what Wiz returns: no filter rule, no built-in filter and no duplicate merge apply (legacy behaviour).
 */
export function ByIdMode({ startNotFound = false }: { startNotFound?: boolean }) {
  const { t, n, lang } = useI18n();
  const wiz = useWiz();
  const [search] = useSearchParams();
  const failHook = search.get('fetch') === 'error';
  const [value, setValue] = useState(startNotFound ? '0f0f0f0f' : '');
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ByIdLookup | null>(startNotFound ? { kind: 'not-found' } : null);
  const timer = useRef<number | undefined>(undefined);
  const attempts = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const trimmed = value.trim();
  const missing = touched && trimmed === '';
  const looksLikeText = trimmed !== '' && !isWizIdFormat(trimmed);

  const fetchById = () => {
    setTouched(true);
    if (trimmed === '') {
      setResult(null);
      return;
    }
    setLoading(true);
    setResult(null);
    setError(false);
    setPage(1);
    window.clearTimeout(timer.current);
    attempts.current += 1;
    timer.current = window.setTimeout(() => {
      setLoading(false);
      // `?fetch=error`: the first attempt fails (a Wiz 502), the retry works.
      if (failHook && attempts.current === 1) {
        setError(true);
        return;
      }
      setResult(lookupWizId(trimmed, wiz.scope));
    }, FETCH_MS);
  };

  const rows: readonly WizRow[] = result?.kind === 'found' ? result.rows : [];
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const slice = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const scopeLabel = wiz.scope?.name || t('scr.report-wiz-import.bulk.run.allSubs');

  const example = (label: string, v: string) => (
    <button type="button" onClick={() => { setValue(v); setTouched(false); }} className="rounded-sm text-accent hover:underline">
      <bdi dir="ltr" className="font-mono text-xs">{label}</bdi>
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
                {!looksLikeText && example(WIZ_ID_EXAMPLES.short, WIZ_ID_EXAMPLES.short)}
                {!looksLikeText && example(WIZ_ID_EXAMPLES.rule, WIZ_ID_EXAMPLES.rule)}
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
            <Button type="submit" variant="primary" loading={loading} disabled={!wiz.connected} iconStart={<Icon name="search" width={16} height={16} />}>
              {t('scr.report-wiz-import.byId.fetch')}
            </Button>
            <span className="text-xs text-muted">{t('scr.report-wiz-import.byId.types', { count: n(Array.from(WIZ_QUERY_TYPE_BY_ID.values()).filter((x) => x.findById).length) })}</span>
          </div>
        </form>
      </Card>

      <div aria-live="polite" className="min-w-0">
        {loading && (
          <Card headingLevel={2} title={t('scr.report-wiz-import.byId.loading')}>
            <div data-testid="byid-loading" className="flex flex-col gap-3" role="status" aria-busy="true">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-28 w-full" />
            </div>
          </Card>
        )}
        {!loading && error && (
          <Card>
            <div data-testid="byid-error">
              <EmptyState compact icon="alert-triangle" title={t('scr.report-wiz-import.byId.errorTitle')} hint={t('scr.report-wiz-import.byId.errorHint')} actions={<Button onClick={fetchById}>{t('scr.state.retry')}</Button>} />
            </div>
          </Card>
        )}
        {!loading && !error && result === null && (
          <Card>
            <EmptyState compact icon="search" title={t('scr.report-wiz-import.byId.idleTitle')} hint={t('scr.report-wiz-import.byId.idleHint')} />
          </Card>
        )}
        {!loading && result?.kind === 'not-found' && (
          <Card>
            <EmptyState compact icon="search-empty" title={t('scr.report-wiz-import.byId.notFoundTitle')} hint={t('scr.report-wiz-import.byId.notFoundHint', { scope: scopeLabel })} />
          </Card>
        )}
        {!loading && result?.kind === 'found' && resolveScope(wiz.scope).state === 'unresolved' && (
          <Banner tone="warning" className="mb-3" title={t('scr.report-wiz-import.scope.unresolvedTitle')}>
            {t('scr.report-wiz-import.scope.unresolved', { name: wiz.scope?.name ?? '' })}
          </Banner>
        )}
        {!loading && result?.kind === 'found' && (
          <Card
            flush
            headingLevel={2}
            title={t('scr.report-wiz-import.byId.resultsTitle', { count: n(rows.length) })}
            subtitle={result.strategy === 'text' ? t('scr.report-wiz-import.byId.matchedText') : t('scr.report-wiz-import.byId.matchedId')}
          >
            <ul className="flex flex-col divide-y divide-hairline border-t border-hairline" data-testid="byid-results" aria-label={t('scr.report-wiz-import.byId.resultsTitle', { count: n(rows.length) })}>
              {slice.map((row) => {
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
                        {type ? <span>{loc(type.label, lang)}</span> : null}
                        <span className="mono-pill">
                          <bdi dir="ltr">{row.resource}</bdi>
                        </span>
                        <bdi dir="ltr" className="font-mono">
                          {row.subscription}
                        </bdi>
                        <span>{row.result ? t(`scr.report-wiz-import.result.${row.result}` as MessageKey) : t(`scr.report-wiz-import.status.${row.status}`)}</span>
                      </p>
                      <DetailLine details={row.details} ruleId={row.ruleId} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="primary" disabled={!wiz.canWrite || !wiz.connected || done || ignored} onClick={() => wiz.importRows([row], { source: 'by-id' })}>
                        {t('scr.report-wiz-import.byId.import')}
                      </Button>
                      {type?.ignoreInWiz && !done && !ignored && (
                        <Button size="sm" variant="ghost" disabled={!wiz.canWrite || !wiz.connected} iconStart={<Glyph name="eyeOff" size={14} />} aria-label={t('scr.report-wiz-import.rows.ignoreAria', { title: row.title })} onClick={() => void wiz.ignoreRow(row)}>
                          {t('scr.report-wiz-import.rows.ignore')}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {rows.length > PAGE_SIZE && <Pagination className="border-t border-hairline px-5 py-2" page={current} pageCount={pageCount} total={rows.length} pageSize={PAGE_SIZE} onPageChange={setPage} />}
            {!wiz.canWrite && <p className="border-t border-hairline px-5 py-2 text-xs text-muted">{t('scr.report-wiz-import.viewerNote')}</p>}
          </Card>
        )}
      </div>
    </div>
  );
}
