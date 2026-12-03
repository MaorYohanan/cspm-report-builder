import { useMemo } from 'react';
import { useDataMode } from '../api/dataMode';
import { useProducts } from '../data';
import { useI18n, type MessageKey } from '../i18n';
import { useKeepParams } from '../kit/layout';
import { CommandPalette, type PaletteGroup, type PaletteItem } from '../kit/overlays';
import type { KitIconName } from '../kit/forms/icons';
import { PALETTE_ENTRIES, loc, type PaletteEntry } from '../mocks';
import { SCREEN_AREAS, screensOfArea, type ScreenDef } from '../screens/registry';
import { isProductPage } from '../screens/_layouts/nav';
import { ORDER } from '../screens/_layouts/reportSteps';
import { useProductParam } from '../screens/_lib/useProductParam';
import { useScreenState } from '../screens/_lib/useScreenState';
import { useHrefFor } from './hrefFor';
import { useShellStore } from './shellStore';

const GROUPS: Array<{ id: Exclude<PaletteEntry['group'], 'pages'>; key: MessageKey }> = [
  { id: 'actions', key: 'app.palette.group.actions' },
  { id: 'products', key: 'app.palette.group.products' },
  { id: 'findings', key: 'app.palette.group.findings' },
];

const ICON: Partial<Record<PaletteEntry['group'], KitIconName>> = { actions: 'plus' };

/** The fixtures send "Add a finding" to the bare edit route; the palette opens the slide-over in add mode. */
const ACTION_SCREEN: Record<string, readonly [screenId: string, params?: Record<string, string>]> = {
  'act-new-finding': ['report-finding-edit', { mode: 'add' }],
  'act-import': ['report-wiz-import', { mode: 'bulk' }],
  'act-export-pdf': ['report-export'],
};

/**
 * Command palette: ALL pages (every registry screen, grouped by area, admin pages only for admins), then the actions,
 * products and most severe findings of the fixtures. Selecting an item navigates for real and keeps ?role/?state.
 * The page list comes from the screen registry, so a new screen shows up here without touching this file.
 */
export function AppPalette() {
  const { t, lang, n } = useI18n();
  const { navigate } = useKeepParams();
  const { isAdmin } = useScreenState();
  const { product, productId } = useProductParam();
  const hrefFor = useHrefFor();
  const live = useDataMode() === 'live';
  const { data: liveProducts } = useProducts();
  const open = useShellStore((s) => s.paletteOpen);
  const setOpen = useShellStore((s) => s.setPaletteOpen);
  const setShortcutsOpen = useShellStore((s) => s.setShortcutsOpen);

  const groups = useMemo<PaletteGroup[]>(() => {
    const page = (s: ScreenDef): PaletteItem => {
      const known = PALETTE_ENTRIES.find((e) => e.group === 'pages' && e.to?.split('?')[0] === s.path);
      const target = hrefFor(s.id, isProductPage(s.id) ? { productId: product.id } : {});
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
      // Live: a product page needs a product in the address; without one it would only repeat the registry.
      items: screensOfArea(area)
        .filter((s) => !(live && isProductPage(s.id) && !productId))
        .map(page),
    }));
    // Live mode: the products are the real ones, and the fixture findings are not offered (the report workspace is not wired yet).
    const liveProductItems = (liveProducts ?? []).map<PaletteItem>((p) => ({ id: `prod-${p.id}`, label: p.name, keywords: [p.name, p.id, p.owner], code: p.id, onSelect: () => navigate(hrefFor('product-versions', { productId: p.id })) }));
    const entryGroups = GROUPS.map(({ id, key }) => ({
      id,
      heading: t(key),
      items: (live && id === 'products' ? [] : live && id === 'findings' ? [] : PALETTE_ENTRIES.filter((e) => e.group === id)).map<PaletteItem>((e) => {
        const icon = ICON[id];
        const screen = ACTION_SCREEN[e.id];
        const to = screen ? hrefFor(screen[0], screen[1]) : e.to;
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
      }).concat(live && id === 'products' ? liveProductItems : []),
    }));
    const stepGroup: PaletteGroup = {
      id: 'report-steps',
      heading: t('steps.label'),
      items: ORDER.map<PaletteItem>((id, i) => {
        const label = t('scr.nav.goStep', { n: n(i + 1), step: t(`steps.${id}`) });
        return { id: `step-${id}`, label, keywords: [t(`steps.${id}`), `step ${i + 1}`, 'שלב', 'step'], shortcut: ['Alt', String(i + 1)], icon: 'chevronEnd' as KitIconName, onSelect: () => navigate(hrefFor(`report-${id}`)) };
      }),
    };
    const [actions, ...rest] = entryGroups;
    return [...(actions ? [actions] : []), stepGroup, ...pageGroups, ...rest];
  }, [t, lang, n, navigate, setShortcutsOpen, isAdmin, product.id, product.name, hrefFor, live, liveProducts, productId]);

  return <CommandPalette open={open} onOpenChange={setOpen} groups={groups} />;
}
