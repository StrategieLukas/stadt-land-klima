import { cmsRows } from "~/server/utils/cmsValue";
import { z } from "zod";
import { ComparisonScoreSchema, MeasureComparisonSchema } from "~/shared/contracts/municipality";
import { isMunicipalityScoreComplete } from "~/shared/municipality-score-publishing";
import { parseCms } from "~/server/utils/parseCms";
import { readItems } from "@directus/sdk";
import { publicReadCommand } from "~/server/utils/publicReadCommand";
import { createError, defineEventHandler, getQuery, setResponseHeader } from "h3";
import { createDirectusServerClient } from "../../utils/directusServerClient";

/** Public comparisons only include complete, published municipal assessments. */
export default defineEventHandler(async (event) => {
  const { measureId, view } = getQuery(event);
  if (typeof measureId !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(measureId)) {
    throw createError({ statusCode: 400, statusMessage: "Invalid measure" });
  }
  const client = createDirectusServerClient(event);
  // The service policy also excludes draft measures and hidden catalogs.
  const measures = await client
    .request(
      readItems("measures", {
        filter: { id: { _eq: measureId }, status: { _eq: "published" }, catalog_version: { hidden: { _eq: false } } },
        fields: ["id", "catalog_version"],
        limit: 1,
      }),
    )
    .then(cmsRows);
  const measure = measures[0];
  if (!measure) throw createError({ statusCode: 404, statusMessage: "Measure not found" });
  const municipalityFields = [
    "id",
    "name",
    "slug",
    "status",
    "state",
    "party_mayor",
    "population",
    "geolocation",
    "localteam_id",
  ];
  const scores = await client
    .request(
      readItems("municipality_scores", {
        filter: {
          catalog_version: { _eq: measure.catalog_version },
          published: { _eq: true },
          percentage_rated: { _gte: 100 },
          municipality: { status: { _eq: "published" } },
        },
        fields: [
          "catalog_version",
          "published",
          "percentage_rated",
          ...municipalityFields.map((field) => `municipality.${field}`),
        ],
        limit: 10001,
      }),
    )
    .then(cmsRows);
  if (scores.length > 10000) throw createError({ statusCode: 502, statusMessage: "Comparison limit exceeded" });
  const published = parseCms(z.array(ComparisonScoreSchema), scores, event, "municipality_scores");
  const municipalities = new Map(
    published.flatMap(({ municipality, ...score }) =>
      municipality?.localteam_id &&
      municipality.status === "published" &&
      score.catalog_version === measure.catalog_version &&
      isMunicipalityScoreComplete(score)
        ? [[municipality.localteam_id, { ...municipality, scores: [score] }] as const]
        : [],
    ),
  );
  const ratings = municipalities.size
    ? await client
        .request(
          publicReadCommand("ratings_measures", {
            filter: {
              measure_id: { _eq: measureId },
              localteam_id: { _in: [...municipalities.keys()] },
              status: { _eq: "published" },
              approved: { _eq: true },
              measure_published: { _eq: true },
            },
            fields: ["rating", "applicable", "localteam_id"],
            limit: 10001,
          }),
        )
        .then(cmsRows)
    : [];
  if (ratings.length > 10000) throw createError({ statusCode: 502, statusMessage: "Comparison limit exceeded" });
  // The history chart needs the complete published coverage even when this
  // measure has no rating row. Other callers only need the existing ratings DTO.
  const ratedTeams = view === "history" ? new Set(ratings.map((row) => row.localteam_id)) : null;
  const result = parseCms(
    MeasureComparisonSchema,
    {
      ratings: ratings.map((row) => {
        const municipality = typeof row.localteam_id === "string" ? municipalities.get(row.localteam_id) : undefined;
        return {
          rating: row.rating,
          applicable: row.applicable,
          localteam_id: {
            id: row.localteam_id,
            municipality_name: municipality?.name,
            municipality_id: [municipality],
          },
        };
      }),
      ...(ratedTeams
        ? {
            unratedMunicipalities: [...municipalities].flatMap(([localteam_id, { name, slug }]) =>
              ratedTeams.has(localteam_id) ? [] : [{ localteam_id, name, slug }],
            ),
          }
        : {}),
    },
    event,
    "ratings_measures",
  );
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return result;
});
