import { useMemo, useRef, useState } from 'react';
import type { UserLive } from '../../api/domain';
import { messageKeyOf } from '../../api/errorMessages';
import { isApiError } from '../../api/errors';
import { useUsers } from '../../data';
import { useI18n, type MessageKey } from '../../i18n';
import { Badge, Card, EmptyState } from '../../kit/data';
import { Button, ChipGroup, Field, IconButton, Input, SearchField, Select } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { Tooltip, alert, confirm, toast } from '../../kit/overlays';
import { ROLES, type Role } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate } from '../_lib';
import { GIcon } from '../governance/_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from '../governance/_parts/common/ManageTable';
import { NoResults, PersonCell, ResultsBar, Toolbar } from '../governance/_parts/common/bits';
import { useFmt } from '../governance/_parts/common/format';
import { usePagedSorted, useRetry } from '../governance/_parts/common/hooks';
import { useScreenState } from '../_lib';
import { AdminGate } from './_parts/AdminGate';
import { RoleHelp } from './_parts/RoleHelp';
import { SetPasswordDialog } from './_parts/SetPasswordDialog';
import { emailProblem, guardUserChange, type GuardResult } from './_parts/users';

const ROLE_RANK: Record<Role, number> = { admin: 0, editor: 1, viewer: 2 };
const SORTERS = {
  name: (u: UserLive) => u.email.toLowerCase(),
  role: (u: UserLive) => ROLE_RANK[u.role],
  created: (u: UserLive) => u.createdAt,
};
const NONE: readonly UserLive[] = [];

export function Users() {
  const { t } = useI18n();
  return (
    <AdminGate description={t('scr.admin-users.description')} skeleton={<TableSkeleton rows={7} cols={5} label={t('scr.state.loading')} />}>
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
  const data = useUsers();
  const { meId, actions } = data;
  const users = data.data ?? NONE;

  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [serverEmailError, setServerEmailError] = useState<MessageKey | null>(null);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>('editor');
  const [showError, setShowError] = useState(false);
  const [passwordFor, setPasswordFor] = useState<UserLive | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const q = query.trim().toLowerCase();
  const counts = useMemo(() => ({ admin: users.filter((u) => u.role === 'admin').length, editor: users.filter((u) => u.role === 'editor').length, viewer: users.filter((u) => u.role === 'viewer').length }), [users]);
  const filtered = useMemo(() => users.filter((u) => (roleFilter.length === 0 || roleFilter.includes(u.role)) && (!q || u.email.toLowerCase().includes(q))), [users, roleFilter, q]);
  const filterKey = `${q}|${roleFilter.join(',')}`;
  const paged = usePagedSorted(filtered, SORTERS, 25, filterKey, { id: 'role', dir: 'asc' });
  const clear = () => {
    setQuery('');
    setRoleFilter([]);
  };

  const problem = emailProblem(users, email);
  const roleLabel = (r: Role) => t(`scr.ga.role.${r}` as MessageKey);
  const refresh = () => {
    retry();
    data.refetch();
  };
  const onEmailChange = (value: string) => {
    setEmail(value);
    setServerEmailError(null);
  };
  const markPending = (id: string, on: boolean) =>
    setPending((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const guardMessage = (guard: Exclude<GuardResult, 'ok'>, action: 'role' | 'delete') => t(`scr.admin-users.guard.${guard === 'self' ? 'self' : 'lastAdmin'}.${action}` as MessageKey);

  const add = async () => {
    if (adding) return;
    setShowError(true);
    if (problem) {
      emailRef.current?.focus();
      return;
    }
    const value = email.trim().toLowerCase();
    setAdding(true);
    try {
      await actions.add({ email: value, role: newRole });
      setEmail('');
      setShowError(false);
      setServerEmailError(null);
      toast.success(t('scr.admin-users.toast.added', { email: value }), { description: t('scr.admin-users.toast.addedHint') });
    } catch (e) {
      // The server's own verdict on the address (invalid / already exists) goes under the field; anything else is a toast.
      if (isApiError(e) && e.field === 'email') {
        setServerEmailError(messageKeyOf(e));
        emailRef.current?.focus();
      } else toast.error(t(messageKeyOf(e)));
    } finally {
      setAdding(false);
    }
  };

  const changeRole = async (user: UserLive, next: Role) => {
    if (next === user.role) return;
    const guard = guardUserChange(users, meId, user.id, next);
    if (guard !== 'ok') {
      await alert({ title: t('scr.admin-users.guard.title'), message: guardMessage(guard, 'role'), tone: 'warning', okLabel: t('scr.admin-users.guard.ok') });
      return;
    }
    const ok = await confirm({
      title: t('scr.admin-users.role.confirmTitle', { name: user.email }),
      message: [t('scr.admin-users.role.confirmBody', { from: roleLabel(user.role), to: roleLabel(next) }), t(`scr.admin-users.role.effect.${next}` as MessageKey)],
      confirmLabel: t('scr.admin-users.role.confirm'),
      danger: user.role === 'admin',
    });
    if (!ok) return;
    markPending(user.id, true);
    try {
      await actions.setRole(user.id, next);
      toast.success(t('scr.admin-users.toast.roleChanged', { name: user.email, role: roleLabel(next) }));
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    } finally {
      markPending(user.id, false);
    }
  };

  const remove = async (user: UserLive) => {
    const guard = guardUserChange(users, meId, user.id, 'delete');
    if (guard !== 'ok') {
      await alert({ title: t('scr.admin-users.guard.title'), message: guardMessage(guard, 'delete'), tone: 'warning', okLabel: t('scr.admin-users.guard.ok') });
      return;
    }
    const ok = await confirm({
      title: t('scr.admin-users.delete.title', { name: user.email }),
      message: [t('scr.admin-users.delete.body', { email: user.email }), t('scr.admin-users.delete.audit')],
      danger: true,
      confirmLabel: t('scr.admin-users.delete.confirm'),
    });
    if (!ok) return;
    markPending(user.id, true);
    try {
      await actions.remove(user.id);
      toast.success(t('scr.admin-users.toast.deleted', { name: user.email }));
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    } finally {
      markPending(user.id, false);
    }
  };

  const signOutEverywhere = async (user: UserLive) => {
    const ok = await confirm({
      title: t('scr.admin-users.signout.title', { name: user.email }),
      message: t('scr.admin-users.signout.body', { email: user.email }),
      confirmLabel: t('scr.admin-users.signout.confirm'),
      danger: true,
    });
    if (!ok) return;
    markPending(user.id, true);
    try {
      await actions.signOutEverywhere(user.id);
      toast.success(t('scr.admin-users.toast.signedOut', { name: user.email }));
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    } finally {
      markPending(user.id, false);
    }
  };

  const columns: MColumn<UserLive>[] = [
    {
      id: 'name',
      header: t('scr.admin-users.col.user'),
      sortable: true,
      className: 'w-[38%] min-w-64',
      cell: (u) => (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <PersonCell name={u.email} />
          {u.id === meId && <Badge tone="accent">{t('scr.admin-users.you')}</Badge>}
          <PasswordBadges user={u} />
        </div>
      ),
    },
    {
      id: 'role',
      header: t('scr.admin-users.col.role'),
      sortable: true,
      className: 'w-56',
      cell: (u) => {
        const self = u.id === meId;
        const lastAdmin = !self && guardUserChange(users, meId, u.id, 'viewer') === 'lastAdmin';
        const locked = self || lastAdmin;
        return (
          <div className="flex flex-col gap-1">
            <div className="w-36">
              <Select
                size="sm"
                aria-label={t('scr.admin-users.roleOf', { name: u.email })}
                value={u.role}
                disabled={locked || pending.has(u.id)}
                onValueChange={(v) => void changeRole(u, v as Role)}
                options={ROLES.map((r) => ({ value: r, label: roleLabel(r) }))}
              />
            </div>
            {locked && <span className="text-xs text-muted">{t(self ? 'scr.admin-users.locked.self' : 'scr.admin-users.locked.lastAdmin')}</span>}
          </div>
        );
      },
    },
    {
      id: 'created',
      header: t('scr.admin-users.col.created'),
      sortable: true,
      className: 'w-52',
      cell: (u) => <span className="text-md tabular-nums">{fmt.date(u.createdAt)}</span>,
    },
    {
      id: 'actions',
      header: t('scr.ga.details'),
      srOnlyHeader: true,
      align: 'end',
      className: 'w-32',
      cell: (u) => {
        const guard = guardUserChange(users, meId, u.id, 'delete');
        return (
          <div className="inline-flex items-center gap-1">
            <Tooltip content={t('scr.password.set.tooltip')}>
              <IconButton size="sm" aria-label={t('scr.password.set.action', { name: u.email })} aria-disabled={pending.has(u.id) || undefined} onClick={() => !pending.has(u.id) && setPasswordFor(u)}>
                <GIcon name="key" size={16} />
              </IconButton>
            </Tooltip>
            <Tooltip content={t('scr.admin-users.signout.tooltip')}>
              <IconButton size="sm" aria-label={t('scr.admin-users.signout.action', { name: u.email })} aria-disabled={pending.has(u.id) || undefined} onClick={() => !pending.has(u.id) && void signOutEverywhere(u)}>
                <Icon name="logout" directional width={16} height={16} />
              </IconButton>
            </Tooltip>
            <Tooltip content={guard === 'ok' ? t('scr.ga.delete') : guardMessage(guard, 'delete')}>
              <span className="inline-flex">
                <IconButton size="sm" aria-label={t('scr.admin-users.deleteLabel', { name: u.email })} aria-disabled={guard !== 'ok' || pending.has(u.id) || undefined} onClick={() => void remove(u)}>
                  <GIcon name="trash" size={16} />
                </IconButton>
              </span>
            </Tooltip>
          </div>
        );
      },
    },
  ];

  const errText = serverEmailError ? t(serverEmailError) : showError && problem ? t(`scr.admin-users.err.${problem}` as MessageKey) : undefined;

  return (
    <PageLayout
      width="default"
      description={t('scr.admin-users.description')}
      meta={state === 'default' && data.status === 'ready' ? <span className="tabular-nums">{t('scr.admin-users.meta', { total: n(users.length), admins: n(counts.admin) })}</span> : undefined}
    >
      <StateGate status={data.status} error={data.error} onRetry={refresh} empty={false} skeleton={<TableSkeleton rows={7} cols={5} label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-5">
          <Card title={t('scr.admin-users.add.title')} subtitle={t('scr.admin-users.add.subtitle')} actions={<RoleHelp />}>
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void add();
              }}
              className="flex flex-wrap items-start gap-3"
            >
              <Field label={t('scr.admin-users.add.email')} error={errText} className="w-80 max-w-full">
                <Input ref={emailRef} dir="ltr" type="email" inputMode="email" autoComplete="off" spellCheck={false} placeholder="name@acme.example" className="text-start" value={email} onChange={(e) => onEmailChange(e.target.value)} />
              </Field>
              <Field label={t('scr.admin-users.add.role')} className="w-44">
                <Select value={newRole} onValueChange={(v) => setNewRole(v as Role)} options={ROLES.map((r) => ({ value: r, label: roleLabel(r) }))} />
              </Field>
              <div className="pt-[calc(1.25rem+6px)]">
                <Button type="submit" variant="primary" loading={adding} iconStart={<GIcon name="user-plus" size={16} />}>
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
                empty={<NoResults onClear={clear} />}
              />
            </>
          )}
        </div>
      </StateGate>
      <SetPasswordDialog user={passwordFor} onClose={() => setPasswordFor(null)} onSubmit={actions.setPassword} />
    </PageLayout>
  );
}

/**
 * Local password state of a row: "no password" (Google-only, or not set yet), "temporary password" (set by an admin, the user must choose their
 * own), "locked" (too many failed sign-ins). Nothing when the server does not send the flags (an older server).
 */
function PasswordBadges({ user }: { user: UserLive }) {
  const { t } = useI18n();
  return (
    <>
      {user.hasPassword === false && <Badge tone="neutral">{t('scr.password.badge.none')}</Badge>}
      {user.hasPassword === true && user.mustChangePassword === true && <Badge tone="warning">{t('scr.password.badge.temporary')}</Badge>}
      {user.locked === true && (
        <Badge tone="danger" icon="lock">
          {t('scr.password.badge.locked')}
        </Badge>
      )}
    </>
  );
}
