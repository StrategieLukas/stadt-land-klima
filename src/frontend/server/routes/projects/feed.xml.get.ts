import { readItems } from "@directus/sdk";
import { createError, defineEventHandler, setResponseHeader } from "h3";
import { z } from "zod";
import { PROJECT_FEED_TYPE } from "~/shared/projectFeed";
import { createDirectusServerClient } from "../../utils/directusServerClient";
import { parseCms } from "../../utils/parseCms";
import { ProjectFeedItemSchema, renderProjectFeed } from "../../utils/projectFeed";
import { rateLimit } from "../../utils/rateLimit";

const readFeed = defineCachedFunction(
  async () => {
    const rows = await createDirectusServerClient().request(
      readItems("articles", {
        fields: ["id", "slug", "title", "abstract", "date_created"],
        filter: { status: { _eq: "published" } },
        sort: ["-date_created", "-id"],
        limit: 50,
      }),
    );
    const projects = parseCms(z.array(ProjectFeedItemSchema), rows);
    return renderProjectFeed(projects, useRuntimeConfig().public.siteUrl);
  },
  { name: "public-project-feed", maxAge: 60, swr: false },
);

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "project-feed"))) throw createError({ statusCode: 429 });

  const feed = await readFeed();
  setResponseHeader(event, "Content-Type", `${PROJECT_FEED_TYPE}; charset=utf-8`);
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return feed;
});
