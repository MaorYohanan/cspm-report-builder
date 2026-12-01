import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { Badge, Banner } from '../../../kit/data';
import { Button, Combobox, Field, type ComboboxOption } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { FILTER_RULES } from '../../../mocks';
import { searchWizProjects, type WizProject } from '../../../mocks/ext-import-export';
import type { WizConnection } from './connection';
import { Glyph } from './shared/icons';

const SEARCH_DELAY_MS = 350;

const toOption = (p: WizProject): ComboboxOption => ({ value: p.id, label: p.name, description: p.detail });

/** Connection chip: connected / unreachable / rate-limited (429, with the Retry-After countdown). */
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
  return (
    <Badge tone="danger" icon="x-circle">
      {connection.checking ? t('scr.report-wiz-import.conn.checking') : t('scr.report-wiz-import.conn.unreachable')}
    </Badge>
  );
}

/** Banner under the bar for the two non-connected states; the actions of the page stay disabled meanwhile. */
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
  scope: WizProject | null;
  onScopeChange: (p: WizProject | null) => void;
}

/** Shared by the three modes: subscription / project autocomplete (async, with loading and empty states) and the filter-rules link. */
export function CommonBar({ leading, connection, scope, onScopeChange }: CommonBarProps) {
  const { t, tp, n } = useI18n();
  const [options, setOptions] = useState<ComboboxOption[]>(() => searchWizProjects('').map(toOption));
  const [loading, setLoading] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const activeRules = FILTER_RULES.filter((r) => r.active).length;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onInput = (query: string) => {
    window.clearTimeout(timer.current);
    setLoading(true);
    timer.current = window.setTimeout(() => {
      setOptions(searchWizProjects(query).map(toOption));
      setLoading(false);
    }, SEARCH_DELAY_MS);
  };

  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3 rounded-lg border border-hairline bg-surface px-5 py-4 shadow-1">
      {leading}
      <Field label={t('scr.report-wiz-import.scope.label')} hint={t('scr.report-wiz-import.scope.hint')} className="w-[340px] max-w-full">
        <Combobox
          value={scope?.id ?? null}
          options={options}
          loading={loading}
          filter={false}
          clearable
          disabled={connection.status !== 'connected'}
          placeholder={t('scr.report-wiz-import.scope.placeholder')}
          emptyText={t('scr.report-wiz-import.scope.empty')}
          loadingText={t('scr.report-wiz-import.scope.loading')}
          onInputChange={onInput}
          onValueChange={(id, opt) => onScopeChange(id && opt ? { id, name: opt.label, detail: opt.description ?? '' } : null)}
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
