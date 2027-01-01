import { createError, defineEventHandler, getQuery, getRouterParam } from "h3";
import { z } from "zod";
import { MunicipalityPdfRequestSchema } from "~/shared/contracts/submissions";
import { createDirectusServerClient } from "../../../utils/directusServerClient";
import { resolveMunicipalityAssessment } from "../../../utils/municipalityPageData";
import { proxyPdf } from "../../../utils/pdfService";
import { rateLimit } from "../../../utils/rateLimit";

const querySchema = z.strictObject({
  catalogVersion: MunicipalityPdfRequestSchema.shape.catalogVersion.optional(),
  includeSectors: z.enum(["true", "false"]).optional(),
});

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "municipality-pdf"))) {
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }
  const slug = getRouterParam(event, "slug") ?? "";
  const query = querySchema.safeParse(getQuery(event));
  if (!MunicipalityPdfRequestSchema.shape.slug.unwrap().safeParse(slug).success || !query.success) {
    throw createError({ statusCode: 400, statusMessage: "Invalid PDF request" });
  }

  let { catalogVersion } = query.data;
  if (!catalogVersion) {
    const selection = await resolveMunicipalityAssessment(createDirectusServerClient(event), slug);
    if (!selection.score || selection.municipality.slug !== slug)
      throw createError({ statusCode: 404, statusMessage: "PDF not found" });
    const version = MunicipalityPdfRequestSchema.shape.catalogVersion.safeParse(selection.selectedCatalogVersion.name);
    if (!version.success) throw createError({ statusCode: 502, statusMessage: "Invalid catalogue version" });
    catalogVersion = version.data;
  }
  return proxyPdf(event, `municipality/${slug}/${catalogVersion}`, {
    slug,
    includeSectors: query.data.includeSectors === "true",
  });
});
