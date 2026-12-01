import { useMemo, useRef, useState } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { Badge, Card, EmptyState } from '../../kit/data';
import { Button, ChipGroup, Field, IconButton, Input, SearchField, Select } from '../../kit/forms';
import { Tooltip, alert, confirm, toast } from '../../kit/overlays';
import { ROLES, USERS, type Role, type UserRecord } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate } from '../_lib';
import { GIcon } from '../governance/_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from '../governance/_parts/common/ManageTable';
import { Mono, NoResults, PersonCell, ResultsBar, Toolbar } from '../governance/_parts/common/bits';
import { useFmt } from '../governance/_parts/common/format';
import { usePagedSorted, useRetry } from '../governance/_parts/common/hooks';
import { useScreenState } from '../_lib';
import { AdminGate } from './_parts/AdminGate';
import { RoleHelp } from './_parts/RoleHelp';
import { ME_ID, emailProblem, guardUserChange, nameFromEmail } from './_parts/users';

const ROLE_RANK: Record<Role, number> = { admin: 0, editor: 1, viewer: 2 };
const SORTERS = {
  name: (u: UserRecord) => u.name.toLowerCase(),
  role: (u: UserRecord) => ROLE_RANK[u.role],
  lastLogin: (u: UserRecord) => u.lastLogin ?? '',
};

export function Users() {
  return (
    <AdminGate>
      <UsersKeyed />
    </AdminGate>
  );
}

function UsersKeyed() {
  const { state } = useScreenState();
  return <UsersScreen key={state} />;
}

function UsersScreen() {
  const { t, n } = useI18n();
  const { state } = useScreenState();
  const fmt = useFmt();
  const retry = useRetry();

  const [users, setUsers] = useState<readonly UserRecord[]>(() => (state === 'empty' ? [] : USERS));
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>('editor');
  const [showError, setShowError] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  const q = query.trim().toLowerCase();
  const counts = useMemo(() => ({ admin: users.filter((u) => u.role === 'admin').length, editor: users.filter((u) => u.role === 'editor').length, viewer: users.filter((u) => u.role === 'viewer').length }), [users]);
  const filtered = useMemo(() => users.filter((u) => (roleFilter.length === 0 || roleFilter.includes(u.role)) && (!q || `${u.name} ${u.email}`.toLowerCase().includes(q))), [users, roleFilter, q]);
  const filterKey = `${q}|${roleFilter.join(',')}`;
  const paged = usePagedSorted(filtered, SORTERS, 25, filterKey, { id: 'role', dir: 'asc' });
  const clear = () => {
    setQuery('');
    setRoleFilter([]);
  };

  const problem = emailProblem(users, email);
  const roleLabel = (r: Role) => t(`scr.ga.role.${r}` as MessageKey);
  const guardMessage = (g: 'self' | 'lastAdmin', action: 'role' | 'delete') => t(`scr.admin-users.guard.${g}.${action}` as MessageKey);

  const add = () => {
    setShowError(true);
    if (problem) {
      emailRef.current?.focus();
      return;
    }
    const value = email.trim().toLowerCase();
    setUsers((prev) => [...prev, { id: `u-${String(prev.length + 11)}`, name: nameFromEmail(value), email: value, role: newRole, active: true, auth: 'google', lastLogin: null }]);
    setEmail('');
    setShowError(false);
    toast.success(t('scr.admin-users.toast.added', { email: value }), { description: t('scr.admin-users.toast.addedHint') });
  };

  const changeRole = async (user: UserRecord, next: Role) => {
    if (next === user.role) return;
    const guard = guardUserChange(users, ME_ID, user.id, next);
    if (guard !== 'ok') {
      await alert({ title: t('scr.admin-users.guard.title'), message: guardMessage(guard, 'role'), tone: 'warning', okLabel: t('scr.admin-users.guard.ok') });
      return;
    }
    const ok = await confirm({
      title: t('scr.admin-users.role.confirmTitle', { name: user.name }),
      message: [t('scr.admin-users.role.confirmBody', { from: roleLabel(user.role), to: roleLabel(next) }), t(`scr.admin-users.role.effect.${next}` as MessageKey)],
      confirmLabel: t('scr.admin-users.role.confirm'),
      danger: user.role === 'admin',
    });
    if (!ok) return;
    setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, role: next } : u)));
    toast.success(t('scr.admin-users.toast.roleChanged', { name: user.name, role: roleLabel(next) }));
  };

  const remove = async (user: UserRecord) => {
    const guard = guardUserChange(users, ME_ID, user.id, 'delete');
    if (guard !== 'ok') {
      await alert({ title: t('scr.admin-users.guard.title'), message: guardMessage(guard, 'delete'), tone: 'warning', okLabel: t('scr.admin-users.guard.ok') });
      return;
    }
    const ok = await confirm({
      title: t('scr.admin-users.delete.title', { name: user.name }),
      message: [t('scr.admin-users.delete.body', { email: user.email }), t('scr.admin-users.delete.audit')],
      danger: true,
      confirmLabel: t('scr.admin-users.delete.confirm'),
    });
    if (!ok) return;
    setUsers((prev) => prev.filter((u) => u.id !== user.id));
    toast.success(t('scr.admin-users.toast.deleted', { name: user.name }));
  };

  const columns: MColumn<UserRecord>[] = [
    {
      id: 'name',
      header: t('scr.admin-users.col.user'),
      sortable: true,
      className: 'w-[38%] min-w-64',
      cell: (u) => (
        <div className="flex items-center gap-3">
          <PersonCell name={u.name} sub={<Mono className="text-xs">{u.email}</Mono>} />
          {u.id === ME_ID && <Badge tone="accent">{t('scr.admin-users.you')}</Badge>}
        </div>
      ),
    },
    {
      id: 'role',
      header: t('scr.admin-users.col.role'),
      sortable: true,
      className: 'w-56',
      cell: (u) => {
        const guard = guardUserChange(users, ME_ID, u.id, u.role === 'admin' ? 'viewer' : 'admin');
        const locked = guard !== 'ok' && (u.id === ME_ID || guard === 'lastAdmin');
        return (
          <div className="flex flex-col gap-1">
            <div className="w-36">
              <Select
                size="sm"
                aria-label={t('scr.admin-users.roleOf', { name: u.name })}
                value={u.role}
                disabled={locked}
                onValueChange={(v) => void changeRole(u, v as Role)}
                options={ROLES.map((r) => ({ value: r, label: roleLabel(r) }))}
              />
            </div>
            {locked && <span className="text-xs text-muted">{t(u.id === ME_ID ? 'scr.admin-users.locked.self' : 'scr.admin-users.locked.lastAdmin')}</span>}
          </div>
        );
      },
    },
    {
      id: 'lastLogin',
      header: t('scr.admin-users.col.lastLogin'),
      sortable: true,
      className: 'w-52',
      cell: (u) => (u.lastLogin ? <span className="text-md tabular-nums">{fmt.dateTime(u.lastLogin)}</span> : <span className="text-md text-muted">{t('scr.admin-users.neverLoggedIn')}</span>),
    },
    {
      id: 'status',
      header: t('scr.admin-users.col.status'),
      className: 'w-44',
      cell: (u) => (
        <div className="flex flex-wrap items-center gap-1">
          {u.active ? (
            <Badge tone="success" dot>
              {t('scr.ga.status.active')}
            </Badge>
          ) : (
            <Badge tone="neutral" icon="ban">
              {t('scr.admin-users.status.disabled')}
            </Badge>
          )}
          {u.auth === 'local' && <Badge tone="warning">{t('scr.admin-users.status.local')}</Badge>}
        </div>
      ),
    },
    {
      id: 'actions',
      header: t('scr.ga.details'),
      srOnlyHeader: true,
      align: 'end',
      className: 'w-16',
      cell: (u) => {
        const guard = guardUserChange(users, ME_ID, u.id, 'delete');
        return (
          <Tooltip content={guard === 'ok' ? t('scr.ga.delete') : guardMessage(guard, 'delete')}>
            <span className="inline-flex">
              <IconButton size="sm" aria-label={t('scr.admin-users.deleteLabel', { name: u.name })} aria-disabled={guard !== 'ok' || undefined} onClick={() => void remove(u)}>
                <GIcon name="trash" size={16} />
              </IconButton>
            </span>
          </Tooltip>
        );
      },
    },
  ];

  const errText = showError && problem ? t(`scr.admin-users.err.${problem}` as MessageKey) : undefined;

  return (
    <PageLayout
      width="default"
      description={t('scr.admin-users.description')}
      meta={state === 'default' ? <span className="tabular-nums">{t('scr.admin-users.meta', { total: n(users.length), admins: n(counts.admin) })}</span> : undefined}
    >
      <StateGate onRetry={retry} empty={false} skeleton={<TableSkeleton rows={7} cols={5} label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-5">
          <Card title={t('scr.admin-users.add.title')} subtitle={t('scr.admin-users.add.subtitle')} actions={<RoleHelp />}>
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
              className="flex flex-wrap items-start gap-3"
            >
              <Field label={t('scr.admin-users.add.email')} error={errText} className="w-80 max-w-full">
                <Input ref={emailRef} dir="ltr" type="email" inputMode="email" autoComplete="off" spellCheck={false} placeholder="name@acme.example" className="text-start" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label={t('scr.admin-users.add.role')} className="w-44">
                <Select value={newRole} onValueChange={(v) => setNewRole(v as Role)} options={ROLES.map((r) => ({ value: r, label: roleLabel(r) }))} />
              </Field>
              <div className="pt-[calc(1.25rem+6px)]">
                <Button type="submit" variant="primary" iconStart={<GIcon name="user-plus" size={16} />}>
                  {t('scr.admin-users.add.submit')}
                </Button>
              </div>
            </form>
          </Card>

          {users.length === 0 ? (
            <div data-testid="state-empty" className="rounded-lg border border-hairline bg-surface">
              <EmptyState icon="user" title={t('scr.admin-users.empty.title')} hint={t('scr.admin-users.empty.hint')} />
            </div>
          ) : (
            <>
              <Toolbar>
                <div className="w-80 max-w-full">
                  <SearchField aria-label={t('scr.admin-users.filter.search')} placeholder={t('scr.admin-users.filter.searchPlaceholder')} value={query} onValueChange={setQuery} focusHotkey="/" />
                </div>
                <ChipGroup
                  aria-label={t('scr.admin-users.filter.role')}
                  options={ROLES.map((r) => ({ value: r, label: roleLabel(r), count: counts[r], tone: r === 'admin' ? 'accent' : 'neutral' }))}
                  value={roleFilter}
                  onValueChange={setRoleFilter}
                />
                <div className="ms-auto">
                  <ResultsBar count={filtered.length} total={users.length} onClear={filterKey !== '|' ? clear : undefined} />
                </div>
              </Toolbar>
              <ManageTable
                rows={paged.rows}
                columns={columns}
                getRowId={(u) => u.id}
                caption={t('scr.admin-users.caption')}
                sort={paged.sort}
                onSort={paged.toggleSort}
                isDimmed={(u) => !u.active}
                empty={<NoResults onClear={clear} />}
              />
            </>
          )}
        </div>
      </StateGate>
    </PageLayout>
  );
}
