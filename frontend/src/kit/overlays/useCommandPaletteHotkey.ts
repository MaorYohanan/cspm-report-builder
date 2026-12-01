import { useHotkeys } from '../forms/useHotkeys';

/** Ctrl/Cmd+K toggles the palette from anywhere, including inside inputs. */
export function useCommandPaletteHotkey(onToggle: () => void, enabled = true): void {
  useHotkeys(
    'mod+k',
    (e) => {
      e.preventDefault();
      onToggle();
    },
    { allowInInputs: true, enabled },
  );
}
