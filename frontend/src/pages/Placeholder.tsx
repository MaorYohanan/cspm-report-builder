import { useI18n, type MessageKey } from '../i18n';

export function Placeholder({ k }: { k: MessageKey }) {
  const { t } = useI18n();
  return (
    <div className="p-8">
      <p className="rounded-lg border border-dashed border-hairline-strong bg-surface p-8 text-lg text-muted">{t(k)}</p>
    </div>
  );
}
