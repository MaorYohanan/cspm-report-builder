import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useI18n } from '../../i18n';
import { DENSITIES, LANGS, normalizeThemePref, THEME_PREFS, usePrefs, type Density, type Lang, type ThemePref } from '../../lib/prefs';
import { cx } from '../shared/cx';
import { AppLink } from './AppLink';
import { Icon } from './Icon';

export interface ProfileMenuLink {
  id: string;
  label: string;
  /** Route the item links to (a real anchor: middle-click and "open in new tab" work). Omit it for an action item (`onSelect`). */
  to?: string;
  /** Action item (no navigation): runs when chosen. Used by "view as". */
  onSelect?: () => void;
  /** Marks the option that is active now (aria-current + check). */
  current?: boolean;
}

export interface ProfileMenuSection {
  id: string;
  heading: string;
  links: ProfileMenuLink[];
}

export interface ProfileMenuProps {
  name: string;
  /** Role / team line under the name. */
  role?: string;
  /** Rail mode: only the avatar is visible (the name stays available to assistive tech). */
  collapsed?: boolean;
  /** Adds the "Keyboard shortcuts" item when provided. */
  onShowShortcuts?: () => void;
  /** Adds the "Change password" item when provided (local password sign-in). */
  onChangePassword?: () => void;
  /** Adds the "Sign out of other devices" item when provided (ends this account's other sessions; this one stays signed in). */
  onSignOutOthers?: () => void;
  /** Adds the "Sign out" item when provided. */
  onLogout?: () => void;
  /** Extra link sections at the end of the menu (the mock phase uses one for demo-only tools: role preview, screens index). */
  sections?: ProfileMenuSection[];
}

const ITEM = 'pick-item flex cursor-default items-center justify-between gap-3 rounded-sm px-3 py-2 text-sm text-ink outline-none';
const LABEL = 'px-3 pt-2 pb-1 text-xs font-semibold text-muted';

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? [parts[0], parts[parts.length - 1]] : [parts[0] ?? '']).map((p) => p?.charAt(0) ?? '').join('');
}

/**
 * Profile entry at the bottom of the sidebar. Opens a menu with theme, density, language (they change the real
 * preferences store) plus optional shortcuts-help and sign-out items. Radix gives roving focus, typeahead and Escape.
 */
export function ProfileMenu({ name, role, collapsed, onShowShortcuts, onChangePassword, onSignOutOthers, onLogout, sections }: ProfileMenuProps) {
  const { t } = useI18n();
  const theme = normalizeThemePref(usePrefs((s) => s.theme)) ?? 'light';
  const density = usePrefs((s) => s.density);
  const lang = usePrefs((s) => s.lang);
  const setTheme = usePrefs((s) => s.setTheme);
  const setDensity = usePrefs((s) => s.setDensity);
  const setLang = usePrefs((s) => s.setLang);

  const radio = (value: string, label: string) => (
    <DropdownMenu.RadioItem key={value} value={value} className={ITEM}>
      <span lang={value === 'he' || value === 'en' ? value : undefined}>{label}</span>
      <DropdownMenu.ItemIndicator>
        <Icon name="check" width={16} height={16} className="text-accent" />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  );

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className={cx(
          'flex w-full items-center gap-3 rounded-md border border-sidebar-border text-start text-sidebar-text transition-colors duration-[var(--dur-fast)] hover:bg-sidebar-hover data-[state=open]:bg-sidebar-hover',
          collapsed ? 'justify-center p-1.5' : 'p-2',
        )}
      >
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-pill bg-sidebar-active text-xs font-bold text-sidebar-strong">
          {initialsOf(name)}
        </span>
        <span className={cx('min-w-0 flex-1 leading-tight', collapsed && 'sr-only')}>
          <span className="block truncate text-sm font-semibold text-sidebar-strong">{name}</span>
          {role && <span className="block truncate text-xs text-sidebar-muted">{role}</span>}
        </span>
        {!collapsed && <Icon name="chevrons-up-down" width={16} height={16} className="text-sidebar-muted" />}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="start" sideOffset={8} collisionPadding={8} className="z-dropdown w-60 rounded-md border border-hairline bg-raised p-1 text-ink shadow-2">
          <DropdownMenu.Label className={LABEL}>{t('prefs.theme')}</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemePref)}>
            {THEME_PREFS.map((id) => radio(id, t(`theme.${id}`)))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-hairline" />
          <DropdownMenu.Label className={LABEL}>{t('prefs.density')}</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={density} onValueChange={(v) => setDensity(v as Density)}>
            {DENSITIES.map((id) => radio(id, t(`density.${id}`)))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-hairline" />
          <DropdownMenu.Label className={LABEL}>{t('prefs.language')}</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={lang} onValueChange={(v) => setLang(v as Lang)}>
            {LANGS.map((id) => radio(id, t(`lang.${id}`)))}
          </DropdownMenu.RadioGroup>
          {(onShowShortcuts || onChangePassword || onSignOutOthers || onLogout) && <DropdownMenu.Separator className="my-1 h-px bg-hairline" />}
          {onShowShortcuts && (
            <DropdownMenu.Item className={ITEM} onSelect={onShowShortcuts}>
              <span className="flex items-center gap-2">
                <Icon name="keyboard" width={16} height={16} className="text-muted" />
                {t('kit.layout.profile.shortcuts')}
              </span>
            </DropdownMenu.Item>
          )}
          {onChangePassword && (
            <DropdownMenu.Item className={ITEM} onSelect={onChangePassword} data-testid="profile-change-password">
              <span className="flex items-center gap-2">
                <Icon name="lock" width={16} height={16} className="text-muted" />
                {t('kit.layout.profile.changePassword')}
              </span>
            </DropdownMenu.Item>
          )}
          {onSignOutOthers && (
            <DropdownMenu.Item className={ITEM} onSelect={onSignOutOthers} data-testid="profile-sign-out-others">
              <span className="flex items-center gap-2">
                <Icon name="ban" width={16} height={16} className="text-muted" />
                {t('kit.layout.profile.signOutOthers')}
              </span>
            </DropdownMenu.Item>
          )}
          {onLogout && (
            <DropdownMenu.Item className={ITEM} onSelect={onLogout}>
              <span className="flex items-center gap-2">
                <Icon name="logout" directional width={16} height={16} className="text-muted" />
                {t('kit.layout.profile.logout')}
              </span>
            </DropdownMenu.Item>
          )}
          {sections?.map((section) => (
            <div key={section.id} role="group" aria-label={section.heading}>
              <DropdownMenu.Separator className="my-1 h-px bg-hairline" />
              <DropdownMenu.Label className={LABEL}>{section.heading}</DropdownMenu.Label>
              {section.links.map((link) =>
                link.to === undefined ? (
                  <DropdownMenu.Item key={link.id} className={ITEM} onSelect={link.onSelect} aria-current={link.current ? 'true' : undefined} data-testid={`profile-${link.id}`}>
                    <span>{link.label}</span>
                    {link.current && <Icon name="check" width={16} height={16} className="text-accent" />}
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.Item key={link.id} asChild className={ITEM}>
                    <AppLink to={link.to} aria-current={link.current ? 'true' : undefined}>
                      <span>{link.label}</span>
                      {link.current && <Icon name="check" width={16} height={16} className="text-accent" />}
                    </AppLink>
                  </DropdownMenu.Item>
                ),
              )}
            </div>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
