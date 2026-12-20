import { createError, defineEventHandler, readBody } from "h3";
import { MeasureCatalogPdfRequestSchema } from "~/shared/contracts/submissions";
import { pdfRequestBody } from "~/server/utils/pdfResponse";
import { readPublicCatalogs } from "~/server/utils/municipalityPageData";
import { requestErrorStatus } from "~/shared/requestError";
import { proxyPdf } from "~/server/utils/pdfService";
import { rateLimit } from "../../utils/rateLimit";

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "measure-catalog-pdf"))) {
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }
  const parsed = MeasureCatalogPdfRequestSchema.safeParse(pdfRequestBody(await readBody<unknown>(event)));
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Invalid PDF request" });
  const { catalogId } = parsed.data;
  try {
    return await proxyPdf(event, `measure-catalog/${catalogId}`, {});
  } catch (error) {
    if (requestErrorStatus(error) !== 404) throw error;
    // An older CMS without this extension route also returns 404. Only look up
    // visibility on the error path. Never substitute a different version.
    const catalogs = await readPublicCatalogs(event).catch(() => {
      throw createError({ statusCode: 503, statusMessage: "Catalogue service unavailable" });
    });
    if (!catalogs.some((catalog) => catalog.id === catalogId)) {
      throw createError({ statusCode: 404, statusMessage: "Catalogue not found" });
    }
    throw createError({ statusCode: 502, statusMessage: "Catalogue PDF unavailable" });
  }
});
