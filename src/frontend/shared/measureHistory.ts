import type { MeasureComparison } from "./contracts/municipality";

export type MeasureVersion = { id: string; measure_id: string; catalog_version: { id: string; name: string } };

// The chart has two sides. Keep the selected catalogue and its predecessor
// in label order, or compare the first catalogue with its successor.
export function historyVersions(measures: MeasureVersion[], currentId: string) {
  const versions = [...new Map(measures.map((row) => [row.catalog_version.id, row])).values()].sort((a, b) =>
    a.catalog_version.name.localeCompare(b.catalog_version.name, "de", { numeric: true }),
  );
  const index = versions.findIndex(({ id }) => id === currentId);
  if (index < 0) return [];
  const start = Math.max(0, index - 1);
  return versions.slice(start, start + 2);
}

type HistoryEntry = { name: string; slug: string; rating: string };
export type SankeyMunicipality = {
  key: string;
  name: string;
  slug: string;
  leftRating: string | null;
  rightRating: string | null;
};

// A missing side means the team has no complete public score for this catalogue.
// A complete assessment lacking a rating for this measure belongs in "unrated".
function ratingsByTeam(comparison?: MeasureComparison) {
  const teams = new Map<string, HistoryEntry>();
  if (!comparison) return teams;
  for (const { localteam_id: team, rating, applicable } of comparison.ratings) {
    const municipality = team.municipality_id[0];
    const previous = teams.get(team.id);
    if (!municipality || (previous && previous.rating !== "unrated")) continue;
    teams.set(team.id, {
      name: municipality.name,
      slug: municipality.slug,
      rating: applicable === false ? "na" : String(rating ?? "unrated"),
    });
  }
  for (const { localteam_id, name, slug } of comparison.unratedMunicipalities ?? []) {
    if (!teams.has(localteam_id)) teams.set(localteam_id, { name, slug, rating: "unrated" });
  }
  return teams;
}

export function measureHistoryRows(left?: MeasureComparison, right?: MeasureComparison): SankeyMunicipality[] {
  const before = ratingsByTeam(left);
  const after = ratingsByTeam(right);
  return [...new Map([...before, ...after])]
    .map(([key, { name, slug }]) => ({
      key,
      name,
      slug,
      leftRating: before.get(key)?.rating ?? null,
      rightRating: after.get(key)?.rating ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}
