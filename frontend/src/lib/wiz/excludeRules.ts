import { itemPaths } from './extract';
import type { WizRuleInput, WizRuleType } from './types';

/**
 * Port of the matcher of `static/js/src/exclude_rules.js` (`isExcludedByRules`, `parseRulePair`, `getWiziItemPaths`; plan A1). The legacy file cannot be imported
 * (it needs the DOM modules), so the pure part lives here; `excludeRules.test.ts` runs both on one case table. Python twin: `backend/services/exclude_matching.py`.
 *
 * NOT for direct use: the ONLY caller in `src/` (besides tests) is `filters.ts` (`classify`), so no import path can skip the built-in filter or the rule
 * order (`filters.guard.test.ts` greps for it). Screens ask `classify` / `exclusionOf`.
 *
 * Semantics (all kept from the legacy file):
 *  - only ACTIVE rules apply; value and pattern are compared lower-cased; a regex runs with the ignore-case flag against the lower-cased value;
 *  - `title` / `category` rules test the item title / category; legacy `path` excludes the item when ANY of its paths matches;
 *  - a PAIR rule (`title_resource`, `title_path`, `title_namespace`) needs its title pattern AND a second pattern to match: the resource name, ANY path, or the
 *    pod namespace. A multi-value rule lists several second patterns, EACH WITH ITS OWN method, and matches when ANY of them matches (the title always uses the
 *    rule's method). An item without that second value (no resource, no path, no namespace) never matches, and an EMPTY second pattern never matches;
 *  - an invalid regex is SKIPPED (the rule matches nothing; legacy logged a warning, this port stays quiet), an unknown operator matches nothing;
 *  - a rule flagged `malformed` (the API adapter could not read its pair JSON or its field) matches nothing, like the server does at scan time.
 */

export type WizPairRuleType = 'title_resource' | 'title_path' | 'title_namespace';
/** pair type -> key of its second pattern (`_PAIR_KEYS`; Python `PAIR_KEYS`). */
export const WIZ_PAIR_KEYS: Readonly<Record<WizPairRuleType, 'resource' | 'path' | 'namespace'>> = {
  title_resource: 'resource',
  title_path: 'path',
  title_namespace: 'namespace',
};

const isPairType = (t: WizRuleType): t is WizPairRuleType => t in WIZ_PAIR_KEYS;

/** One second pattern with the method it is tested with. */
export interface RuleValueInput {
  operator: WizRuleInput['operator'];
  value: string;
}

export interface RulePair {
  title: string;
  /** The first second pattern (the legacy single value; the rest is in `seconds`). */
  second: string;
  /** Every second pattern with its method (a legacy single value carries the rule's method). At least one. */
  seconds: RuleValueInput[];
}

const OPERATORS: ReadonlySet<string> = new Set(['startsWith', 'contains', 'regex']);
const MAX_VALUES = 20;

/** Python `pair_second_values`: a non-empty string (the rule's method) or 1..20 `{operator, value}` objects (exactly those keys, a known method, a non-blank value), else null. */
function secondValuesOf(raw: unknown, ruleOperator: WizRuleInput['operator']): RuleValueInput[] | null {
  if (typeof raw === 'string') return raw ? [{ operator: ruleOperator, value: raw }] : null;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_VALUES) return null;
  const out: RuleValueInput[] = [];
  for (const entry of raw as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
    const e = entry as Record<string, unknown>;
    const keys = Object.keys(e);
    if (keys.length !== 2 || !keys.includes('operator') || !keys.includes('value')) return null;
    if (typeof e.operator !== 'string' || !OPERATORS.has(e.operator) || typeof e.value !== 'string' || !e.value.trim()) return null;
    out.push({ operator: e.operator as WizRuleInput['operator'], value: e.value });
  }
  return out;
}

/** Legacy `_parsePair` (extended): `{"title":..., "<key>": string | [{operator, value}]}` JSON text (the wire form of `pattern`), else null. */
function parsePairJson(pattern: string, key: string, ruleOperator: WizRuleInput['operator']): RulePair | null {
  try {
    const p: unknown = JSON.parse(pattern);
    if (typeof p === 'object' && p !== null) {
      const rec = p as Record<string, unknown>;
      const title = rec.title;
      const seconds = secondValuesOf(rec[key], ruleOperator);
      if (typeof title === 'string' && title && seconds?.[0]) return { title, second: seconds[0].value, seconds };
    }
  } catch {
    /* not JSON */
  }
  return null;
}

/**
 * `parseRulePair`: the two patterns of a pair rule, or null (not a pair rule, a malformed one, or one whose second pattern is empty).
 * Reads BOTH shapes of a rule: the structured one of `FilterRuleLive` (first pattern in `pattern`, second in `path` | `resource` | `namespace`, or the whole list in
 * `seconds`) and the raw wire one of the legacy cache (`pattern` holds the JSON `{"title":..,"<key>":..}`, no second field).
 */
export function parseRulePair(rule: WizRuleInput): RulePair | null {
  if (!isPairType(rule.type) || rule.malformed) return null;
  const key = WIZ_PAIR_KEYS[rule.type];
  const second = rule[key];
  if (rule.seconds?.length && rule.seconds.every((s) => OPERATORS.has(s.operator) && s.value.trim())) {
    return rule.pattern ? { title: rule.pattern, second: rule.seconds[0]?.value ?? '', seconds: rule.seconds.map((s) => ({ operator: s.operator, value: s.value })) } : null;
  }
  if (typeof second === 'string' && second !== '') return rule.pattern ? { title: rule.pattern, second, seconds: [{ operator: rule.operator, value: second }] } : null;
  return parsePairJson(rule.pattern, key, rule.operator);
}

/** `getWiziItemPaths` under its legacy name (the implementation is `itemPaths` of extract.ts). */
export const getWiziItemPaths = itemPaths;

/* regex cache: the same few patterns run against thousands of nodes */
const REGEX_CACHE = new Map<string, RegExp | null>();
const REGEX_CACHE_MAX = 500;
function compile(pattern: string): RegExp | null {
  const hit = REGEX_CACHE.get(pattern);
  if (hit !== undefined) return hit;
  let rx: RegExp | null;
  try {
    rx = new RegExp(pattern, 'i');
  } catch {
    rx = null;
  }
  if (REGEX_CACHE.size >= REGEX_CACHE_MAX) REGEX_CACHE.clear();
  REGEX_CACHE.set(pattern, rx);
  return rx;
}

/** `_matchValue`: one value against one pattern with the rule's operator. */
function matchValue(operator: WizRuleInput['operator'], value: string | null | undefined, rawPattern: string): boolean {
  const v = (value || '').toLowerCase();
  const pattern = rawPattern.toLowerCase();
  if (operator === 'startsWith') return v.startsWith(pattern);
  if (operator === 'contains') return v.includes(pattern);
  if (operator === 'regex') return compile(rawPattern)?.test(v) ?? false;
  return false;
}

/** What a rule is tested against: one raw node, already read through the extractors. */
export interface RuleSubject {
  title: string;
  category: string;
  paths: readonly string[];
  resource: string | null | undefined;
  namespace: string | null | undefined;
}

/** `_matchesRule`: does ONE rule (active or not: the caller filters) match the subject? */
export function matchRule(rule: WizRuleInput, subject: RuleSubject): boolean {
  if (isPairType(rule.type)) {
    const pair = parseRulePair(rule);
    if (!pair || !matchValue(rule.operator, subject.title, pair.title)) return false;
    // title AND any value of the second kind; an empty value (no resource / no namespace / no path) never matches
    // Python parity: ONE invalid regex (in the title or in any value) makes the server skip the whole rule, so it matches nothing here either.
    if (pair.seconds.some((s) => s.operator === 'regex' && compile(s.value) === null)) return false;
    const seconds: ReadonlyArray<string | null | undefined> = rule.type === 'title_path' ? subject.paths : [rule.type === 'title_namespace' ? subject.namespace : subject.resource];
    return seconds.some((v) => !!v && pair.seconds.some((s) => matchValue(s.operator, v, s.value)));
  }
  if (rule.malformed) return false;
  if (rule.type === 'path') return subject.paths.some((p) => matchValue(rule.operator, p, rule.pattern));
  return matchValue(rule.operator, rule.type === 'title' ? subject.title : subject.category, rule.pattern);
}

/** The first ACTIVE rule that matches, else null (the id is what the exclusion reason reports). */
export function firstMatchingRule(rules: readonly WizRuleInput[], subject: RuleSubject): WizRuleInput | null {
  for (const rule of rules) if (rule.active && matchRule(rule, subject)) return rule;
  return null;
}

/** `isExcludedByRules(itemTitle, itemCategory, itemPaths, itemResource, itemNamespace)` over a rule list (the legacy cache is replaced by the argument). */
export function isExcludedByRules(
  rules: readonly WizRuleInput[],
  title: string,
  category: string,
  paths: readonly string[] | null | undefined,
  resource: string | null | undefined,
  namespace?: string | null,
): boolean {
  return firstMatchingRule(rules, { title, category, paths: paths ?? [], resource, namespace }) !== null;
}
