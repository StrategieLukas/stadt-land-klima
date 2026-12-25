import { resolveMunicipality, directoryArs, municipalityKeys } from "~/server/utils/municipalityDirectory";
import { coalescePublicRead } from "./coalescePublicRead";
import { cmsRows } from "~/server/utils/cmsValue";
import { z } from "zod";
import { CatalogSchema, type Catalog } from "~/shared/contracts/search";
import { isMunicipalityScoreComplete } from "~/shared/municipality-score-publishing";
import { municipalitySize } from "~/shared/municipalityClassification";
import { CONTENT_LOCALE_QUERY } from "~/shared/contentTranslation";
import {
  MunicipalityIdentitySchema,
  MunicipalityDetailSchema,
  MunicipalityPageSchema,
  MeasureSchema,
  RatingSchema,
  RatingChangeSchema,
  ScoreSchema,
} from "~/shared/contracts/municipality";
import { sectorsForMeasures, UNASSIGNED_SECTOR } from "~/shared/contracts/sectors";
import { projectMeasureSector, publicSectorRelationFields } from "./measureSectors";
import { parseCms } from "./parseCms";
import { queryText } from "./publicQuery";
import { readItems } from "@directus/sdk";
import { createError, getHeader, getQuery, getRouterParam, setResponseHeader, type H3Event } from "h3";
import { createDirectusServerClient } from "./directusServerClient";
import { verifyMunicipalityPreview } from "./municipalityPreview";

type Client = ReturnType<typeof createDirectusServerClient>;

const catalogFields = ["id", "name", "isCurrentFrontend", "isCurrentBackend", "date_created"];
const municipalityFields = [
  "id",
  "name",
  "slug",
  "ars",
  "status",
  "state",
  "population",
  "municipality_type",
  "climate_region_type",
  "description",
  "image",
  "image_credits",
  "mayor",
  "party_mayor",
  "public_contact",
  "overall_status_comment",
  "date_created",
  "date_updated",
];
const scoreFields = [
  "id",
  "published",
  "preview_enabled",
  "percentage_rated",
  "score_total",
  "score_max",
  "score_points",
  "rank",
  "sector_scores",
  "score_agriculture",
  "score_buildings",
  "score_energy",
  "score_industry",
  "score_management",
  "score_transport",
  "date_created",
  "date_updated",
];
export const publicMeasureFields = [
  "id",
  "measure_id",
  "name",
  "slug",
  "sector",
  ...publicSectorRelationFields,
  "weight",
  "image",
  "image_credits",
  "description",
  "description_about",
  "description_benefit",
  "description_contribution",
  "description_implementation",
  "description_funding",
  "description_legal",
  "description_evaluation_criteria",
  "description_verification",
  "description_tutorial",
  "impact",
  "social_impact",
  "feasibility_economical",
  "feasibility_political",
];
const ratingFields = [
  "id",
  "measure_id",
  "rating",
  "applicable",
  "why_not_applicable",
  "current_progress",
  "source",
  "assessment_edited_at",
];

// These routes share one fixed server identity. Preview and other client reads remain isolated.
export const readPublicCatalogs = coalescePublicRead((event) =>
  readMunicipalityCatalogs(createDirectusServerClient(event), event),
);

export async function readMunicipalityCatalogs(client: Client, event?: H3Event): Promise<Catalog[]> {
  const rows = await client.request(
    readItems("measure_catalog", {
      fields: catalogFields,
      filter: { hidden: { _eq: false } },
      limit: 101,
    }),
  );
  return parseCms(z.array(CatalogSchema).max(100), rows, event, "measure_catalog");
}

export function catalogForRequest(catalogs: Catalog[], name: unknown, preview: boolean): Catalog {
  const requested = queryText(name, 100);
  const selected = requested
    ? catalogs.find((catalog) => catalog.name === requested)
    : catalogs.find((catalog) => (preview ? catalog.isCurrentBackend : catalog.isCurrentFrontend));
  if (!selected) throw createError({ statusCode: 404, statusMessage: "Catalog not found" });
  return selected;
}

function publishedHistoryScope(catalog: string, score?: string) {
  return {
    ...(score ? { id: { _eq: score } } : {}),
    published: { _eq: true },
    percentage_rated: { _gte: 100 },
    municipality: { status: { _eq: "published" } },
    catalog_version: { id: { _eq: catalog }, hidden: { _eq: false } },
  };
}

export async function latestAssessment(client: Client, catalog: string, score?: string) {
  const rows = await client.request(
    readItems("municipality_rating_updates", {
      filter: { score: publishedHistoryScope(catalog, score), assessed_at: { _nnull: true } },
      fields: ["assessed_at"],
      sort: ["-assessed_at"],
      limit: 1,
    }),
  );
  return parseCms(z.array(z.object({ assessed_at: z.iso.datetime({ offset: true }) })), rows)[0]?.assessed_at ?? null;
}

async function recentRatingChanges(client: Client, catalog: string, score: string) {
  const rows = await client.request(
    readItems("municipality_rating_updates", {
      filter: {
        score: publishedHistoryScope(catalog, score),
        measure_changes: { _nnull: true },
        assessed_at: { _nnull: true },
      },
      fields: ["measure_changes"],
      sort: ["-assessed_at", "-id"],
      limit: 10,
    }),
  );
  const entries = parseCms(
    z.array(
      z.object({
        measure_changes: z.array(RatingChangeSchema).max(500),
      }),
    ),
    rows,
  );
  return entries.flatMap((row) => row.measure_changes).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

// Resolve publication and version before fetching details. Bare PDF links use
// the same selection as public pages without loading all measures or history.
export async function resolveMunicipalityAssessment(
  client: Client,
  slug: string,
  catalogName?: string,
  previewToken?: string,
) {
  const catalogs = await readMunicipalityCatalogs(client);
  const requested = catalogForRequest(catalogs, catalogName, !!previewToken);
  await resolveMunicipality(slug);
  const rows = await client
    .request(
      readItems("municipalities", {
        filter: {
          _or: [{ slug: { _eq: slug } }, { ars: { _in: municipalityKeys(slug) } }],
          ...(!previewToken ? { status: { _in: ["draft", "published"] } } : {}),
        },
        fields: [
          "id",
          "name",
          "slug",
          "ars",
          "status",
          "state",
          "population",
          "municipality_type",
          "climate_region_type",
          "geolocation",
          "localteam_id.id",
          "localteam_id.date_created",
        ],
        limit: 2,
      }),
    )
    .then(cmsRows);
  const identities = parseCms(z.array(MunicipalityIdentitySchema), rows);
  if (identities.length > 1) throw createError({ statusCode: 409, statusMessage: "Ambiguous municipality" });
  const municipality = identities[0];
  const empty: z.output<typeof MunicipalityPageSchema> = {
    selectedCatalogVersion: requested,
    municipality: null,
    directusData: {},
    previewAuthorized: false,
  };
  if (!municipality) {
    if (previewToken) throw createError({ statusCode: 404, statusMessage: "Preview not found" });
    return { result: empty };
  }

  let previewAuthorized = false;
  if (previewToken) {
    // This verification record never becomes part of the response or Nuxt state.
    previewAuthorized = await verifyMunicipalityPreview(municipality.id, previewToken);
    if (!previewAuthorized) throw createError({ statusCode: 404, statusMessage: "Preview not found" });
  }

  if (municipality.ars) await resolveMunicipality(municipality.ars);
  municipality.ars = directoryArs(municipality.ars);
  const result = { ...empty, municipality, previewAuthorized };
  if (!previewAuthorized && municipality.status !== "published") return { result };
  // Only current public profiles may fall back. Catalogue creation dates
  // distinguish prior versions from newer, still upcoming catalogues.
  const current = catalogs.find((catalog) => catalog.isCurrentFrontend);
  const candidates = [requested];
  if (!previewAuthorized && current) {
    if (requested.id === current.id) {
      const currentDate = Date.parse(current.date_created ?? "");
      candidates.push(
        ...catalogs
          .filter((catalog) => Date.parse(catalog.date_created ?? "") < currentDate)
          .sort((a, b) => Date.parse(b.date_created!) - Date.parse(a.date_created!) || a.id.localeCompare(b.id)),
      );
    } else {
      // A historical link may offer a current assessment if one exists.
      candidates.push(current);
    }
  }
  const scores = await client
    .request(
      readItems("municipality_scores", {
        filter: {
          municipality: { _eq: municipality.id },
          catalog_version: { _in: candidates.map((catalog) => catalog.id) },
          ...(!previewAuthorized ? { published: { _eq: true }, percentage_rated: { _gte: 100 } } : {}),
        },
        fields: [...scoreFields, "catalog_version"],
        limit: candidates.length,
      }),
    )
    .then(cmsRows);
  const byVersion = new Map(
    parseCms(z.array(ScoreSchema.extend({ catalog_version: z.string() })).max(candidates.length), scores)
      .filter((score) => previewAuthorized || isMunicipalityScoreComplete(score))
      .map((score) => [score.catalog_version, score]),
  );
  const selectedCatalogVersion =
    (!previewAuthorized && requested.isCurrentFrontend && candidates.find((catalog) => byVersion.has(catalog.id))) ||
    requested;
  const score = byVersion.get(selectedCatalogVersion.id);
  if (previewAuthorized && score?.preview_enabled !== true) {
    throw createError({ statusCode: 404, statusMessage: "Preview not enabled" });
  }
  // Never redirect a preview or an explicit historical version to another assessment.
  if (!score) return { result: { ...result, hasCurrentAssessment: !!current && byVersion.has(current.id) } };
  return {
    result,
    municipality,
    score,
    selectedCatalogVersion,
    hasCurrentAssessment: !previewAuthorized && !!current && byVersion.has(current.id),
  };
}

export async function loadMunicipalityPageData(
  client: Client,
  slug: string,
  catalogName?: string,
  previewToken?: string,
) {
  const selection = await resolveMunicipalityAssessment(client, slug, catalogName, previewToken);
  if (!selection.score) return selection.result;
  const { result, municipality, score, selectedCatalogVersion, hasCurrentAssessment } = selection;
  const { previewAuthorized } = result;

  const publicHistory = isMunicipalityScoreComplete(score) && municipality.status === "published";
  const [details, measures, ratings, assessedAt, changes] = await Promise.all([
    client
      .request(
        readItems("municipalities", {
          filter: { id: { _eq: municipality.id } },
          fields: [...municipalityFields, "geolocation"],
          limit: 1,
        }),
      )
      .then(cmsRows),
    client
      .request(
        readItems("measures", {
          filter: { catalog_version: { _eq: selectedCatalogVersion.id }, status: { _eq: "published" } },
          fields: publicMeasureFields,
          limit: 501,
        }),
      )
      .then(cmsRows),
    municipality.localteam_id?.id
      ? client
          .request(
            readItems("ratings_measures", {
              filter: {
                localteam_id: { _eq: municipality.localteam_id.id },
                measure_id: { catalog_version: { _eq: selectedCatalogVersion.id }, status: { _eq: "published" } },
                ...(!previewAuthorized
                  ? { status: { _eq: "published" }, approved: { _eq: true }, measure_published: { _eq: true } }
                  : {}),
              },
              fields: ratingFields,
              limit: 501,
            }),
          )
          .then(cmsRows)
      : Promise.resolve([]),
    publicHistory ? latestAssessment(client, selectedCatalogVersion.id, score.id) : null,
    publicHistory ? recentRatingChanges(client, selectedCatalogVersion.id, score.id) : [],
  ]);
  if (measures.length > 500 || ratings.length > 500) {
    throw createError({ statusCode: 502, statusMessage: "Municipality data limit exceeded" });
  }
  const safeMeasures = parseCms(z.array(MeasureSchema), measures.map(projectMeasureSector));
  const measureById = new Map(safeMeasures.map((measure) => [measure.id, measure]));
  const ratingsBySector = new Map<
    string,
    (z.output<typeof RatingSchema> & { measure: z.output<typeof MeasureSchema> })[]
  >();
  function addRating(rating: z.output<typeof RatingSchema>, measure: z.output<typeof MeasureSchema>) {
    const key = measure.sector ?? UNASSIGNED_SECTOR;
    const entries = ratingsBySector.get(key) ?? [];
    entries.push({ ...rating, measure });
    ratingsBySector.set(key, entries);
  }
  const ratedIds = new Set<string>();
  // Directus also advances date_updated on private autosaves. Keep the public DTO stable.
  const assessmentSchema = RatingSchema.omit({ date_updated: true }).extend({
    assessment_edited_at: RatingSchema.shape.date_updated,
  });
  for (const { assessment_edited_at, ...row } of parseCms(z.array(assessmentSchema), ratings)) {
    const measure = measureById.get(row.measure_id);
    if (!measure) continue;
    const rating = { ...row, date_updated: assessment_edited_at };
    if (rating.applicable === false) rating.rating = null;
    addRating(rating, measure);
    if (previewAuthorized || rating.applicable === false || rating.rating != null) ratedIds.add(measure.id);
  }
  // Score hooks may still be catching up with a publication change.
  if (!previewAuthorized && ratedIds.size !== safeMeasures.length) {
    return { ...result, hasCurrentAssessment: !selectedCatalogVersion.isCurrentFrontend && hasCurrentAssessment };
  }
  if (previewAuthorized) {
    for (const measure of safeMeasures) {
      if (!ratedIds.has(measure.id)) {
        addRating(
          {
            id: `unrated-${measure.id}`,
            measure_id: measure.id,
            rating: null,
            applicable: null,
            why_not_applicable: null,
            current_progress: null,
            source: null,
            date_updated: null,
          },
          measure,
        );
      }
    }
  }
  for (const ratings of ratingsBySector.values()) {
    ratings.sort(
      (a, b) =>
        (b.rating == null ? -1 : b.rating) - (a.rating == null ? -1 : a.rating) ||
        a.measure.measure_id.localeCompare(b.measure.measure_id, undefined, { numeric: true }),
    );
  }
  const detail = parseCms(MunicipalityDetailSchema, {
    ...(details[0] ?? municipality),
    localteam_id: municipality.localteam_id,
  });
  return parseCms(MunicipalityPageSchema, {
    ...result,
    selectedCatalogVersion,
    hasCurrentAssessment,
    directusData: {
      municipalityScore: {
        ...score,
        assessedAt,
        changes: changes
          .filter((change) => ratedIds.has(change.measure) && change.before !== change.after)
          .slice(0, 10),
        catalog_version: selectedCatalogVersion,
        municipality: { ...detail, ars: directoryArs(detail.ars), size_class: municipalitySize(detail.population) },
      },
      sectors: sectorsForMeasures(safeMeasures),
      ratingsBySector: Object.fromEntries(ratingsBySector),
    },
  });
}

export async function municipalityPageHandler(event: H3Event, preview: boolean) {
  // Both paths start uncached; no preview response may populate a public cache.
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const slug = getRouterParam(event, "slug") ?? "";
  const query = getQuery(event);
  const contentLocale = query[CONTENT_LOCALE_QUERY];
  if (
    !/^[a-z0-9-]{1,160}$/.test(slug) ||
    Object.keys(query).some((key) => key !== "v" && (preview || key !== CONTENT_LOCALE_QUERY)) ||
    (contentLocale !== undefined && (typeof contentLocale !== "string" || contentLocale.length > 64)) ||
    (query.v !== undefined && (typeof query.v !== "string" || query.v.length > 100))
  ) {
    throw createError({ statusCode: 400, statusMessage: "Invalid municipality request" });
  }
  const token = preview ? getHeader(event, "x-preview-token") : undefined;
  if (preview && (!token || !/^[A-Za-z0-9_-]{16,256}$/.test(token))) {
    throw createError({ statusCode: 404, statusMessage: "Preview not found" });
  }
  try {
    return await loadMunicipalityPageData(
      createDirectusServerClient(preview ? undefined : event),
      slug,
      query.v,
      token,
    );
  } catch (error: unknown) {
    if (
      error &&
      typeof error === "object" &&
      "statusCode" in error &&
      (error.statusCode === 404 || error.statusCode === 503)
    )
      throw error;
    // SDK errors can contain private filter values and upstream response data.
    throw createError({ statusCode: 502, statusMessage: "Municipality data unavailable" });
  }
}
