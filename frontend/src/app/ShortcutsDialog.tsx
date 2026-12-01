import { useI18n, type MessageKey } from '../i18n';
import { Button, Kbd } from '../kit/forms';
import { Dialog } from '../kit/overlays';
import { SHORTCUTS, loc, type ShortcutItem } from '../mocks';
import { ORDER } from '../screens/_layouts/reportSteps';
import { useShellStore } from './shellStore';

const SCOPES: Array<{ id: ShortcutItem['scope']; key: MessageKey }> = [
  { id: 'global', key: 'app.shortcuts.scope.global' },
  { id: 'findings', key: 'app.shortcuts.scope.findings' },
  { id: 'dialogs', key: 'app.shortcuts.scope.dialogs' },
];

/** Keyboard-shortcut help (profile menu item and the ? key). The list comes from the fixtures. */
export function ShortcutsDialog() {
  const { t, lang, n } = useI18n();
  // Alt+1..4 are wired by useReportStepShortcuts (not part of the fixtures): listed here from the same step order and labels.
  const stepItems = ORDER.map((id, i) => ({ id: `sc-step-${id}`, keys: ['Alt', String(i + 1)], label: t('scr.nav.goStep', { n: n(i + 1), step: t(`steps.${id}`) }) }));
  const open = useShellStore((s) => s.shortcutsOpen);
  const setOpen = useShellStore((s) => s.setShortcutsOpen);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={t('app.shortcuts.title')}
      description={t('app.shortcuts.description')}
      size="md"
      footer={
        <Button variant="secondary" onClick={() => setOpen(false)}>
          {t('app.shortcuts.close')}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {SCOPES.map(({ id, key }) => (
          <section key={id} aria-label={t(key)}>
            <h3 className="mb-2 text-sm font-semibold text-muted">{t(key)}</h3>
            <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
              {[...SHORTCUTS.filter((s) => s.scope === id).map((s) => ({ id: s.id, keys: s.keys, label: loc(s.label, lang) })), ...(id === 'global' ? stepItems : [])].map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-4 py-2 text-md">
                  <span>{s.label}</span>
                  <span dir="ltr" className="flex shrink-0 items-center gap-1">
                    {s.keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            {id === 'global' && <p className="mt-2 text-xs text-muted">{t('app.shortcuts.altNote')}</p>}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
