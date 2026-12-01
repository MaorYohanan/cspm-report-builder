import { AppShell as KitAppShell } from '../kit/layout/AppShell';
import { useShellChrome } from '../app/useShellChrome';

/** Route-bound shell of the non-mock routes, wired to the palette, shortcuts help and topbar slots. */
export function AppShell() {
  const { onOpenPalette, onShowShortcuts, topbarSlots } = useShellChrome();
  return <KitAppShell onOpenPalette={onOpenPalette} onShowShortcuts={onShowShortcuts} topbarSlots={topbarSlots} />;
}
