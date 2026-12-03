import { useI18n } from '../i18n';
import { Button, RadioGroup } from '../kit/forms';
import { Popover } from '../kit/overlays';
import { useAiCapabilities } from '../data/ai';
import { useAiSettings } from '../lib/aiSettings';
import { GIcon } from '../screens/governance/_parts/common/GIcon';

/**
 * The AI settings of the shell (parity E12): the model picker, bound to `useAiSettings` (the server's model list, persisted under the legacy
 * key `cspm.aiModel` by `setModel`), and a visible "AI unavailable" state when `/api/health` says `ai_enabled: false` (mock: `?ai=off`).
 * Lives in the topbar next to the bell: the profile menu is a kit component outside this area, see the parity note.
 */
export function AiMenu() {
  const { t } = useI18n();
  // Live: fetches /api/health and feeds the store (every other AI control reads the store); mock: the URL flag.
  const { aiEnabled, models } = useAiCapabilities();
  const model = useAiSettings((s) => s.model);
  const setModel = useAiSettings((s) => s.setModel);

  return (
    <Popover
      label={t('app.ai.title')}
      title={t('app.ai.title')}
      align="end"
      showClose
      className="w-[min(92vw,340px)]"
      trigger={
        <Button variant="ghost" size="sm" data-testid="ai-trigger" iconStart={<GIcon name="sparkle" size={16} />} className={aiEnabled ? undefined : 'text-muted'}>
          {aiEnabled ? t('app.ai.trigger', { model }) : t('app.ai.unavailable')}
        </Button>
      }
    >
      {aiEnabled ? (
        <div className="flex flex-col gap-3">
          <RadioGroup
            aria-label={t('app.ai.models')}
            value={model}
            onValueChange={setModel}
            options={models.map((m) => ({ value: m, label: <bdi dir="ltr" className="font-mono text-sm">{m}</bdi> }))}
          />
          <p className="text-xs text-muted">{t('app.ai.hint')}</p>
        </div>
      ) : (
        <p role="status" className="text-md text-ink">
          {t('app.ai.unavailableHint')}
        </p>
      )}
    </Popover>
  );
}
