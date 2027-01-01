import type { ComparisonRating, MunicipalityScore } from "../types/components/municipality";
import type { NumericValue } from "./domain";
import { calculateAndAddSimilarityScores } from "./compareMunicipalities";
import { parseGeoCenter } from "./contracts/geometry";
import { isMunicipalityScoreComplete } from "./municipality-score-publishing";

export function betterMeasureExamples(
  ratings: ComparisonRating[],
  currentRating: NumericValue,
  { municipality, catalog_version }: Pick<MunicipalityScore, "municipality" | "catalog_version">,
) {
  const higher = [0, 0.25, 0.5, 0.75, 1].filter((value) => value > Number(currentRating)).map(String);
  const candidates = ratings.flatMap(({ rating, applicable, localteam_id }) => {
    const town = localteam_id?.municipality_id?.[0];
    if (
      !town ||
      town.status !== "published" ||
      applicable === false ||
      !higher.includes(String(rating)) ||
      !town.scores?.some((score) => score.catalog_version === catalog_version.id && isMunicipalityScoreComplete(score))
    )
      return [];

    return [{ rating, municipality: { ...town, geolocation: parseGeoCenter(town.geolocation) } }];
  });

  // Keep the existing similarity weights and neutral missing-coordinate score.
  return calculateAndAddSimilarityScores(
    { ...municipality, geolocation: parseGeoCenter(municipality.geolocation) },
    candidates,
  )
    .sort((a, b) => Number(b.rating) - Number(a.rating) || b.similarityScore - a.similarityScore)
    .slice(0, 5);
}
