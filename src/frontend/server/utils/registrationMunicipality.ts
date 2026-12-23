import { municipalityKeys, preciseMunicipalityArs } from "../../shared/municipalityArs";
import { readItems } from "@directus/sdk";
import { z } from "zod";
import { createDirectusServerClient } from "./directusServerClient";
import { fetchStadtlandzahl } from "./stadtlandzahl";

const ScoreSchema = z.object({
  catalog_version: z.union([z.string(), z.object({ id: z.string() })]).nullable(),
  published: z.boolean().nullish(),
  percentage_rated: z.union([z.number(), z.string()]).nullish(),
});
const Municipality = z.object({
  ars: z.string().nullable(),
  slug: z.string().nullish(),
  localteam_id: z.string().nullable(),
  scores: ScoreSchema.array().nullish(),
});

export async function registrationMunicipalities(ars: string, name?: string) {
  const client = createDirectusServerClient();
  // Check both keys so teams registered under the broader key remain joinable.
  const keys = municipalityKeys(ars);
  let precise = keys[0]!;
  if (keys.length === 1 && name && ars.endsWith("000")) {
    try {
      const parent = z
        .object({ ars: z.literal(ars), name: z.literal(name), level: z.number().int() })
        .parse(await fetchStadtlandzahl(`/api/areas/${ars}/`, { params: { format: "json" }, timeout: 3000 }));
      precise = await preciseMunicipalityArs(parent, (params) =>
        fetchStadtlandzahl("/api/areas/", { params, timeout: 3000 }),
      );
    } catch {
      // The directory may be unavailable. Keep the submitted key for existing teams.
      precise = ars;
    }
  }
  const matches = Municipality.array().parse(
    await client.request(
      readItems("municipalities", {
        filter: {
          _or: [
            { ars: { _in: [...new Set([...keys, precise])] } },
            ...(name ? [{ ars: { _null: true }, name: { _eq: name } }] : []),
          ],
        },
        fields: ["ars", "slug", "localteam_id", { scores: ["catalog_version", "published", "percentage_rated"] }],
        limit: -1,
      }),
    ),
  );

  // Older records without an ARS can be linked only after checking the official area name.
  let legacyName: string | undefined;
  if (name && matches.some((item) => item.ars === null)) {
    const official = z
      .object({ ars: z.string(), name: z.string() })
      .parse(await fetchStadtlandzahl(`/api/areas/${ars}/`, { params: { format: "json" } }));
    if (official.ars === ars && official.name === name) legacyName = name;
  }
  const eligible = matches.filter((item) => item.ars !== null || legacyName);
  const existing = eligible.find((item) => item.localteam_id);
  return { matches: eligible, legacyName, registrationArs: existing?.ars ?? precise };
}

export async function registrationRating(municipality: z.infer<typeof Municipality>) {
  const client = createDirectusServerClient();
  const catalogues = z.array(z.object({ id: z.string() })).parse(
    await client.request(
      readItems("measure_catalog", {
        filter: { isCurrentBackend: { _eq: true }, hidden: { _neq: true } },
        fields: ["id"],
        limit: 2,
      }),
    ),
  );
  const current = catalogues.length === 1 ? catalogues[0]?.id : undefined;
  return current
    ? municipality.scores?.find(
        (score) =>
          (typeof score.catalog_version === "object" ? score.catalog_version?.id : score.catalog_version) === current,
      )
    : undefined;
}
