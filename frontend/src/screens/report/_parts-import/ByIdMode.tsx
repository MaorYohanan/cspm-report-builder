import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { Badge, Card, CategoryBadge, EmptyState, KeyValueList, SeverityBadge, Skeleton } from '../../../kit/data';
import { Button, Field, Input } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { WIZ_QUERY_TYPE_BY_ID, loc } from '../../../mocks';
import { WIZ_ID_EXAMPLES, isWizIdFormat, lookupWizId, type ByIdLookup } from '../../../mocks/ext-import-export';
import { useWiz } from './ctx';
import { Glyph } from './shared/icons';

const FETCH_MS = 700;

/** Find one finding by its short id, UUID or native rule id (only registry types with `findById` are searched). */
export function ByIdMode({ startNotFound = false }: { startNotFound?: boolean }) {
  const { t, n, lang } = useI18n();
  const wiz = useWiz();
  const [value, setValue] = useState(startNotFound ? '0f0f0f0f' : '');
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ByIdLookup | null>(startNotFound ? { kind: 'not-found' } : null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const trimmed = value.trim();
  const invalid = touched && trimmed !== '' && !isWizIdFormat(trimmed);
  const missing = touched && trimmed === '';

  const fetchById = () => {
    setTouched(true);
    if (trimmed === '' || !isWizIdFormat(trimmed)) {
      setResult(trimmed === '' ? null : { kind: 'invalid' });
      return;
    }
    setLoading(true);
    setResult(null);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setResult(lookupWizId(trimmed, wiz.scope?.name ?? null));
      setLoading(false);
    }, FETCH_MS);
  };

  const row = result?.kind === 'found' ? result.row : null;
  const type = row ? WIZ_QUERY_TYPE_BY_ID.get(row.typeId) : undefined;
  const done = row ? wiz.imported.has(row.id) : false;
  const ignored = row ? wiz.ignored.has(row.id) : false;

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
            error={invalid ? t('scr.report-wiz-import.byId.invalid') : missing ? t('scr.report-wiz-import.byId.required') : undefined}
            hint={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {t('scr.report-wiz-import.byId.examples')}
                {example(WIZ_ID_EXAMPLES.short, WIZ_ID_EXAMPLES.short)}
                {example(WIZ_ID_EXAMPLES.rule, WIZ_ID_EXAMPLES.rule)}
              </span>
            }
          >
            <Input
              dir="ltr"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t('scr.report-wiz-import.byId.placeholder')}
              invalid={invalid || missing}
              disabled={!wiz.connected}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              startAdornment={<Glyph name="code" size={16} />}
            />
          </Field>
          <p className="rounded-md bg-sunken px-3 py-2 text-sm text-muted">
            {t('scr.report-wiz-import.byId.scope', { scope: wiz.scope?.name ?? t('scr.report-wiz-import.bulk.run.allSubs') })}
          </p>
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
        {!loading && result === null && (
          <Card>
            <EmptyState compact icon="search" title={t('scr.report-wiz-import.byId.idleTitle')} hint={t('scr.report-wiz-import.byId.idleHint')} />
          </Card>
        )}
        {!loading && result?.kind === 'not-found' && (
          <Card>
            <EmptyState compact icon="search-empty" title={t('scr.report-wiz-import.byId.notFoundTitle')} hint={t('scr.report-wiz-import.byId.notFoundHint', { scope: wiz.scope?.name ?? t('scr.report-wiz-import.bulk.run.allSubs') })} />
          </Card>
        )}
        {!loading && result?.kind === 'invalid' && (
          <Card>
            <EmptyState compact icon="alert-triangle" title={t('scr.report-wiz-import.byId.invalid')} hint={t('scr.report-wiz-import.byId.invalidHint')} />
          </Card>
        )}
        {!loading && row && result?.kind === 'found' && (
          <Card headingLevel={2}
            title={
              <span className="flex flex-wrap items-center gap-2">
                <SeverityBadge severity={row.severity} />
                {type && <CategoryBadge code={type.category} />}
                {done && <Badge tone="success" icon="check-circle">{t('scr.report-wiz-import.rows.imported')}</Badge>}
                {ignored && <Badge tone="neutral" icon="ban">{t('scr.report-wiz-import.rows.ignored')}</Badge>}
              </span>
            }
            subtitle={result.matches > 1 ? t('scr.report-wiz-import.byId.moreMatches', { count: n(result.matches - 1) }) : undefined}
            footer={
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" disabled={!wiz.canWrite || !wiz.connected || done || ignored} onClick={() => wiz.importRows([row])}>
                  {t('scr.report-wiz-import.byId.import')}
                </Button>
                {type?.ignoreInWiz && !done && !ignored && (
                  <Button variant="ghost" disabled={!wiz.canWrite || !wiz.connected} iconStart={<Glyph name="eyeOff" size={15} />} onClick={() => void wiz.ignoreRow(row)}>
                    {t('scr.report-wiz-import.rows.ignore')}
                  </Button>
                )}
                {!wiz.canWrite && <span className="text-xs text-muted">{t('scr.report-wiz-import.viewerNote')}</span>}
              </div>
            }
          >
            <p className="mb-3 text-lg font-semibold text-heading" dir="ltr" lang="en">
              <bdi>{row.title}</bdi>
            </p>
            <KeyValueList
              items={[
                { key: 'type', label: t('scr.report-wiz-import.byId.kv.type'), value: type ? loc(type.label, lang) : row.typeId },
                { key: 'resource', label: t('scr.report-wiz-import.byId.kv.resource'), value: row.resource, mono: true },
                { key: 'sub', label: t('scr.report-wiz-import.byId.kv.subscription'), value: row.subscription, mono: true },
                { key: 'status', label: t('scr.report-wiz-import.byId.kv.status'), value: t(`scr.report-wiz-import.status.${row.status}`) },
                { key: 'rule', label: t('scr.report-wiz-import.byId.kv.rule'), value: row.ruleId, mono: true },
                { key: 'id', label: t('scr.report-wiz-import.byId.kv.id'), value: row.uuid, mono: true },
              ]}
            />
          </Card>
        )}
      </div>
    </div>
  );
}
