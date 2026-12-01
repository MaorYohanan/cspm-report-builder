import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { useI18n } from '../../i18n';
import { DENSITIES, LANGS, normalizeThemePref, THEME_PREFS, usePrefs, type Density, type Lang, type ThemePref } from '../../lib/prefs';
import { Icon } from './Icon';

const segmentItem =
  'min-h-[var(--control-h-sm)] px-3 text-sm font-medium text-muted transition-colors duration-[var(--dur-fast)] hover:bg-hover hover:text-ink data-[state=on]:bg-accent data-[state=on]:text-on-accent';

/** Stand-alone theme dropdown (the shell uses ProfileMenu; kept for isolated use and galleries). */
export function ThemeMenu() {
  const { t } = useI18n();
  const theme = normalizeThemePref(usePrefs((s) => s.theme)) ?? 'light';
  const setTheme = usePrefs((s) => s.setTheme);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="inline-flex min-h-[var(--control-h-sm)] items-center gap-2 rounded-md border border-control bg-input px-3 text-sm font-medium text-ink hover:bg-hover"
        aria-label={`${t('prefs.theme')}: ${t(`theme.${theme}`)}`}
      >
        <Icon name="palette" width={16} height={16} />
        {t(`theme.${theme}`)}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-dropdown min-w-44 rounded-md border border-hairline bg-raised p-1 text-ink shadow-2">
          <DropdownMenu.RadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemePref)}>
            {THEME_PREFS.map((id) => (
              <DropdownMenu.RadioItem
                key={id}
                value={id}
                className="pick-item flex cursor-default items-center justify-between gap-3 rounded-sm px-3 py-2 text-sm outline-none"
              >
                {t(`theme.${id}`)}
                <DropdownMenu.ItemIndicator>
                  <Icon name="check" width={16} height={16} className="text-accent" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function LanguageToggle() {
  const { t } = useI18n();
  const lang = usePrefs((s) => s.lang);
  const setLang = usePrefs((s) => s.setLang);
  return (
    <ToggleGroup.Root
      type="single"
      value={lang}
      onValueChange={(v) => v && setLang(v as Lang)}
      aria-label={t('prefs.language')}
      className="inline-flex overflow-hidden rounded-md border border-control bg-input"
    >
      {LANGS.map((l) => (
        <ToggleGroup.Item key={l} value={l} lang={l} className={segmentItem}>
          {t(`lang.${l}`)}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

export function DensityToggle() {
  const { t } = useI18n();
  const density = usePrefs((s) => s.density);
  const setDensity = usePrefs((s) => s.setDensity);
  return (
    <ToggleGroup.Root
      type="single"
      value={density}
      onValueChange={(v) => v && setDensity(v as Density)}
      aria-label={t('prefs.density')}
      className="inline-flex overflow-hidden rounded-md border border-control bg-input"
    >
      {DENSITIES.map((d) => (
        <ToggleGroup.Item key={d} value={d} className={segmentItem}>
          {t(`density.${d}`)}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
