import { readPublicCatalogs } from "../../utils/municipalityPageData";

export default defineEventHandler(async (event) => {
  try {
    return await readPublicCatalogs(event);
  } catch {
    throw createError({ statusCode: 502, statusMessage: "Catalog data unavailable" });
  }
});
