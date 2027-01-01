import { aggregate, readItems } from "@directus/sdk";
import { createError, defineEventHandler, setResponseHeader } from "h3";
import { z } from "zod";
import { ContentIdentitySchema, FileSchema, ProjectIdentitySchema } from "~/shared/contracts/content";
import { coalescePublicRead } from "../../utils/coalescePublicRead";
import { createDirectusServerClient } from "../../utils/directusServerClient";
import { catalogForRequest, readPublicCatalogs } from "../../utils/municipalityPageData";
import { parseCms } from "../../utils/parseCms";
import { rateLimit } from "../../utils/rateLimit";

const cardFields = ["id", "slug", "title", { image: ["id", "type"] }];
const image = FileSchema.nullish().transform((value) => value ?? null);
const countSchema = z.tuple([
  z.object({
    count: z.object({
      id: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().nonnegative()),
    }),
  }),
]);

// The homepage needs neither measure descriptions nor the news feed's events, stops and sector history.
const readLandingPage = coalescePublicRead(async (event) => {
  const client = createDirectusServerClient(event);
  const catalog = catalogForRequest(await readPublicCatalogs(event), undefined, false);
  const [counts, articles, news] = await Promise.all([
    client.request(
      aggregate("measures", {
        aggregate: { count: ["id"] },
        query: { filter: { catalog_version: { _eq: catalog.id }, status: { _eq: "published" } } },
      }),
    ),
    client.request(
      readItems("articles", {
        filter: { status: { _eq: "published" } },
        fields: cardFields,
        sort: ["-date_created"],
        limit: 3,
      }),
    ),
    client.request(
      readItems("news_items", {
        filter: { status: { _eq: "published" }, is_tour_redirect: { _eq: false } },
        fields: cardFields,
        sort: ["-date_published", "-date_created"],
        limit: 3,
      }),
    ),
  ]);
  return {
    catalog: catalog.name,
    measureCount: parseCms(countSchema, counts, event, "measures")[0].count.id,
    projects: parseCms(z.array(ProjectIdentitySchema.extend({ image })).max(3), articles, event, "articles"),
    news: parseCms(z.array(ContentIdentitySchema.extend({ image })).max(3), news, event, "news_items"),
  };
});

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "landing-page")))
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  const result = await readLandingPage(event);
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return result;
});
