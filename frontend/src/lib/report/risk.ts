/**
 * The overall-risk text of a report (`meta.reportRisk`): the four Hebrew labels the PDF cover prints (legacy `#report-risk`
 * options). The label is DATA of the legacy format, not UI copy, so it is not translated. Decision D3: choosing "automatic"
 * writes the label of the tier the score has now and `ctx.riskAuto` remembers the choice; the label follows the score.
 */
export type RiskTierNumber = 1 | 2 | 3 | 4;

export const RISK_LABELS: Readonly<Record<RiskTierNumber, string>> = { 1: 'נמוכה', 2: 'בינונית', 3: 'גבוהה', 4: 'קריטית' };

export const riskLabelOf = (tier: number): string => RISK_LABELS[(tier >= 4 ? 4 : tier <= 1 ? 1 : tier) as RiskTierNumber];

/** The tier a stored label names (`null` for empty text or a text that is none of the four labels). */
export function tierOfRiskLabel(label: string): RiskTierNumber | null {
  const text = label.trim();
  for (const tier of [1, 2, 3, 4] as const) if (RISK_LABELS[tier] === text) return tier;
  return null;
}
