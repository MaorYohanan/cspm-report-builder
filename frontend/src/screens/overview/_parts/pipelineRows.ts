import { scanDue, type PipelineRow, type Product, type ProductVersion } from '../../../mocks';

/** A pipeline row plus what the legacy table shows next to the name: the last PUBLISHED version. */
export interface PipelineViewRow extends PipelineRow {
  lastPublishedVersion: string | null;
  /** The product's own subscriptions (the scan dialog offers exactly these). */
  subscriptionIds: string[];
}

/**
 * Pipeline rows derived from the products store (status from the last PUBLISHED version, never from a draft), so a publish on the
 * Versions tab, a frequency change in the settings or a new product shows up here without a reload.
 */
export function pipelineRowsFrom(products: readonly Product[], versions: readonly ProductVersion[]): PipelineViewRow[] {
  return products.map((p) => {
    const own = versions.filter((v) => v.productId === p.id);
    const due = scanDue(p.lastPublishedAt, p.scanFrequency);
    return {
      productId: p.id,
      name: p.name,
      owner: p.owner,
      env: p.env,
      status: due.status,
      lastPublishedAt: p.lastPublishedAt,
      lastPublishedVersion: p.lastPublishedVersion,
      daysOverdue: due.daysOverdue,
      nextDue: due.nextDue,
      frequency: p.scanFrequency,
      subscriptionIds: p.subscriptionIds,
      risk: own.length > 0 ? p.risk : 0,
      tier: p.tier,
      trend: own.map((v) => v.risk),
    };
  });
}
