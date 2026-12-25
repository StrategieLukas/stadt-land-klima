import { extensionLog, extensionError } from "../../shared/securityLogger.ts";
import type { ApiExtensionContext, SchemaOverview, Filter } from "@directus/types";

type Logger = ApiExtensionContext["logger"];
type Schema = SchemaOverview;
type Services = ApiExtensionContext["services"];

interface CalculateScoresParams {
  municipalityIds?: Array<number | string> | null;
  catalogVersionId: number | string;
}

interface Context {
  services: Services;
  getSchema: () => Promise<Schema>;
  logger: Logger;
}

interface Measure {
  id: number | string;
  sector?: string | null;
  sector_id: string | null;
  weight?: number | string | null;
}

interface RatingMeasure {
  applicable: boolean | null | undefined;
  rating: number | string | null | undefined;
  measure_id: number | string | { id: number | string };
}

interface Municipality {
  id: number | string;
  localteam_id: number | string;
  name: string;
}

interface MunicipalityScore {
  id: number | string;
  sector_scores?: Record<string, number | null> | null;
}

type SectorScores = { numerator: number; denominator: number };

const legacyScoreFields = [
  "score_agriculture",
  "score_buildings",
  "score_management",
  "score_energy",
  "score_industry",
  "score_transport",
] as const;

function parseFiniteNumber(value: number | string | null | undefined): number {
  const number = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  return Number.isFinite(number) ? number : 0;
}

function parseOptionalNumber(value: number | string | null | undefined): number {
  if (value === null || value === undefined) return NaN;
  const number = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(number) ? number : NaN;
}

// Draft values must never determine a public total or unlock publication.
export function publishedRatingFilter(team: string | number, catalog: string | number): Filter {
  return {
    localteam_id: { _eq: team },
    status: { _eq: "published" },
    approved: { _eq: true },
    measure_published: { _eq: true },
    _and: [{ measure_id: { catalog_version: { _eq: catalog } } }, { measure_id: { status: { _eq: "published" } } }],
  };
}

export function ratingCompletesMeasure(rating: Pick<RatingMeasure, "rating" | "applicable">): boolean {
  return rating.applicable === false || !Number.isNaN(parseOptionalNumber(rating.rating));
}

export function calculateMunicipalityScores(measures: Measure[], ratings: RatingMeasure[]) {
  const measureById = new Map(measures.map((measure) => [measure.id, measure]));
  const totalCatalogWeight = measures.reduce((sum, measure) => sum + Math.max(0, parseFiniteNumber(measure.weight)), 0);
  const completedMeasureIds = new Set<number | string>();
  const sectors = new Map<string, SectorScores>();
  for (const { sector_id } of measures) {
    if (sector_id) sectors.set(sector_id, { numerator: 0, denominator: 0 });
  }
  let numerator = 0;
  let denominator = 0;
  for (const rating of ratings) {
    const measureId = typeof rating.measure_id === "object" ? rating.measure_id?.id : rating.measure_id;
    const measure = measureById.get(measureId);
    if (!measure) continue;
    if (ratingCompletesMeasure(rating)) completedMeasureIds.add(measureId);
    const value = parseOptionalNumber(rating.rating);
    const weight = parseFiniteNumber(measure.weight);
    if (rating.applicable !== true || Number.isNaN(value) || weight <= 0) continue;
    numerator += value * weight;
    denominator += weight;
    const sector = measure.sector_id ? sectors.get(measure.sector_id) : undefined;
    if (sector) {
      sector.numerator += value * weight;
      sector.denominator += weight;
    }
  }
  return {
    percentage_rated: measures.length ? (completedMeasureIds.size / measures.length) * 100 : 0,
    score_points: totalCatalogWeight > 0 ? (numerator / totalCatalogWeight) * 100 : 0,
    score_max: totalCatalogWeight > 0 ? (denominator / totalCatalogWeight) * 100 : 0,
    score_total: denominator > 0 ? (numerator / denominator) * 100 : 0,
    sector_scores: Object.fromEntries(
      [...sectors].map(([id, sector]) => [
        id,
        sector.denominator > 0 ? (sector.numerator / sector.denominator) * 100 : 0,
      ]),
    ),
  };
}

function sectorScoresChanged(next: Record<string, number>, current: MunicipalityScore["sector_scores"]): boolean {
  return (
    !current ||
    Object.keys(next).length !== Object.keys(current).length ||
    Object.entries(next).some(([id, value]) => current[id] == null || Math.abs(Number(current[id]) - value) > 0.000005)
  );
}

export async function calculateScores(
  { municipalityIds = null, catalogVersionId }: CalculateScoresParams,
  { services, getSchema, logger }: Context,
): Promise<void> {
  const schema = await getSchema();

  const ratingsService = new services.ItemsService("ratings_measures", {
    schema,
    accountability: { admin: true, role: null, roles: [], user: null, app: false, ip: null },
  });

  const measuresService = new services.ItemsService("measures", {
    schema,
    accountability: { admin: true, role: null, roles: [], user: null, app: false, ip: null },
  });

  const municipalitiesService = new services.ItemsService("municipalities", {
    schema,
    accountability: { admin: true, role: null, roles: [], user: null, app: false, ip: null },
  });

  const municipalityScoresService = new services.ItemsService("municipality_scores", {
    schema,
    accountability: { admin: true, role: null, roles: [], user: null, app: false, ip: null },
  });

  try {
    // Load published measures for this catalog version
    const measures = (await measuresService.readByQuery({
      limit: -1,
      filter: {
        catalog_version: { _eq: catalogVersionId },
        status: { _eq: "published" },
      },
      fields: ["id", "sector", "sector_id", "weight"],
    })) as Measure[];

    // On a restored database Directus may start before migrateMeasureSectors
    // links legacy slugs. Keep the stored scores for the import to copy.
    // Intentionally unassigned measures have neither a slug nor an ID.
    if (measures.some((measure) => measure.sector && !measure.sector_id)) {
      extensionLog(logger, "warn", "directus.scores.sector_migration_pending", { catalogId: catalogVersionId });
      return;
    }

    const sectorsService = new services.ItemsService("sectors", {
      schema,
      accountability: { admin: true, role: null, roles: [], user: null, app: false, ip: null },
    });
    const legacySectors = (await sectorsService.readByQuery({
      fields: ["id", "legacy_key"],
      filter: { legacy_key: { _nnull: true } },
      limit: legacyScoreFields.length,
    })) as Array<{ id: string; legacy_key: string }>;
    const idByLegacyField = new Map(legacySectors.map(({ id, legacy_key }) => [`score_${legacy_key}`, id]));

    // Load municipalities (optionally filtered)
    const municipalities = (await municipalitiesService.readByQuery({
      limit: -1,
      ...(municipalityIds?.length ? { filter: { id: { _in: municipalityIds } } } : {}),
      fields: ["id", "localteam_id", "name"],
    })) as Municipality[];

    if (!municipalities?.length) {
      return;
    }

    for (const municipality of municipalities) {
      const localteamId = municipality.localteam_id;
      // Most municipalities do not have an editorial team yet; this is expected.
      if (!localteamId) continue;

      // Fetch all approved, published ratings for this municipality + catalog version.
      // We do NOT filter by applicability or rating so score math can skip not-applicable measures
      // while percentage_rated counts both rated and explicitly not-applicable measures as complete.
      const allRatings = (await ratingsService.readByQuery({
        limit: -1,
        filter: publishedRatingFilter(localteamId, catalogVersionId),
        fields: ["applicable", "rating", "measure_id"],
      })) as RatingMeasure[];

      const { sector_scores, ...totals } = calculateMunicipalityScores(measures, allRatings);
      const scoresToPush: Record<string, number> = { ...totals };
      for (const field of legacyScoreFields) {
        const id = idByLegacyField.get(field);
        scoresToPush[field] = (id ? sector_scores[id] : undefined) ?? 0;
      }

      // Persist: find the existing municipality_scores record and update it
      const [scoreRecord] = (await municipalityScoresService.readByQuery({
        limit: 1,
        filter: {
          municipality: { _eq: municipality.id },
          catalog_version: { _eq: catalogVersionId },
        },
        fields: ["id", "sector_scores", ...Object.keys(scoresToPush)],
      })) as MunicipalityScore[];

      if (scoreRecord?.id) {
        // Database decimals have five places; avoid rewriting identical scores and dates.
        const existing = scoreRecord as unknown as Record<string, unknown>;
        if (
          sectorScoresChanged(sector_scores, scoreRecord.sector_scores) ||
          Object.entries(scoresToPush).some(
            ([field, value]) => existing[field] == null || Math.abs(Number(existing[field]) - value) > 0.000005,
          )
        ) {
          await municipalityScoresService.updateOne(scoreRecord.id, { ...scoresToPush, sector_scores });
        }
      } else {
        extensionLog(logger, "warn", "directus.scores.record_missing", {
          municipalityId: municipality.id,
          catalogId: catalogVersionId,
        });
      }
    }
  } catch (e: unknown) {
    extensionError(logger, "app.hook-calc-score-and-ranks.calculateScores.calculateScores.failed", e);
    throw e;
  }
}
