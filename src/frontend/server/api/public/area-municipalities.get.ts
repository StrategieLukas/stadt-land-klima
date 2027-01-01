import {
  resolveMunicipality,
  municipalityArs,
  directoryArs,
  municipalityKeys,
} from "~/server/utils/municipalityDirectory";
import { cmsRows } from "~/server/utils/cmsValue";
import { z } from "zod";
import { PublicMunicipalitySchema } from "~/shared/contracts/search";
import { parseCms } from "~/server/utils/parseCms";
import { readItems } from "@directus/sdk";
import { createError, defineEventHandler, getQuery, setResponseHeader } from "h3";
import { createDirectusServerClient } from "../../utils/directusServerClient";
import { readPublicCatalogs, catalogForRequest } from "../../utils/municipalityPageData";

export default defineEventHandler(async (event) => {
  const client = createDirectusServerClient(event);
  const query = getQuery(event);
  const ars =
    typeof query.ars === "string"
      ? query.ars
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const slugs =
    typeof query.slugs === "string"
      ? query.slugs
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const arsPrefix = typeof query.arsPrefix === "string" ? query.arsPrefix : "";
  if (
    ars.length > 200 ||
    slugs.length > 200 ||
    ars.some((code) => !/^\d{2,12}$/.test(code)) ||
    slugs.some((slug) => !/^[a-z0-9-]{1,160}$/.test(slug)) ||
    (arsPrefix && !/^\d{2}$/.test(arsPrefix))
  ) {
    throw createError({ statusCode: 400, statusMessage: "Invalid municipality selection" });
  }
  if (!ars.length && !slugs.length && !arsPrefix) return { municipalities: [] };
  const catalogs = await readPublicCatalogs(event);
  const selectedCatalog = catalogForRequest(catalogs, query.v, false);
  // Search results already hydrate the directory. A direct numeric lookup also works on a cold server.
  if (ars.length === 1 && ars[0]) await resolveMunicipality(ars[0]);
  const identities = [
    ...(ars.length ? [{ ars: { _in: ars.flatMap(municipalityKeys) } }] : []),
    ...(slugs.length ? [{ slug: { _in: slugs } }] : []),
  ];
  const municipalities = await client
    .request(
      readItems("municipalities", {
        filter: {
          status: { _eq: "published" },
          ...(identities.length ? { _or: identities } : {}),
          ...(arsPrefix ? { ars: { _starts_with: arsPrefix } } : {}),
        },
        fields: ["id", "ars", "slug", "name", "status", "localteam_id", "image", "image_credits"],
        limit: 10001,
      }),
    )
    .then(cmsRows);
  if (municipalities.length > 10000)
    throw createError({ statusCode: 502, statusMessage: "Municipality limit exceeded" });
  // An unpublished municipality can already have a team. For explicitly
  // requested ARS only, return presence without exposing any draft records.
  const requested = new Set(
    ars.filter((code) => code.length === 12 && (!arsPrefix || code.startsWith(arsPrefix))).map(directoryArs),
  );
  const teamAreas = new Set<string>();
  if (requested.size) {
    const teams = parseCms(
      z.array(z.object({ ars: z.string().regex(/^\d{12}$/) })).max(400),
      await client.request(
        readItems("municipalities", {
          filter: {
            ars: { _in: [...requested].flatMap(municipalityKeys) },
            status: { _eq: "draft" },
            localteam_id: { _nnull: true },
          },
          fields: ["ars"],
          limit: 401,
        }),
      ),
    );
    for (const team of teams) {
      const area = directoryArs(team.ars);
      if (requested.has(area)) teamAreas.add(area);
    }
  }
  const scores = municipalities.length
    ? await client
        .request(
          readItems("municipality_scores", {
            filter: {
              municipality: { _in: municipalities.map((row) => row.id) },
              catalog_version: { _in: catalogs.map((catalog) => catalog.id) },
              published: { _eq: true },
              percentage_rated: { _gte: 100 },
            },
            fields: ["municipality", "published", "percentage_rated", "score_total", "catalog_version", "rank"],
            limit: 10001,
          }),
        )
        .then(cmsRows)
    : [];
  if (scores.length > 10000) throw createError({ statusCode: 502, statusMessage: "Score limit exceeded" });
  const scoresByMunicipality = Map.groupBy(scores, (score) => score.municipality);
  const catalogNames = new Map(catalogs.map(({ id, name }) => [id, name]));
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return {
    ...(teamAreas.size ? { teamAreas: [...teamAreas] } : {}),
    municipalities: parseCms(
      z.array(PublicMunicipalitySchema),
      municipalities.map((row) => ({
        ...row,
        ars: directoryArs(row.ars),
        municipalityArs: municipalityArs(row.ars),
        ...(!scoresByMunicipality.has(row.id) ? { image: null, image_credits: null } : {}),
        scores: (scoresByMunicipality.get(row.id) ?? [])
          .sort(
            (a, b) =>
              Number(b.catalog_version === selectedCatalog.id) - Number(a.catalog_version === selectedCatalog.id),
          )
          .map(({ municipality: _municipality, ...score }) => ({
            ...score,
            catalog_version: {
              id: score.catalog_version,
              name: typeof score.catalog_version === "string" ? catalogNames.get(score.catalog_version) : undefined,
            },
          })),
      })),
    ),
  };
});
