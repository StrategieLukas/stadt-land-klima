import { municipalityType } from "../../shared/municipalityClassification.ts";
import type { Statistics } from "../../shared/contracts/municipality.ts";

/** One municipality per catalogue. Only counts leave the server for unpublished work. */
export function participationCounts(
  municipalities: {
    id: string;
    state?: string | null | undefined;
    population?: number | null | undefined;
    municipality_type?: string | null | undefined;
  }[],
  scores: { municipality: string; percentage_rated: number | null }[],
) {
  const progress = new Map<string, number>();
  for (const row of scores)
    progress.set(row.municipality, Math.max(progress.get(row.municipality) ?? 0, row.percentage_rated ?? 0));
  const counts = new Map<string, NonNullable<Statistics["participation"]>[number]>();
  for (const municipality of municipalities) {
    const state = municipality.state || null;
    const type = municipalityType(municipality);
    const key = JSON.stringify([state, type]);
    const group = counts.get(key) ?? { state, type, total: 0, completed: 0, inProgress: 0 };
    group.total++;
    const percentage = progress.get(municipality.id) ?? 0;
    if (percentage >= 100) group.completed++;
    else if (percentage > 0) group.inProgress++;
    counts.set(key, group);
  }
  return [...counts.values()];
}
