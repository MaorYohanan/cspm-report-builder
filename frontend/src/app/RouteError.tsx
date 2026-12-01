import { isRouteErrorResponse, useRouteError } from 'react-router';
import { useI18n } from '../i18n';
import { Banner } from '../kit/data';

/** Last-resort error boundary of the router (a screen threw while rendering or a lazy import failed). */
export function RouteError() {
  const { t } = useI18n();
  const error = useRouteError();
  const detail = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : String(error);
  return (
    <div className="mx-auto max-w-xl p-10">
      <Banner tone="danger" title={t('scr.state.errorTitle')}>
        <span className="mono-pill">{detail}</span>
      </Banner>
    </div>
  );
}
