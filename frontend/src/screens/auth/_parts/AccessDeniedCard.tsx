import { useLocation, useSearchParams } from 'react-router';
import { useHrefFor } from '../../../app/hrefFor';
import { useDataMode } from '../../../api/dataMode';
import { useSession } from '../../../api/session';
import { useI18n } from '../../../i18n';
import { Badge, Card } from '../../../kit/data';
import { LinkButton } from '../../../kit/layout';
import { ROLE_INFO, USERS, loc, type Role } from '../../../mocks';
import { GIcon } from '../../governance/_parts/common/GIcon';
import { Mono } from '../../governance/_parts/common/bits';
import { useScreenState } from '../../_lib';

/** The persona shown as "current user" per role (fixture users). */
const PERSONA: Record<Role, string> = { admin: 'u-01', editor: 'u-02', viewer: 'u-08' };
const REQUEST_MAILBOX = 'access-requests@acme.example';

export interface AccessDeniedCardProps {
  /** `page` = standalone (BareLayout provides the h1); `inline` = inside the app shell in place of an admin screen. */
  variant: 'page' | 'inline';
  /** Role of the signed-in user. Defaults to the `?role=` of the URL (viewer when absent or admin). */
  role?: Role;
  /** Requested resource path; defaults to `?resource=` or the current route. */
  resource?: string;
}

/** The access-denied pattern: what happened, who you are, what you asked for, and what to do next. */
export function AccessDeniedCard({ variant, role: roleProp, resource }: AccessDeniedCardProps) {
  const { t, lang } = useI18n();
  const { pathname } = useLocation();
  const [search] = useSearchParams();
  const { role: stateRole } = useScreenState();
  const hrefFor = useHrefFor();
  // Live: the real signed-in user (the fixture persona is a mock-mode stand-in only).
  const liveEmail = useSession().email;
  const mode = useDataMode();
  const rawRole = roleProp ?? stateRole;
  const role: Role = rawRole === 'admin' && variant === 'page' ? 'viewer' : rawRole;
  const user = USERS.find((u) => u.id === PERSONA[role]) ?? USERS[0];
  const requested = resource ?? search.get('resource') ?? (variant === 'inline' ? pathname : '/mock/admin/users');
  const roleLabel = loc(ROLE_INFO.find((r) => r.id === role)?.label ?? { he: role, en: role }, lang);
  const email = mode === 'live' ? (liveEmail ?? '') : (user?.email ?? '');
  const mailto = `mailto:${REQUEST_MAILBOX}?subject=${encodeURIComponent(t('scr.access-denied.mailSubject'))}&body=${encodeURIComponent(t('scr.access-denied.mailBody', { email, resource: requested }))}`;

  const body = (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-pill bg-danger-tint text-danger">
          <GIcon name="lock" size={24} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          {variant === 'inline' && <h2 className="text-xl font-bold text-heading">{t('scr.ga.denied.title')}</h2>}
          <p className="text-md text-muted">{t('scr.ga.denied.body')}</p>
        </div>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 rounded-md border border-hairline bg-sunken px-4 py-3 text-md">
        <dt className="text-muted">{t('scr.access-denied.user')}</dt>
        <dd className="min-w-0">
          <bdi dir="ltr" className="font-medium text-heading">
            {email}
          </bdi>
        </dd>
        <dt className="text-muted">{t('scr.ga.denied.yourRole')}</dt>
        <dd>
          <Badge tone="neutral">{roleLabel}</Badge>
        </dd>
        <dt className="text-muted">{t('scr.ga.denied.needRole')}</dt>
        <dd>
          <Badge tone="accent">{t('scr.ga.role.admin')}</Badge>
        </dd>
        <dt className="text-muted">{t('scr.access-denied.resource')}</dt>
        <dd className="min-w-0">
          <Mono wrap>{requested}</Mono>
        </dd>
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        <LinkButton variant="primary" to={hrefFor('report-findings')} iconStart={<GIcon name="arrow-left" size={16} className="flip-rtl" />}>
          {t('scr.ga.denied.back')}
        </LinkButton>
        <LinkButton variant="secondary" to={hrefFor('overview')}>
          {t('scr.ga.denied.home')}
        </LinkButton>
        <a
          href={mailto}
          className="kit-focus inline-flex min-h-[var(--control-h)] items-center gap-2 rounded-md px-4 text-[length:var(--fs-ui)] font-medium text-accent [--kit-radius:var(--radius-md)] hover:bg-hover"
        >
          <GIcon name="mail" size={16} />
          {t('scr.access-denied.request')}
        </a>
      </div>
      <p className="text-xs text-muted">{t('scr.access-denied.requestHint', { mailbox: REQUEST_MAILBOX })}</p>
    </div>
  );

  if (variant === 'page') return body;
  return (
    <div className="mx-auto mt-10 w-full max-w-2xl">
      <Card>{body}</Card>
    </div>
  );
}
