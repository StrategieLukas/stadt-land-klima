export const catalogueSpreadsheets = new Map([
  ["v1.0", "ac1df0cd-8a57-4082-bdd3-432f43e4a374.xlsx"],
  ["beta", "9c270dd0-52dc-449b-9c2e-bbd5d5b82904.xlsx"],
]);

const indicators = {
  impact: "impact",
  social: "social_impact",
  economical: "feasibility_economical",
  political: "feasibility_political",
} as const;

export type MeasureSort = "id" | "name" | keyof typeof indicators;
type MeasureRow = { name: string; sector: string | null } & Record<
  (typeof indicators)[keyof typeof indicators],
  number | null
>;

export function catalogueRows<T extends MeasureRow>(
  measures: readonly T[],
  filters: {
    sector: string | null;
    highImpact: boolean;
    highSocialImpact: boolean;
    lowCost: boolean;
    lowControversy: boolean;
  },
  sort: MeasureSort,
  locale: string,
): T[] {
  // The CMS grades both feasibility fields from 1 (easy) to 5 (difficult).
  const rows = measures.filter(
    (m) =>
      (!filters.sector || m.sector === filters.sector) &&
      (!filters.highImpact || (m.impact != null && m.impact >= 4)) &&
      (!filters.highSocialImpact || (m.social_impact != null && m.social_impact >= 4)) &&
      (!filters.lowCost || (m.feasibility_economical != null && m.feasibility_economical <= 2)) &&
      (!filters.lowControversy || (m.feasibility_political != null && m.feasibility_political <= 2)),
  );
  if (sort === "id") return rows;
  if (sort === "name") return rows.sort((a, b) => a.name.localeCompare(b.name, locale));
  const field = indicators[sort];
  const ascending = sort === "economical" || sort === "political";
  return rows.sort((a, b) => {
    const left = a[field];
    const right = b[field];
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    return ascending ? left - right : right - left;
  });
}
