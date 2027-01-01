import { createError, defineEventHandler, getQuery } from "h3";
import { MeasureCatalogPdfRequestSchema } from "~/shared/contracts/submissions";
import { catalogForRequest, readPublicCatalogs } from "../../utils/municipalityPageData";
import { measureCatalogPdf } from "../../utils/measureCatalogPdf";
import { rateLimit } from "../../utils/rateLimit";

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "measure-catalog-pdf"))) {
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }
  const query = getQuery(event);
  const input = Object.keys(query).length
    ? query
    : { catalogId: catalogForRequest(await readPublicCatalogs(event), undefined, false).id };
  const parsed = MeasureCatalogPdfRequestSchema.safeParse(input);
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Invalid PDF request" });
  return measureCatalogPdf(event, parsed.data.catalogId);
});
