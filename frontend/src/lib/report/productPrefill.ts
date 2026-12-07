import type { DocMeta } from './doc';
import type { ReportDefaults } from './defaults';

/**
 * What a report started FROM A PRODUCT can fill in by itself (user request 2026-12-07, item g). Pure: the Details screen
 * applies the patch, nothing here reads a store or the network.
 *
 * Rules (decided by the user): the client IS the product name; the Details step is still shown, pre-filled; ONLY EMPTY
 * fields are written (never an edit of the user, never another product's text that is already there).
 *  - client            <- the product name (also over the value the saved profile put there)
 *  - subscriptionIds   <- the product's subscription ids (one per line, the stored format)
 *  - env               <- the product's environment when it is one of the four stages (free text stays out)
 *  - consultant / team / organisation / cloud / footer / cover note <- the profile saved with "save as defaults"
 *  - reportDate        <- today
 * The summary texts and the language of a saved profile are per report and are NOT copied.
 */
/** What the user answered in the "new check" dialog: it WINS over the product's own data and over what the report holds (they were just asked). */
export interface ProductChoice {
  subscriptionIds?: readonly string[];
  /** One of the four stages, or '' for none. */
  env?: string;
}

export interface ProductFacts {
  name: string;
  env: string;
  subscriptionIds: readonly string[];
}

const STAGES = ['prod', 'preprod', 'dev', 'test'] as const;
/** Fields a saved profile may fill; the others are product data or per-report text. */
const FROM_DEFAULTS = ['cloud', 'consultant', 'teamName', 'orgName', 'footerText', 'coverNote'] as const;

const empty = (v: string | null | undefined): boolean => (v ?? '').trim() === '';

/**
 * `switching` = the (still empty) report was about ANOTHER product until now: the three product-derived fields are then replaced too,
 * so a previous product's client / subscriptions never stay in this product's report. Everything else only fills what is empty.
 */
export function productPrefillPatch(meta: DocMeta, product: ProductFacts, defaults: ReportDefaults | null, today: string, switching = false, chosen?: ProductChoice): Partial<DocMeta> {
  const patch: Partial<DocMeta> = {};
  // A blank report already starts with the saved profile applied (store.ts), client / ids / env included: a value that is exactly the profile's
  // is not something the user typed for THIS report, so the product's own data replaces it.
  const open = (cur: string, saved: string | undefined): boolean => switching || empty(cur) || (saved !== undefined && cur === saved);
  if (open(meta.client, defaults?.client) && product.name.trim() !== '') patch.client = product.name.trim();
  const ids = product.subscriptionIds.map((s) => s.trim()).filter(Boolean);
  if (open(meta.subscriptionIds, defaults?.subscriptionIds) && ids.length > 0) patch.subscriptionIds = ids.join('\n');
  if (open(meta.env, defaults?.env)) {
    const tokens = product.env.split(',').map((e) => e.trim().toLowerCase());
    const stages = STAGES.filter((s) => tokens.includes(s));
    if (stages.length > 0) patch.env = stages.join(',');
    else if (switching) patch.env = '';
  }
  if (defaults) {
    for (const key of FROM_DEFAULTS) {
      const v = defaults[key];
      if (empty(meta[key]) && v !== undefined && v.trim() !== '') patch[key] = v;
    }
  }
  if (empty(meta.reportDate)) patch.reportDate = today;
  const picked = (chosen?.subscriptionIds ?? []).map((s) => s.trim()).filter(Boolean);
  if (picked.length > 0) patch.subscriptionIds = picked.join('\n');
  if (chosen?.env !== undefined) patch.env = chosen.env === '' || (STAGES as readonly string[]).includes(chosen.env) ? chosen.env : '';
  return patch;
}
