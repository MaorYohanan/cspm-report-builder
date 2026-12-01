import type { RegistryRow } from './lib/registry-parse.mjs';
export interface ShootOptions {
  port: number;
  host: string;
  only: string;
  paths: string[];
  themes: string[];
  langs: string[];
  states: string[];
  density: string[];
  axe: boolean;
  strict: boolean;
  list: boolean;
  out: string;
  concurrency: number;
  viewport: { width: number; height: number };
  timeout: number;
}
export function parseArgs(argv: string[]): ShootOptions;
export function buildJobs(screens: RegistryRow[], opts: ShootOptions): Array<{ screen: RegistryRow; theme: string; lang: string; state: string; density: string }>;
export function main(argv?: string[]): Promise<number>;
