export interface RegistryRow {
  id: string;
  area: string;
  path: string;
  owner: string;
  chrome: string;
  file: string;
}
export const REGISTRY_FILE: string;
export function parseRegistry(source?: string): RegistryRow[];
export function selectScreens(screens: RegistryRow[], only: string): RegistryRow[];
export function shotName(screen: Pick<RegistryRow, 'area' | 'id'>, job: { theme: string; lang: string; state: string; density: string }): string;
