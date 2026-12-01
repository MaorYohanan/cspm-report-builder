import { useI18n, type MessageKey } from '../../../i18n';
import { isKnownAuditAction, isKnownEntityType } from './audit';

/** Label of an action key; a key this UI does not know renders raw (legacy behaviour). */
export const useActionLabel = () => {
  const { t } = useI18n();
  return (key: string) => (isKnownAuditAction(key) ? t(`scr.admin-audit.action.${key}` as MessageKey) : key);
};

export const useEntityLabel = () => {
  const { t } = useI18n();
  return (type: string) => (isKnownEntityType(type) ? t(`scr.admin-audit.entity.${type}` as MessageKey) : type);
};
