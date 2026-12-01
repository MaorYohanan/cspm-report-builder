import { useMemo } from 'react';
import { useI18n, type MessageKey } from '../i18n';
import { useKeepParams } from '../kit/layout';
import { CommandPalette, type PaletteGroup, type PaletteItem } from '../kit/overlays';
import type { KitIconName } from '../kit/forms/icons';
import { PALETTE_ENTRIES, loc, type PaletteEntry } from '../mocks';
import { SCREEN_AREAS, screensOfArea, type ScreenDef } from '../screens/registry';
import { isProductPage } from '../screens/_layouts/nav';
import { ORDER, REPORT_STEP_PATHS } from '../screens/_layouts/reportSteps';
import { useProductParam } from '../screens/_lib/useProductParam';
import { useScreenState } from '../screens/_lib/useScreenState';
import { useShellStore } from './shellStore';

const GROUPS: Array<{ id: Exclude<PaletteEntry['group'], 'pages'>; key: MessageKey }> = [
  { id: 'actions', key: 'app.palette.group.actions' },
  { id: 'products', key: 'app.palette.group.products' },
  { id: 'findings', key: 'app.palette.group.findings' },
];

const ICON: Partial<Record<PaletteEntry['group'], KitIconName>> = { actions: 'plus' };

/** The fixtures send "Add a finding" to the bare edit route; the palette opens the slide-over in add mode. */
const TARGET_OVERRIDE: Record<string, string> = { 'act-new-finding': '/mock/report/findings/edit?mode=add' };

/**
 * Command palette: ALL pages (every registry screen, grouped by area, admin pages only for admins), then the actions,
 * products and most severe findings of the fixtures. Selecting an item navigates for real and keeps ?role/?state.
 * The page list comes from the screen registry, so a new screen shows up here without touching this file.
 */
export function AppPalette() {
  const { t, lang, n } = useI18n();
  const { navigate } = useKeepParams();
  const { isAdmin } = useScreenState();
  const { product } = useProductParam();
  const open = useShellStore((s) => s.paletteOpen);
  const setOpen = useShellStore((s) => s.setPaletteOpen);
  const setShortcutsOpen = useShellStore((s) => s.setShortcutsOpen);

  const groups = useMemo<PaletteGroup[]>(() => {
    const page = (s: ScreenDef): PaletteItem => {
      const known = PALETTE_ENTRIES.find((e) => e.group === 'pages' && e.to?.split('?')[0] === s.path);
      const target = isProductPage(s.id) ? `${s.path}?product=${product.id}` : s.path;
      return {
        id: `page-${s.id}`,
        label: loc(s.title, lang),
        keywords: [...(known?.keywords ?? []), s.title.he, s.title.en, t(`scr.area.${s.area}`)],
        ...(isProductPage(s.id) ? { secondary: product.name } : {}),
        ...(known?.shortcut ? { shortcut: known.shortcut } : {}),
        onSelect: () => navigate(target),
      };
    };
    const pageGroups: PaletteGroup[] = SCREEN_AREAS.filter((a) => a !== 'auth' && (a !== 'admin' || isAdmin)).map((area) => ({
      id: `pages-${area}`,
      heading: t('scr.nav.palette.pagesIn', { area: t(`scr.area.${area}`) }),
      items: screensOfArea(area).map(page),
    }));
    const entryGroups = GROUPS.map(({ id, key }) => ({
      id,
      heading: t(key),
      items: PALETTE_ENTRIES.filter((e) => e.group === id).map<PaletteItem>((e) => {
        const icon = ICON[id];
        const to = TARGET_OVERRIDE[e.id] ?? e.to;
        return {
          id: e.id,
          label: loc(e.label, lang),
          keywords: [...e.keywords, e.label.he, e.label.en],
          ...(e.code ? { code: e.code } : {}),
          ...(e.shortcut ? { shortcut: e.shortcut } : {}),
          ...(icon ? { icon } : {}),
          onSelect: () => {
            if (to) navigate(to);
            else setShortcutsOpen(true);
          },
        };
      }),
    }));
    const stepGroup: PaletteGroup = {
      id: 'report-steps',
      heading: t('steps.label'),
      items: ORDER.map<PaletteItem>((id, i) => {
        const label = t('scr.nav.goStep', { n: n(i + 1), step: t(`steps.${id}`) });
        return { id: `step-${id}`, label, keywords: [t(`steps.${id}`), `step ${i + 1}`, 'שלב', 'step'], shortcut: ['Alt', String(i + 1)], icon: 'chevronEnd' as KitIconName, onSelect: () => navigate(REPORT_STEP_PATHS[id]) };
      }),
    };
    const [actions, ...rest] = entryGroups;
    return [...(actions ? [actions] : []), stepGroup, ...pageGroups, ...rest];
  }, [t, lang, n, navigate, setShortcutsOpen, isAdmin, product.id, product.name]);

  return <CommandPalette open={open} onOpenChange={setOpen} groups={groups} />;
}
