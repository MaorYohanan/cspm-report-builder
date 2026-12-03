import type { useI18n } from '../../../i18n';
import type { MemoryContext, MemoryNote } from './memoryEffects';
import type { MemorySync } from './useMemorySync';
import type { MockFlags } from './mockFlags';
import type { WorkFinding, Workspace } from './model';

type I18n = ReturnType<typeof useI18n>;

/**
 * Everything the Findings action hooks (`useEditorActions`, `useBulkActions`, `useDismissActions`, `useEnrichActions`,
 * `useDuplicateActions`) read from the workspace. The workspace builds ONE of these per render and hands it to each hook,
 * so the data source behind `list` / `ws` can be swapped without touching any hook signature.
 */
export interface WorkspaceCtx {
  /** The findings as the workspace sees them (the data source). */
  list: WorkFinding[];
  /** The edit operations on `list` (replace / patch / dismiss / restore / remove / upsert). */
  ws: Workspace;
  byId: (id: string) => WorkFinding | undefined;
  /** The finding shown in the detail pane (the active id, else the first row). */
  active: WorkFinding | null;
  /** The explicitly chosen id (URL `finding` param or a click), `null` when none. */
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  selected: ReadonlySet<string>;
  /** `selected` as an ordered list of ids that still exist. */
  selectedIds: string[];
  setSelected: (next: ReadonlySet<string>) => void;
  /** The id to move to when `ids` leave the list (next row, else the previous one). */
  neighbourOf: (ids: readonly string[]) => string | null;
  /** Success toast with an Undo button that puts `snapshot` back. */
  withUndo: (message: string, snapshot: WorkFinding[]) => void;
  /** Append what Product Memory did (`notes`) to a toast message. */
  memoryLine: (message: string, notes: ReadonlyArray<MemoryNote | null>) => string;
  memoryCtx: MemoryContext;
  /** Package D: plans and sends the Product Memory side effects of an action (see `useMemorySync`). One instance per workspace. */
  memory: MemorySync;
  /** Mock-only switches (`?product=none`, `?memory=fail`, `?dups=...`). */
  flags: MockFlags;
  canWrite: boolean;
  aiEnabled: boolean;
  aiModel: string;
  t: I18n['t'];
  tp: I18n['tp'];
  n: I18n['n'];
}
