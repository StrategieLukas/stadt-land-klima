const BIG_CITY_MIN_POPULATION = 100_000;

export const municipalitySizes = ["rural_town", "small_town", "medium_city", "major_city"] as const;
export type MunicipalitySize = (typeof municipalitySizes)[number];

/** The legacy small_city group cannot identify a specific size without a population. */
export function municipalitySize(population: number | null | undefined): MunicipalitySize | null {
  if (population == null || !Number.isSafeInteger(population) || population <= 0) return null;
  if (population >= BIG_CITY_MIN_POPULATION) return "major_city";
  if (population >= 20_000) return "medium_city";
  if (population >= 5_000) return "small_town";
  return "rural_town";
}

/** Rankings, maps, statistics and PDFs retain two groups and the legacy fallback. */
export function municipalityType(municipality: {
  population?: number | string | null | undefined;
  municipality_type?: string | null | undefined;
}): "big_city" | "small_city" | null {
  const population =
    municipality.population == null || municipality.population === "" ? NaN : Number(municipality.population);
  if (Number.isFinite(population) && population > 0)
    return population >= BIG_CITY_MIN_POPULATION ? "big_city" : "small_city";
  return municipality.municipality_type === "big_city" || municipality.municipality_type === "small_city"
    ? municipality.municipality_type
    : null;
}
