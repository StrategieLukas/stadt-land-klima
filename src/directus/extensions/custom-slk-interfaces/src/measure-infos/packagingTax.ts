// IWK_11, catalogue v1.0. Quality points only distinguish the three levels of a tax in force.
export const criteria = [
  { id: "revenue", weight: 3 },
  { id: "materials", weight: 2 },
  { id: "events", weight: 2 },
  { id: "support", weight: 2 },
  { id: "drinks", weight: 2 },
  { id: "food", weight: 2 },
  { id: "cutlery", weight: 1 },
] as const;
export type Criterion = (typeof criteria)[number]["id"];
export type Answers = Partial<Record<Criterion, "yes" | "no" | "open">>;
export type Stage = "none" | "planned" | "adopted" | "active";
export const maxPoints = criteria.reduce((sum, item) => sum + item.weight, 0);

// Require a known municipality state. Absence of a state cannot establish applicability.
const states = new Set([
  "Baden-Württemberg",
  "Bayern",
  "Berlin",
  "Brandenburg",
  "Bremen",
  "Hamburg",
  "Hessen",
  "Mecklenburg-Vorpommern",
  "Niedersachsen",
  "Nordrhein-Westfalen",
  "Rheinland-Pfalz",
  "Saarland",
  "Sachsen",
  "Sachsen-Anhalt",
  "Schleswig-Holstein",
  "Thüringen",
]);

export function packagingTaxPreview(state: string | null, stage: Stage | null, answers: Answers) {
  if (!state || !states.has(state)) return { kind: "unknown" } as const;
  if (state === "Bayern") return { kind: "excluded" } as const;
  if (stage !== "active") {
    return { kind: "stage", rating: stage === "adopted" ? 0.25 : stage === "none" ? 0 : null } as const;
  }
  let points = 0;
  let answered = 0;
  for (const { id, weight } of criteria) {
    if (answers[id] === "yes") points += weight;
    if (answers[id] === "yes" || answers[id] === "no") answered++;
  }
  const rating = answered < criteria.length ? null : points >= 12 ? 1 : points >= 8 ? 0.75 : 0.5;
  return { kind: "quality", rating, points, answered } as const;
}
