import { isPageSlug } from "~/shared/pageRouting";
import { cmsRows } from "~/server/utils/cmsValue";
import { ContentPageSchema } from "~/shared/contracts/content";
import { parseCms } from "~/server/utils/parseCms";
import { readItems } from "@directus/sdk";
import { defineEventHandler, getRouterParam, createError, setResponseHeader } from "h3";
import { createDirectusServerClient } from "../../../utils/directusServerClient";

const pageFields = ["id", "slug", "name", "contents", "status", "content_source", "render_mode", "markdown"];

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  const client = createDirectusServerClient(event);
  const slug = getRouterParam(event, "slug", { decode: true });

  if (!slug || !isPageSlug(slug)) {
    throw createError({ statusCode: 404, statusMessage: "Page not found" });
  }

  const pages = await client
    .request(
      readItems("pages", {
        filter: { slug: { _eq: slug }, status: { _eq: "published" } },
        fields: pageFields,
        limit: 2,
      }),
    )
    .then(cmsRows);

  if (pages.length !== 1 || !pages[0]) {
    throw createError({ statusCode: 404, statusMessage: "Page not found" });
  }

  const page = parseCms(ContentPageSchema, pages[0], event, "pages");
  // Switching sources keeps authored data in Directus, never in the inactive public DTO.
  if (page.content_source) page.contents = null;
  if (page.content_source !== "markdown") page.markdown = null;
  return { page };
});
