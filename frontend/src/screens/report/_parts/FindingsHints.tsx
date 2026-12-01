import { useShellStore } from '../../../app/shellStore';
import { useI18n } from '../../../i18n';
import { Kbd } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';

const HINTS = [
  ['J', 'K', 'scr.report-findings.hints.move'],
  ['E', null, 'scr.report-findings.hints.edit'],
  ['D', null, 'scr.report-findings.hints.dismiss'],
  ['X', null, 'scr.report-findings.hints.select'],
  ['/', null, 'scr.report-findings.hints.search'],
] as const;

/**
 * Keyboard hints of the Findings step, hosted by the sticky step bar (the one bottom bar of the page). They need room:
 * when the bar is narrower than the container breakpoint they collapse into a "?" button that opens the shortcuts help.
 */
export function FindingsHints() {
  const { t } = useI18n();
  const show = useShellStore((s) => s.setShortcutsOpen);
  return (
    <>
      <ul aria-label={t('scr.report-findings.hints.label')} data-testid="findings-hints" className="m-0 hidden list-none items-center gap-x-4 p-0 text-xs text-muted @min-[60rem]:flex">
        {HINTS.map(([k1, k2, key]) => (
          <li key={key} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span dir="ltr" className="inline-flex items-center gap-1">
              <Kbd>{k1}</Kbd>
              {k2 && <Kbd>{k2}</Kbd>}
            </span>
            {t(key)}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => show(true)}
        aria-label={t('scr.nav.bar.shortcuts')}
        aria-keyshortcuts="?"
        data-testid="findings-hints-help"
        className="kit-focus inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted [--kit-radius:var(--radius-md)] hover:bg-hover hover:text-heading @min-[60rem]:hidden"
      >
        <Icon name="keyboard" width={16} height={16} />
        <Kbd>?</Kbd>
      </button>
    </>
  );
}
