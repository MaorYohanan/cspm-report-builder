import type { WizAccount, WizScopeInput } from '../../../api/domain';
import { itemSubscriptionName } from '../../../lib/wiz/extract';
import { WIZ_UNSCOPED } from '../../../lib/wiz/registry';
import type { WizItem, WizQueryTypeId, WizResolvedSubscription } from '../../../lib/wiz/types';

/**
 * The subscription field of the page, in the live shape: the TYPED text (`subscription`) plus the cloud account it was picked from (`pick`). The ids of a pick are sent
 * to the server only while the text still equals the picked name (`api/adapters` `wizScopeFields`); anything else is free text that the server resolves itself.
 */
export type WizScope = WizScopeInput;

export type ScopeState = 'none' | 'picked' | 'resolved' | 'unresolved';

export const pickOf = (a: WizAccount): NonNullable<WizScopeInput['pick']> => ({ id: a.id, name: a.name, externalId: a.externalId });

/** A pick that is still valid: it belongs to the text now in the field. */
export const isPicked = (scope: WizScope | null): boolean => !!scope && !!scope.pick && scope.pick.name === scope.subscription.trim();

/** The scope of an account chosen from the list. */
export const scopeOfAccount = (a: WizAccount): WizScope => ({ subscription: a.name, pick: pickOf(a) });

/** A name typed as free text (no pick). */
export const scopeOfText = (text: string): WizScope => ({ subscription: text, pick: null });

const matches = (a: WizAccount, q: string): boolean => a.name.toLowerCase().includes(q) || a.externalId.toLowerCase().includes(q);

/** The accounts a typed text finds, in list order. */
export function accountsMatching(accounts: readonly WizAccount[], text: string): WizAccount[] {
  const q = text.trim().toLowerCase();
  return q === '' ? [...accounts] : accounts.filter((a) => matches(a, q));
}

/**
 * How the server will treat the field (a hint BEFORE any fetch; the server's own `warning` after one): `picked` (ids sent), `resolved` (free text that matches an account
 * of the list), `unresolved` (matches none: the results are NOT narrowed), `none` (blank, or the list is not known: nothing to say).
 */
export function scopeState(scope: WizScope | null, accounts: readonly WizAccount[] | null): ScopeState {
  const text = scope?.subscription.trim() ?? '';
  if (text === '') return 'none';
  if (isPicked(scope)) return 'picked';
  if (accounts === null) return 'none';
  return accountsMatching(accounts, text).length > 0 ? 'resolved' : 'unresolved';
}

/** `?sub=` of the prefill link: an account of the list (by id, name or external id) becomes a picked scope, other text stays a typed name. */
export function scopeFromParam(raw: string | null, accounts: readonly WizAccount[] | null): WizScope | null {
  const text = raw?.trim() ?? '';
  if (text === '') return null;
  const lower = text.toLowerCase();
  const account = accounts?.find((a) => a.id === text || a.name.toLowerCase() === lower || a.externalId.toLowerCase() === lower);
  return account ? scopeOfAccount(account) : scopeOfText(text);
}

/**
 * What the server resolved a field to, for the import (`_sourceSubscription`, the Wiz reference): empty when the server found nothing, the account when picked,
 * the matching accounts of the list for free text, `null` when the field is blank or nothing can be said yet.
 */
export function resolvedFor(scope: WizScope | null, accounts: readonly WizAccount[] | null, unresolvedByServer: boolean): WizResolvedSubscription | null {
  if (!scope || scope.subscription.trim() === '') return null;
  if (unresolvedByServer) return { ids: [], externalIds: [], names: [] };
  const list = isPicked(scope) && scope.pick ? [{ id: scope.pick.id, externalId: scope.pick.externalId, name: scope.pick.name }] : accounts ? accountsMatching(accounts, scope.subscription) : [];
  if (list.length === 0) return null;
  return { ids: list.map((a) => a.id), externalIds: list.map((a) => a.externalId).filter(Boolean), names: list.map((a) => a.name) };
}

/**
 * Decision D3: a query type Wiz cannot scope to a subscription (software supply chain: `WIZ_UNSCOPED`) comes back for the whole tenant. The server now narrows it itself
 * (`narrow_ssc_to_subscription`); this is the second guard. A node is kept when its subscription name (`itemSubscriptionName`, stamped by the server) OR its external id
 * (`resource.subscription.externalId`: on this type Wiz only returns the external id) is one the server resolved. Nothing is narrowed when the server resolved neither (the
 * results are not narrowed for any type then, and the screen says so), and every other type is left as the server answered it.
 */
export function narrowToSubscription(queryType: WizQueryTypeId, items: readonly WizItem[], resolved: WizResolvedSubscription | null): readonly WizItem[] {
  if (!WIZ_UNSCOPED.has(queryType) || !resolved || (resolved.names.length === 0 && resolved.externalIds.length === 0)) return items;
  const names = new Set(resolved.names);
  const externalIds = new Set(resolved.externalIds);
  return items.filter((item) => names.has(itemSubscriptionName(item.node, item.queryType)) || externalIds.has(nodeExternalId(item.node)));
}

const nodeExternalId = (node: unknown): string => {
  const sub = ((node as { resource?: { subscription?: { externalId?: unknown } } } | null)?.resource?.subscription ?? {}).externalId;
  return typeof sub === 'string' ? sub : '';
};
