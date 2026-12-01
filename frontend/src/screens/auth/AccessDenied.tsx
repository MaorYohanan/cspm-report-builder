import { useI18n } from '../../i18n';
import { BareLayout } from '../_layouts';
import { StateGate } from '../_lib';
import { AccessDeniedCard } from './_parts/AccessDeniedCard';
import { useRetry } from '../governance/_parts/common/hooks';

export function AccessDenied() {
  const retry = useRetry();
  const { t } = useI18n();
  return (
    <BareLayout width="max-w-xl" title={t('scr.ga.denied.title')}>
      <StateGate onRetry={retry} empty={false}>
        <AccessDeniedCard variant="page" />
      </StateGate>
    </BareLayout>
  );
}
