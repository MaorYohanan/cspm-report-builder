import { useState } from 'react';
import { useI18n } from '../../i18n';
import { Banner } from '../../kit/data';
import { Button } from '../../kit/forms';
import { AppLink, LanguageToggle, ThemeMenu, useKeepParams } from '../../kit/layout';
import { BareLayout } from '../_layouts';
import { useScreenState } from '../_lib';
import { GIcon } from '../governance/_parts/common/GIcon';
import { Mono } from '../governance/_parts/common/bits';
import { useTimeouts } from '../governance/_parts/common/hooks';

/** Sign-in: one obvious action (Google). `?state=error` shows the "authentication failed" variant, `?state=loading` the signing-in state. */
export function Login() {
  const { t } = useI18n();
  const { state } = useScreenState();
  const { navigate } = useKeepParams();
  const later = useTimeouts();
  const [signingIn, setSigningIn] = useState(false);
  const failed = state === 'error';
  const busy = signingIn || state === 'loading';

  const signIn = () => {
    if (busy) return;
    setSigningIn(true);
    later(() => navigate('/mock/overview/dashboard'), 1200);
  };

  return (
    <BareLayout title={false}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-bold text-heading">{t('scr.login.title')}</h1>
          <p className="text-md text-muted">{t('scr.login.subtitle')}</p>
        </div>

        {failed && (
          <Banner tone="danger" title={t('scr.login.error.title')}>
            <p>{t('scr.login.error.body')}</p>
            <p className="mt-1.5 text-xs text-muted">
              {t('scr.login.error.code')} <Mono>auth_error=access_denied</Mono>
            </p>
          </Banner>
        )}

        <Button
          variant={failed ? 'secondary' : 'primary'}
          size="lg"
          fullWidth
          autoFocus
          loading={busy}
          iconStart={<GIcon name="google" size={18} />}
          onClick={signIn}
        >
          {busy ? t('scr.login.signingIn') : failed ? t('scr.login.retry') : t('scr.login.google')}
        </Button>

        <p className="flex items-start gap-2 rounded-md bg-sunken px-3 py-2.5 text-sm text-muted">
          <GIcon name="shield-check" size={16} className="mt-0.5 text-accent" />
          <span>{t('scr.login.help')}</span>
        </p>
        <AppLink to="/mock/auth/access-denied" className="kit-focus -mt-3 w-fit rounded-sm text-sm font-medium text-accent underline-offset-2 hover:underline">
          {t('scr.nav.login.trouble')}
        </AppLink>

        <div className="flex items-center justify-between gap-3 border-t border-hairline pt-4">
          <p className="text-xs text-muted">{t('scr.login.legal')}</p>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageToggle />
            <ThemeMenu />
          </div>
        </div>
      </div>
    </BareLayout>
  );
}
