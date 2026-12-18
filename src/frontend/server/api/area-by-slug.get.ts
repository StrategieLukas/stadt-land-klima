import { preciseMunicipalityArs } from "~/shared/municipalityArs";
import { rateLimit } from "../utils/rateLimit";
import { AreaSchema } from "~/shared/contracts/search";
import { parseCms } from "~/server/utils/parseCms";
import { queryText, queryChoice } from "~/server/utils/publicQuery";
/**
 * Resolves a URL slug like "stadtkreis-karlsruhe" to a full area object
 * via the REST areas endpoint.
 *
 * geo_area (the boundary polygon) is stripped by default — it can be many MB
 * for Germany or states, and is only needed client-side. Pass includeGeo=true
 * to get it (e.g. for the sticky map panel on Kreis/Gemeinde pages).
 * Nearby map lookups also pass requireGeo=true so upstream and missing-geometry
 * failures are returned as errors instead of empty successful responses.
 *
 * The REST API accepts the same slugified prefix-name form directly, so a
 * single request replaces the old multi-step GraphQL search loop.
 */

export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const slug = queryText(query.slug) ?? "";
  const municipal = queryChoice(query.municipalityArs, ["true", "false"]) === "true";
  const requireGeo = queryChoice(query.requireGeo, ["true", "false"]) === "true";
  const geometryOnly = requireGeo || queryChoice(query.geometryOnly, ["true", "false"]) === "true";
  const includeGeo = geometryOnly || queryChoice(query.includeGeo, ["true", "false"]) === "true";
  if (!slug.trim()) {
    if (requireGeo) throw createError({ statusCode: 400, statusMessage: "Area identifier is required" });
    return null;
  }

  try {
    const data = parseCms(
      AreaSchema,
      await fetchStadtlandzahl(`/api/areas/${encodeURIComponent(slug)}/`, {
        ...(geometryOnly ? { params: { geometry_only: "true" } } : {}),
      }),
    );
    if (requireGeo && !data?.geo_area && !data?.geoArea) {
      throw createError({ statusCode: 502, statusMessage: `Geometry missing for area ${slug}` });
    }
    // Retain the requested area for routing, breadcrumbs and boundary lookups.
    // Only the data page requests a more specific code for its products.
    let municipalityArs = data.ars;
    if (municipal && (data.level === 4 || data.level === 5) && (await rateLimit(event, "area-municipality-ars"))) {
      municipalityArs = await preciseMunicipalityArs({ ars: data.ars, level: data.level, name: data.name }, (params) =>
        fetchStadtlandzahl("/api/areas/", { params, timeout: 2000 }),
      ).catch(() => data.ars);
    }
    return {
      ...data,
      ...(!includeGeo ? { geo_area: undefined, geoArea: undefined } : {}),
      ...(municipal ? { municipalityArs } : {}),
    };
  } catch (error) {
    if (requireGeo) throw error;
    return null;
  }
});
