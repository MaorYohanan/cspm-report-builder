import { useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { Badge, Banner } from '../../../kit/data';
import { Button, Combobox, Field, type ComboboxOption } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { FILTER_RULES } from '../../../mocks';
import { WIZ_PROJECTS, resolveScope, searchWizProjects, type WizScope } from '../../../mocks/ext-import-export';
import type { WizConnection } from './connection';
import { Glyph } from './shared/icons';

const TYPED = 'typed:';

/** Connection chip: connected / unreachable / rate-limited (429, with the Retry-After countdown) / not configured. */
export function ConnectionChip({ connection }: { connection: WizConnection }) {
  const { t, n } = useI18n();
  if (connection.status === 'connected') {
    return (
      <Badge tone="success" icon="check-circle" title={t('scr.report-wiz-import.conn.connectedHint')}>
        {t('scr.report-wiz-import.conn.connected')}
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

/** Banner under the bar for the three non-connected states; the actions of the page stay disabled meanwhile. */
export function ConnectionBanner({ connection }: { connection: WizConnection }) {
  const { t, n } = useI18n();
  if (connection.status === 'connected') return null;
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

interface CommonBarProps {
  /** The mode switch: it shares the toolbar row with the scope. */
  leading: ReactNode;
  connection: WizConnection;
  scope: WizScope | null;
  onScopeChange: (scope: WizScope | null) => void;
}

/**
 * Shared by the three modes: the subscription field (free text allowed, as in the legacy page) with suggestions filtered in the
 * browser (`/api/wizi/subscriptions` returns the whole list and has no search parameter) and the filter-rules link. A name chosen from the list carries its project, so the
 * ids can be sent; a name typed and accepted as "free text" carries none and the server resolves it (and may warn).
 */
export function CommonBar({ leading, connection, scope, onScopeChange }: CommonBarProps) {
  const { t, tp, n } = useI18n();
  const [query, setQuery] = useState('');
  const activeRules = FILTER_RULES.filter((r) => r.active).length;
  const resolution = resolveScope(scope).state;

  const typedOption = (text: string, list: readonly ComboboxOption[]): ComboboxOption[] => {
    const trimmed = text.trim();
    const exact = list.some((o) => o.label.toLowerCase() === trimmed.toLowerCase());
    return trimmed === '' || exact ? [...list] : [{ value: `${TYPED}${trimmed}`, label: trimmed, description: t('scr.report-wiz-import.scope.useTyped') }, ...list];
  };

  const select = (id: string | null) => {
    setQuery('');
    if (id === null) return onScopeChange(null);
    if (id.startsWith(TYPED)) return onScopeChange({ name: id.slice(TYPED.length), pick: null });
    const project = WIZ_PROJECTS.find((p) => p.id === id);
    onScopeChange(project ? { name: project.name, pick: project } : null);
  };

  const hint =
    resolution === 'picked' ? t('scr.report-wiz-import.scope.hintPicked') : resolution === 'resolved' ? t('scr.report-wiz-import.scope.hintResolved') : t('scr.report-wiz-import.scope.hint');

  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3 rounded-lg border border-hairline bg-surface px-5 py-4 shadow-1">
      {leading}
      <Field
        label={t('scr.report-wiz-import.scope.label')}
        hint={resolution === 'unresolved' ? <span className="text-warning" data-testid="scope-unresolved">{t('scr.report-wiz-import.scope.unresolved', { name: scope?.name ?? '' })}</span> : hint}
        className="w-[340px] max-w-full"
      >
        <Combobox
          value={scope ? (scope.pick && scope.pick.name === scope.name ? scope.pick.id : `${TYPED}${scope.name}`) : null}
          options={typedOption(query, searchWizProjects(query).map(toOption))}
          filter={false}
          clearable
          disabled={connection.status !== 'connected'}
          placeholder={t('scr.report-wiz-import.scope.placeholder')}
          emptyText={t('scr.report-wiz-import.scope.empty')}
          onInputChange={setQuery}
          onValueChange={(id) => select(id)}
          selectedLabel={scope?.name ?? ''}
        />
      </Field>
      <div className="ms-auto flex items-center gap-4 self-center">
        <AppLink
          to="/mock/governance/filter-rules"
          title={t('scr.report-wiz-import.rules.note', { count: n(activeRules) })}
          className="inline-flex items-center gap-2 rounded-md px-2 py-1 text-sm font-medium text-accent hover:bg-hover hover:underline"
        >
          <Glyph name="rules" size={16} />
          {t('scr.report-wiz-import.rules.link')}
          <Badge tone={activeRules > 0 ? 'accent' : 'neutral'}>{tp('scr.report-wiz-import.rules.active', activeRules)}</Badge>
          <Icon name="chevron" directional width={14} height={14} />
        </AppLink>
        <ConnectionChip connection={connection} />
      </div>
    </div>
  );
}

const toOption = (p: { id: string; name: string; detail: string }): ComboboxOption => ({ value: p.id, label: p.name, description: p.detail });
