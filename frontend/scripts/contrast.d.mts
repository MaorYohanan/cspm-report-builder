export interface ContrastRow {
  cat: string;
  fg: string;
  bg: string;
  min: number;
  ratio: number;
  pass: boolean;
}
export type ThemeTokens = Record<string, string>;
export type EvalResult = Record<string, { rows: ContrastRow[]; missing: string[] }>;
export const THEMES_DIR: string;
export function parseThemes(dir?: string): Record<string, ThemeTokens>;
export function luminance(hex: string): number;
export function ratio(a: string, b: string): number;
export function pairs(): [string, string, string, number][];
export function evaluate(themes?: Record<string, ThemeTokens>): EvalResult;
export function failures(result: EvalResult): string[];
export function matrix(result: EvalResult): string;
export function lab(hex: string): [number, number, number];
export function deltaE(a: string, b: string): number;
export const ROW_STATES: Record<string, string>;
export const ROW_STATE_MIN_DE: number;
export function rowStateDistances(tokens: ThemeTokens): [string, string, number][];
export const SOFT_VS_LIGHT_MIN_DE: Record<string, number>;
export function softDistinctnessFailures(themes?: Record<string, ThemeTokens>): string[];
