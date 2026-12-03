import { useMemo, useState, type ReactNode } from 'react';
import type { WizAccount } from '../../../api/domain';
import { useHrefFor } from '../../../app/hrefFor';
import type { DataResult } from '../../../data/result';
import { wizErrorMessageKey } from '../../../data/wiz';
import { useI18n } from '../../../i18n';
import { Badge, Banner } from '../../../kit/data';
import { Button, Combobox, Field, type ComboboxOption } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import type { WizConnection } from './connection';
import { useWiz } from './ctx';
import { accountsMatching, isPicked, scopeOfAccount, scopeOfText, scopeState } from './scope';
import { Glyph } from './shared/icons';

const TYPED = 'typed:';

/** Connection chip: connected / checking / unreachable / rate-limited (429, with the countdown) / not configured. */
export function ConnectionChip({ connection }: { connection: WizConnection }) {
  const { t, n } = useI18n();
  if (connection.status === 'connected') {
    return (
      <Badge tone="success" icon="check-circle" title={t('scr.report-wiz-import.conn.connectedHint')}>
        {t('scr.report-wiz-import.conn.connected')}
      </Badge>
    );
  }
  if (connection.status === 'checking') {
    return (
      <Badge tone="neutral" icon="clock">
        {t('scr.report-wiz-import.conn.checking')}
      </Badge>
    );
  }
  if (connection.status === 'rate-limited') {
    return (
      <Badge tone="warning" icon="clock">
        {t('scr.report-wiz-import.conn.rateLimited', { seconds: n(connection.retryAfter) })}
      </Badge>
    );
  }
  if (connection.status === 'not-configured') {
    return (
      <Badge tone="warning" icon="alert-triangle">
        {t('scr.report-wiz-import.conn.notConfigured')}
      </Badge>
    );
  }
  return (
    <Badge tone="danger" icon="x-circle">
      {connection.checking ? t('scr.report-wiz-import.conn.checking') : t('scr.report-wiz-import.conn.unreachable')}
    </Badge>
  );
}

/** Banner under the bar for the non-connected states; the actions of the page stay disabled meanwhile. */
export function ConnectionBanner({ connection }: { connection: WizConnection }) {
  const { t, n } = useI18n();
  if (connection.status === 'connected' || connection.status === 'checking') return null;
  if (connection.status === 'rate-limited') {
    return (
      <Banner tone="warning" title={t('scr.report-wiz-import.conn.rate.title')} action={<span className="font-mono text-md font-semibold tabular-nums">{n(connection.retryAfter)}s</span>}>
        {t('scr.report-wiz-import.conn.rate.body', { seconds: n(connection.retryAfter) })}
      </Banner>
    );
  }
  if (connection.status === 'not-configured') {
    return (
      <Banner tone="warning" title={t('scr.report-wiz-import.conn.notConfigured.title')}>
        {t('scr.report-wiz-import.conn.notConfigured.body')}
      </Banner>
    );
  }
  return (
    <Banner
      tone="danger"
      title={t('scr.report-wiz-import.conn.down.title')}
      action={
        <Button size="sm" variant="secondary" loading={connection.checking} iconStart={<Glyph name="refresh" size={14} />} onClick={connection.retry}>
          {t('scr.report-wiz-import.conn.retry')}
        </Button>
      }
    >
      {t('scr.report-wiz-import.conn.down.body')}
    </Banner>
  );
}

/** The suggestions of the list are capped: a tenant can have thousands of accounts, and typing narrows them. */
const MAX_SUGGESTIONS = 50;

interface CommonBarProps {
  /** The mode switch: it shares the toolbar row with the scope. */
  leading: ReactNode;
  connection: WizConnection;
  /** The cloud-account list (`GET /api/wizi/subscriptions`, read once per session; mock: the demo projects). */
  subscriptions: DataResult<WizAccount[]>;
}

const toOption = (a: WizAccount): ComboboxOption => ({ value: a.id, label: a.name, description: [a.externalId, a.cloudProvider].filter(Boolean).join(' · ') });

/**
 * Shared by the three modes: the subscription field (free text allowed, as in the legacy page) with suggestions filtered in the
 * browser (`/api/wizi/subscriptions` returns the whole list and has no search parameter) and the filter-rules link with the live count of active rules. A name chosen
 * from the list carries its account, so the ids can be sent; a name typed and accepted as "free text" carries none and the server resolves it (and may warn: the
 * warning shows here and above the results).
 */
export function CommonBar({ leading, connection, subscriptions }: CommonBarProps) {
  const { t, tp, n } = useI18n();
  const wiz = useWiz();
  const href = useHrefFor();
  const [query, setQuery] = useState('');
  const accounts = subscriptions.status === 'ready' ? (subscriptions.data ?? null) : null;
  const scope = wiz.scope;
  const activeRules = wiz.rules.status === 'ready' ? wiz.rules.rules.filter((r) => r.active).length : null;
  // Before any fetch the list says whether the text matches an account; after one, the server's own answer (nothing found) counts too.
  const serverUnresolved = wiz.resolved !== null && wiz.resolved.ids.length === 0 && wiz.resolved.externalIds.length === 0;
  const resolution = serverUnresolved ? 'unresolved' : scopeState(scope, accounts);

  const suggestions = useMemo(() => (accounts ? accountsMatching(accounts, query).slice(0, MAX_SUGGESTIONS).map(toOption) : []), [accounts, query]);
  const typedOption = (text: string, list: readonly ComboboxOption[]): ComboboxOption[] => {
    const trimmed = text.trim();
    const exact = list.some((o) => o.label.toLowerCase() === trimmed.toLowerCase());
    return trimmed === '' || exact ? [...list] : [{ value: `${TYPED}${trimmed}`, label: trimmed, description: t('scr.report-wiz-import.scope.useTyped') }, ...list];
  };

  const select = (id: string | null) => {
    setQuery('');
    if (id === null) return wiz.setScope(null);
    if (id.startsWith(TYPED)) return wiz.setScope(scopeOfText(id.slice(TYPED.length)));
    const account = accounts?.find((a) => a.id === id);
    wiz.setScope(account ? scopeOfAccount(account) : null);
  };

  const hint =
    resolution === 'picked' ? t('scr.report-wiz-import.scope.hintPicked') : resolution === 'resolved' ? t('scr.report-wiz-import.scope.hintResolved') : t('scr.report-wiz-import.scope.hint');
  const listError = subscriptions.status === 'error' ? wizErrorMessageKey(subscriptions.error) : null;

  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3 rounded-lg border border-hairline bg-surface px-5 py-4 shadow-1">
      {leading}
      <Field
        label={t('scr.report-wiz-import.scope.label')}
        hint={
          resolution === 'unresolved' ? (
            <span className="text-warning" data-testid="scope-unresolved">
              {t('scr.report-wiz-import.scope.unresolved', { name: scope?.subscription ?? '' })}
            </span>
          ) : listError ? (
            <span className="text-warning" data-testid="scope-list-error">
              {t(listError)}
            </span>
          ) : (
            hint
          )
        }
        className="w-[340px] max-w-full"
      >
        <Combobox
          value={scope ? (isPicked(scope) && scope.pick ? scope.pick.id : `${TYPED}${scope.subscription}`) : null}
          options={typedOption(query, suggestions)}
          filter={false}
          clearable
          loading={subscriptions.status === 'loading' && connection.status === 'connected' && wiz.canWrite}
          loadingText={t('scr.report-wiz-import.scope.loading')}
          disabled={connection.status !== 'connected'}
          placeholder={t('scr.report-wiz-import.scope.placeholder')}
          emptyText={t('scr.report-wiz-import.scope.empty')}
          onInputChange={setQuery}
          onValueChange={(id) => select(id)}
          selectedLabel={scope?.subscription ?? ''}
        />
      </Field>
      <div className="ms-auto flex items-center gap-4 self-center">
        <AppLink
          to={href('gov-filter-rules')}
          title={t('scr.report-wiz-import.rules.note', { count: n(activeRules ?? 0) })}
          className="inline-flex items-center gap-2 rounded-md px-2 py-1 text-sm font-medium text-accent hover:bg-hover hover:underline"
        >
          <Glyph name="rules" size={16} />
          {t('scr.report-wiz-import.rules.link')}
          {activeRules !== null ? (
            <Badge tone={activeRules > 0 ? 'accent' : 'neutral'}>{tp('scr.report-wiz-import.rules.active', activeRules)}</Badge>
          ) : wiz.rules.status === 'failed' ? (
            <Badge tone="warning">{t('scr.report-wiz-a.rules.failed')}</Badge>
          ) : (
            <Badge tone="neutral">{t('scr.report-wiz-a.rules.loading')}</Badge>
          )}
          <Icon name="chevron" directional width={14} height={14} />
        </AppLink>
        <ConnectionChip connection={connection} />
      </div>
    </div>
  );
}
