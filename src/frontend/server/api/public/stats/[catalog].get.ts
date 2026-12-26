import { directoryArs } from "~/server/utils/municipalityDirectory";
import { cmsRecord } from "~/server/utils/cmsValue";
import { z } from "zod";
import { rateLimit } from "../../../utils/rateLimit";
import { participationCounts } from "../../../utils/municipalityParticipation";
import { StatisticsSchema, MunicipalitySchema, NumericSchema } from "~/shared/contracts/municipality";
import { parseCms } from "~/server/utils/parseCms";
import { defineEventHandler, getQuery, getRouterParam, createError, setResponseHeader } from "h3";
import { createDirectusServerClient } from "../../../utils/directusServerClient";
import { readPublicItems } from "../../../utils/publicItems";
import { latestAssessment, readPublicCatalogs, publicMeasureFields } from "../../../utils/municipalityPageData";

import { projectMeasureSector } from "../../../utils/measureSectors";

type Row = Record<string, unknown>;

function pick(row: Row, fields: string[]): Row {
  return Object.fromEntries(fields.map((field) => [field, row[field] ?? null]));
}

const municipalityFields = [
  "id",
  "name",
  "slug",
  "ars",
  "status",
  "localteam_id",
  "state",
  "municipality_type",
  "population",
  "geolocation",
  "date_updated",
];
// The separate municipality list includes locked profiles. Only a completed public score grants artwork.
const scoredMunicipalityFields = [...municipalityFields, "image", "image_credits"];
const scoreFields = [
  "id",
  "catalog_version",
  "published",
  "percentage_rated",
  "score_total",
  "score_max",
  "score_points",
  "rank",
  "sector_scores",
  "score_buildings",
  "score_energy",
  "score_transport",
  "score_industry",
  "score_agriculture",
  "score_management",
];
const measureFields = publicMeasureFields;
const ratingFields = ["measure_id", "rating", "applicable", "localteam_id"];

export default defineEventHandler(async (event) => {
  const includeParticipation = getQuery(event).view === "statistics";
  if (includeParticipation && !(await rateLimit(event, "statistics-participation")))
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  const client = createDirectusServerClient(event);
  const catalogName = getRouterParam(event, "catalog");

  if (!catalogName || !/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(catalogName)) {
    throw createError({ statusCode: 400, statusMessage: "Invalid catalog" });
  }

  const catalogs = await readPublicCatalogs(event);
  const selectedCatalog = catalogs.find((c) => c.name === catalogName);
  if (!selectedCatalog) {
    throw createError({ statusCode: 404, statusMessage: "Catalog not found" });
  }

  // The ranking only consumes scores. Keep the existing statistics response shape.
  const rankingOnly = getQuery(event).view === "ranking";
  const team = { localteam_id: { admin_id: { _nnull: true } } };
  const eligible = { status: { _in: ["draft", "published"] }, ...team };
  const eligiblePublic = { status: { _eq: "published" }, ...(includeParticipation ? team : {}) };
  const [municipalities, scores, measures, participants, progress, assessedAt] = await Promise.all([
    rankingOnly
      ? []
      : readPublicItems(
          "municipalities",
          {
            filter: eligiblePublic,
            fields: municipalityFields,
          },
          undefined,
          event,
        ),
    readPublicItems(
      "municipality_scores",
      {
        filter: {
          catalog_version: { _eq: selectedCatalog.id },
          published: { _eq: true },
          percentage_rated: { _gte: 100 },
          municipality: eligiblePublic,
        },
        fields: [...scoreFields, ...scoredMunicipalityFields.map((field) => `municipality.${field}`)],
      },
      undefined,
      event,
    ),
    rankingOnly
      ? []
      : readPublicItems(
          "measures",
          {
            filter: {
              catalog_version: { _eq: selectedCatalog.id },
              status: { _eq: "published" },
            },
            fields: measureFields,
          },
          undefined,
          event,
        ),
    includeParticipation
      ? readPublicItems(
          "municipalities",
          {
            filter: eligible,
            fields: ["id", "state", "population", "municipality_type"],
          },
          undefined,
          event,
        )
      : [],
    includeParticipation
      ? readPublicItems(
          "municipality_scores",
          {
            filter: { municipality: eligible, catalog_version: { _eq: selectedCatalog.id } },
            fields: ["municipality", "percentage_rated"],
          },
          undefined,
          event,
        )
      : [],
    rankingOnly ? latestAssessment(client, selectedCatalog.id) : undefined,
  ]);
  const localteams = [
    ...new Set(scores.map((score) => cmsRecord(score.municipality ?? {}).localteam_id).filter(Boolean)),
  ];
  const ratings =
    !rankingOnly && localteams.length
      ? await readPublicItems(
          "ratings_measures",
          {
            filter: {
              measure_id: { catalog_version: { _eq: selectedCatalog.id }, status: { _eq: "published" } },
              status: { _eq: "published" },
              approved: { _eq: true },
              measure_published: { _eq: true },
              localteam_id: { _in: localteams },
            },
            fields: ratingFields,
          },
          undefined,
          event,
        )
      : [];

  const publicTown = (row: Row, fields: string[]) => ({ ...pick(row, fields), ars: directoryArs(row.ars) });
  return parseCms(StatisticsSchema, {
    catalogVersion: selectedCatalog,
    assessedAt,
    participation: includeParticipation
      ? participationCounts(
          parseCms(
            z.array(MunicipalitySchema.pick({ id: true, state: true, population: true, municipality_type: true })),
            participants,
          ),
          parseCms(z.array(z.object({ municipality: z.string(), percentage_rated: NumericSchema })), progress),
        )
      : undefined,
    municipalities: municipalities.map((row) => publicTown(row, municipalityFields)),
    scores: scores.map((s) => ({
      ...pick(s, scoreFields),
      catalog_version: selectedCatalog,
      municipality: s.municipality ? publicTown(cmsRecord(s.municipality), scoredMunicipalityFields) : null,
    })),
    measures: measures.map(projectMeasureSector),
    ratings: ratings.map((r) => pick(r, ratingFields)),
  });
});
