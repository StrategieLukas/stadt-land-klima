import { createError, type H3Event } from "h3";
import { readPublicCatalogs } from "./municipalityPageData";
import { requestErrorStatus } from "~/shared/requestError";
import { proxyPdf } from "./pdfService";

export async function measureCatalogPdf(event: H3Event, catalogId: string) {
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
}
