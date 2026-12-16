import { capResourceLine, mergeSecretReference } from '@legacy/resource-cap.js';
import { syncNamespaceLine } from '@legacy/pod-namespace.js';
import type { LegacyFinding } from '../report/legacy';
import type { BuildContext, EolAggregate } from './buildApi';
import {
  eapmRoleFromDescription,
  entityLineIndex,
  existingListedResources,
  getSecrPaths,
  reconcileProjectLine,
  resolveAccountIds,
  subscriptionLineIndex,
  txt,
  obj,
  uniqueTruthy,
  writeSecrPaths,
} from './build/common';
import { capEolLines, EOL_FULL_LINES_KEY, EOL_LINES_CAP, isEolComponentLine, isEolMoreLine } from './eolLines';
import { itemListedResourceName, itemSubscriptionName, listedResourceName } from './extract';
import type { WizNode, WizQueryTypeId } from './types';

/**
 * The title-dedupe merges of the Wiz import (Phase 6, P1b): faithful ports of `static/js/src/wizi.js` 1301-1319 / 3783-3802 (SECR pre-merge),
 * 1338-1446 / 4200-4298 (merge into an existing finding) and 3868-3878 (EOL merge). Every function MUTATES the working copy it is handed (the pipeline cloned it).
 * The legacy query and bulk versions of each are identical, so one function serves both paths.
 */

/** `s.split(',').map(trim)` of an owner field (`''` -> no names). */
const ownerNames = (owner: unknown): string[] => (typeof owner === 'string' && owner ? owner.split(',').map((s) => s.trim()) : []);

/**
 * EAPM: findings of one title (a group that holds SEVERAL roles gets one Wiz finding per role, all named alike) fold into one finding; each node's role /
 * policy (written in its description) joins the `Role:` / `Policy:` line instead of being lost. Mutates `target.technical`.
 */
function mergeEapmRoles(target: LegacyFinding, nodes: readonly WizNode[]): void {
  for (const n of nodes) {
    const item = obj(n);
    const role = eapmRoleFromDescription(item.description, obj(obj(item.principal).graphEntity).name);
    if (!role) continue;
    const prefix = role.label + ': ';
    const at = target.technical.findIndex((l) => typeof l === 'string' && l.startsWith(prefix));
    if (at >= 0) {
      const have = (target.technical[at] ?? '').slice(prefix.length).split(', ');
      if (!have.includes(role.value)) target.technical[at] = prefix + [...have, role.value].join(', ');
      continue;
    }
    const after = target.technical.findIndex((l) => typeof l === 'string' && l.startsWith('Principal Type:'));
    const pos = after >= 0 ? after + 1 : entityLineIndex(target.technical) + 1;
    target.technical.splice(pos, 0, prefix + role.value);
  }
}

/**
 * The SECR pre-merge: SECR findings sharing a lower-cased title are folded into the first of them (paths unioned) and the others are consumed.
 * Returns the indexes (ascending, into `findings`) of the consumed findings.
 *
 * Deliberate difference from legacy: the legacy loop tests `if (!secrByTitle[key])` where the map value is a REPORT index, so when the first SECR finding of
 * the report is at index 0 the check is true again for its twin, the twin replaces it in the map and nothing is folded (the duplicates survive). This port
 * folds them, which is what the code's comment says it does. (Only the SECR findings are passed in, so the quirk cannot be reproduced and would not be wanted.)
 */
export function premergeSecr(findings: LegacyFinding[]): number[] {
  const firstByTitle = new Map<string, LegacyFinding>();
  const consumed: number[] = [];
  findings.forEach((f, i) => {
    const key = (typeof f.title === 'string' ? f.title : '').toLowerCase();
    const keep = firstByTitle.get(key);
    if (!keep) {
      firstByTitle.set(key, f);
      return;
    }
    const paths = getSecrPaths(keep);
    for (const p of getSecrPaths(f)) if (!paths.includes(p)) paths.push(p);
    writeSecrPaths(keep, paths);
    consumed.push(i);
  });
  return consumed;
}

/**
 * BULK ONLY: an "End of Life" finding already exists: the aggregate's technical lines that are not in it yet are appended and its owner gets the new
 * subscription names. Nothing else changes (no Subscription line, no Reference), like legacy.
 */
export function mergeEol(target: LegacyFinding, aggregate: EolAggregate, _ctx: BuildContext): void {
  void _ctx;
  const stored = target[EOL_FULL_LINES_KEY];
  const shown = target.technical.filter(isEolComponentLine);
  const known = Array.isArray(stored) ? (stored as string[]) : shown; // BL-74: the whole list when the shown one was cut
  const all = known.slice();
  for (const line of aggregate.techLines) if (!all.includes(line)) all.push(line);
  if (all.length <= EOL_LINES_CAP && !Array.isArray(stored)) {
    for (const line of aggregate.techLines) if (!target.technical.includes(line)) target.technical.push(line);
  } else {
    // Over the cap: rewrite the component block (first N + "and N more") where it was, keep every other line
    const at = target.technical.findIndex((l) => isEolComponentLine(l) || isEolMoreLine(l));
    const rest = target.technical.filter((l) => !isEolComponentLine(l) && !isEolMoreLine(l));
    const block = capEolLines(all, target.technical.some((l) => l.startsWith('Reference:')));
    rest.splice(at < 0 ? 0 : at, 0, ...block);
    target.technical = rest;
    if (all.length > EOL_LINES_CAP) target[EOL_FULL_LINES_KEY] = all;
    else delete target[EOL_FULL_LINES_KEY];
  }
  const subs = ownerNames(target.owner);
  for (const s of aggregate.subscriptions) if (!subs.includes(s)) subs.push(s);
  target.owner = subs.filter(Boolean).join(', ');
}

/**
 * A group whose first node's title matches an existing finding (or one this import already created): the nodes' resources, owner / Subscription line,
 * SECR paths and Reference join that finding instead of a new one.
 */
export function mergeIntoExisting(target: LegacyFinding, queryType: WizQueryTypeId, nodes: readonly WizNode[], ctx: BuildContext): void {
  const newResources = uniqueTruthy(nodes.map((n) => itemListedResourceName(n, queryType)));
  const newSubscriptions = uniqueTruthy(nodes.map((n) => itemSubscriptionName(n, queryType)));

  const lineAt = entityLineIndex(target.technical);
  const existingResources = existingListedResources(target, (name) => listedResourceName(name, queryType));
  const allResources = existingResources.slice();
  for (const r of newResources) if (!allResources.includes(r)) allResources.push(r);

  const existingSubscriptions = ownerNames(target.owner);
  const allSubscriptions = existingSubscriptions.slice();
  for (const s of newSubscriptions) if (!allSubscriptions.includes(s)) allSubscriptions.push(s);

  // Entity / Resource line: only when resources were added
  if (allResources.length > existingResources.length) {
    if (lineAt >= 0) {
      const prefix = (target.technical[lineAt] ?? '').split(':')[0];
      target.technical[lineAt] = prefix + ': ' + allResources.join(', ');
      capResourceLine(target, allResources);
      reconcileProjectLine(target);
    } else if (allResources.length > 0) {
      target.technical.unshift('Affected Resources: ' + allResources.join(', '));
      capResourceLine(target, allResources);
    }
  }

  // Pod namespaces of the new nodes join the finding's Namespace line
  syncNamespaceLine(target, nodes, queryType, true, existingResources.length > 0);

  // Owner (and the Subscription / Account line) when subscriptions were added
  if (allSubscriptions.length > existingSubscriptions.length) {
    target.owner = allSubscriptions.join(', ');
    const at = subscriptionLineIndex(target.technical);
    if (at >= 0) {
      const prefix = (target.technical[at] ?? '').split(':')[0];
      target.technical[at] = prefix + ': ' + allSubscriptions.join(', ');
    }
  }

  if (queryType === 'excessiveAccessFindings') mergeEapmRoles(target, nodes);

  // SECR: the paths of the new nodes, and the Wiz secret-findings Reference line extended with their resources / accounts
  if (queryType === 'secretInstances') {
    const existingPaths = getSecrPaths(target);
    const merged = existingPaths.slice();
    for (const n of nodes) {
      const p = txt(obj(n).path);
      if (p && !merged.includes(p)) merged.push(p);
    }
    if (merged.length > existingPaths.length) writeSecrPaths(target, merged);
    mergeSecretReference(target, nodes, resolveAccountIds('secretInstances', nodes, newSubscriptions, ctx));
  }
}
