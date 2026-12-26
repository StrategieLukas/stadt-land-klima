import type { InjectionKey, Ref } from "vue";
import type { MapAssessment } from "~/shared/contracts/map";

export const campaignTown: InjectionKey<Ref<string>> = Symbol("campaignTown");
export const campaignColor: InjectionKey<Ref<string>> = Symbol("campaignColor");
export const campaignRegion: InjectionKey<Ref<string>> = Symbol("campaignRegion");

export function regionalAssessments(scores: MapAssessment[], region: string) {
  if (!/^(0[1-9]|1[0-6])$/.test(region)) return [];
  const unique = new Map<string, MapAssessment>();
  for (const score of scores) {
    const ars = score.municipality.ars;
    if (ars?.startsWith(region) && !unique.has(ars)) unique.set(ars, score);
  }
  return [...unique.values()].sort((a, b) => a.municipality.name.localeCompare(b.municipality.name, "de"));
}

export function publishedScores(rows: MapAssessment[]) {
  return rows
    .flatMap((row) =>
      row.published && row.score_total != null && row.score_total >= 0 && row.score_total <= 100
        ? [{ ...row.municipality, score: row.score_total }]
        : [],
    )
    .sort((a, b) => b.score - a.score);
}
