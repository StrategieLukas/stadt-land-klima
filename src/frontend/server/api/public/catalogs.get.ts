import { createDirectusServerClient } from "../../utils/directusServerClient";
import { readMunicipalityCatalogs } from "../../utils/municipalityPageData";

export default defineEventHandler(async (event) => {
  try {
    return await readMunicipalityCatalogs(createDirectusServerClient(event), event);
  } catch {
    throw createError({ statusCode: 502, statusMessage: "Catalog data unavailable" });
  }
});
