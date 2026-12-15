import { coalescePublicRead } from "../../utils/coalescePublicRead";
import { sectorsForMeasures } from "~/shared/contracts/sectors";
import { readPublicItems } from "../../utils/publicItems";
import { projectMeasureSector, publicSectorRelationFields } from "../../utils/measureSectors";
import { cmsRows } from "~/server/utils/cmsValue";
import { z } from "zod";
import {
  NewsListSchema,
  EventSchema,
  ContentIdentitySchema,
  ProjectIdentitySchema,
  FileSchema,
  NullableTextSchema,
} from "~/shared/contracts/content";
import { parseCms } from "~/server/utils/parseCms";
import { readItems } from "@directus/sdk";
import { defineEventHandler, setResponseHeader } from "h3";
import { createDirectusServerClient } from "../../utils/directusServerClient";

const readPublished = coalescePublicRead(async (event) => {
  const client = createDirectusServerClient(event);
  const [news, articles, events, catalogs, visitReports] = await Promise.all([
    client
      .request(
        readItems("news_items", {
          filter: { status: { _eq: "published" }, is_tour_redirect: { _eq: false } },
          fields: [
            "id",
            "slug",
            "title",
            "teaser",
            { image: ["id", "type"] },
            "image_credits",
            "date_published",
            "date_created",
          ],
          sort: ["-date_published", "-date_created"],
          limit: 50,
        }),
      )
      .then(cmsRows),
    client
      .request(
        readItems("articles", {
          filter: { status: { _eq: "published" } },
          fields: ["id", "slug", "title", "abstract", { image: ["id", "type"] }, "image_credits", "date_created"],
          sort: ["-date_created"],
          limit: 20,
        }),
      )
      .then(cmsRows),
    client
      .request(
        readItems("events", {
          filter: { status: { _eq: "published" } },
          fields: [
            "id",
            "slug",
            "title",
            "description",
            "event_type",
            "event_category",
            "date_only",
            "start_date",
            "end_date",
            "date_created",
            { image: ["id", "type"] },
            "image_credits",
            "location",
          ],
          sort: ["-start_date"],
          limit: 20,
        }),
      )
      .then(cmsRows),
    client
      .request(
        readItems("measure_catalog", {
          filter: { hidden: { _eq: false } },
          fields: ["id", "name", "date_created"],
          sort: ["-date_created"],
          limit: 10,
        }),
      )
      .then(cmsRows),
    client
      .request(
        readItems("success_project_tour_stops", {
          filter: {
            status: { _eq: "published" },
            report_status: { _eq: "published" },
            tour: { status: { _eq: "published" } },
          },
          fields: [
            "id",
            "slug",
            "report_title",
            "title",
            "teaser",
            "date_published",
            "image_credits",
            "start_date",
            "end_date",
            "date_only",
            "location",
            { image: ["id", "type"] },
            { tour: ["slug"] },
          ],
          sort: ["-date_published"],
          limit: 50,
        }),
      )
      .then(cmsRows),
  ]);
  const visibleCatalogs = parseCms(
    z.array(z.object({ id: z.string(), name: z.string(), date_created: NullableTextSchema })),
    catalogs,
    event,
    "measure_catalog",
  );
  const catalogueMeasures = visibleCatalogs.length
    ? await readPublicItems(
        "measures",
        {
          fields: ["catalog_version", ...publicSectorRelationFields],
          filter: {
            catalog_version: { _in: visibleCatalogs.map(({ id }) => id) },
            status: { _eq: "published" },
            sector_id: { _nnull: true },
          },
        },
        5000,
        event,
      )
    : [];

  return {
    news: parseCms(z.array(NewsListSchema), news, event, "news_items"),
    articles: parseCms(
      z.array(
        ProjectIdentitySchema.extend({
          abstract: NullableTextSchema,
          image: FileSchema.nullish().transform((value) => value ?? null),
          image_credits: NullableTextSchema,
          date_created: NullableTextSchema,
        }),
      ),
      articles,
      event,
      "articles",
    ),
    events: parseCms(z.array(EventSchema.extend({ date_created: NullableTextSchema })), events, event, "events"),
    catalogs: visibleCatalogs.map((catalog) => ({
      ...catalog,
      sectors: sectorsForMeasures(
        catalogueMeasures.filter((row) => row.catalog_version === catalog.id).map(projectMeasureSector),
        "catalog_sort",
      ),
    })),
    visitReports: parseCms(
      z.array(
        ContentIdentitySchema.extend({
          report_title: NullableTextSchema,
          teaser: NullableTextSchema,
          date_published: NullableTextSchema,
          image_credits: NullableTextSchema,
          start_date: z.string(),
          end_date: NullableTextSchema,
          date_only: z.boolean(),
          location: NullableTextSchema,
          image: FileSchema.nullish().transform((value) => value ?? null),
          tour: z.object({ slug: z.string() }),
        }),
      ),
      visitReports,
      event,
      "success_project_tour_stops",
    ),
  };
});

export default defineEventHandler(async (event) => {
  const result = await readPublished(event);
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return result;
});
