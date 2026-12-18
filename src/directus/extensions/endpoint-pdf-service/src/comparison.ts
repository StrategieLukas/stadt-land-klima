import { municipalityType } from "../../../../frontend/shared/municipalityClassification.ts";
import { municipalityRanks, type RankedMunicipalityScore } from "../../hook-calc-score-and-ranks/src/ranks.ts";

export type ComparisonScore = RankedMunicipalityScore & {
  municipality: { status: string; name: string; slug: string } & Parameters<typeof municipalityType>[0];
};

// The published rank is catalogue-wide. Reuse its eligibility, tie and ordering
// rules on just the selected size group without changing the rank on the cover.
export function categoryComparison(scores: ComparisonScore[], slug: string) {
  const selected = scores.find((row) => row.municipality.slug === slug);
  const category = selected && municipalityType(selected.municipality);
  if (!category) return null;
  const peers = scores.filter((row) => municipalityType(row.municipality) === category);
  const ranks = municipalityRanks(peers);
  const byId = new Map(peers.map((row) => [String(row.id), row]));
  const ordered = Array.from(ranks, ([id, rank]) => {
    const row = byId.get(id)!;
    return {
      rank,
      name: row.municipality.name,
      score: Number(row.score_total),
      current: row.municipality.slug === slug,
    };
  });
  const position = ordered.findIndex((row) => row.current);
  if (position < 0) return null;

  return {
    category,
    total: ordered.length,
    rank: ordered[position]!.rank,
    rows: ordered.flatMap((row, index) =>
      index < 3 || Math.abs(index - position) <= 1 ? [{ ...row, gap: index > 3 && index === position - 1 }] : [],
    ),
  };
}
