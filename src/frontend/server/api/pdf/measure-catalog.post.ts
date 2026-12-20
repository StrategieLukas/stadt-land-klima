import { createError, defineEventHandler, readBody } from "h3";
import { MeasureCatalogPdfRequestSchema } from "~/shared/contracts/submissions";
import { pdfRequestBody } from "~/server/utils/pdfResponse";
import { proxyPdf } from "~/server/utils/pdfService";
import { rateLimit } from "../../utils/rateLimit";

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "measure-catalog-pdf"))) {
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }
  const parsed = MeasureCatalogPdfRequestSchema.safeParse(pdfRequestBody(await readBody<unknown>(event)));
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Invalid PDF request" });
  return proxyPdf(event, `measure-catalog/${parsed.data.catalogId}`, {});
});
