import { resolveMunicipality, directoryArs, municipalityKeys } from "~/server/utils/municipalityDirectory";
import { readItems } from "@directus/sdk";
import { z } from "zod";
import {
  LocalGroupAreaSlugSchema,
  LocalGroupsResponseSchema,
  LocalGroupSchema,
  MunicipalityArsSchema,
} from "~/shared/contracts/localGroups";
import { cmsRows } from "~/server/utils/cmsValue";

const AssignmentSchema = z.object({
  ars: MunicipalityArsSchema,
  area_name: z.string().min(1).max(255),
  group_id: z.unknown(),
});
const GroupRowSchema = z.object({
  id: z.unknown(),
  name: z.unknown(),
  url: z.unknown(),
  logo: z
    .object({ folder: z.object({ name: z.literal("local_group_logos") }) })
    .loose()
    .nullish()
    .catch(null),
});
const empty = { area: null, groups: [] };

export default defineEventHandler(async (event) => {
  const selector = LocalGroupAreaSlugSchema.safeParse(getRouterParam(event, "area"));
  if (!selector.success || Object.keys(getQuery(event)).length) {
    throw createError({ statusCode: 400, statusMessage: "Invalid area identifier" });
  }
  await resolveMunicipality(selector.data);
  const filter = MunicipalityArsSchema.safeParse(selector.data).success
    ? { ars: { _in: municipalityKeys(selector.data) } }
    : { area_slug: { _eq: selector.data } };
  const client = createDirectusServerClient(event);
  try {
    const rows = cmsRows(
      await client.request(
        readItems("local_group_areas", {
          filter: { ...filter, group_id: { status: { _eq: "published" } } },
          fields: [
            "ars",
            "area_name",
            "group_id.id",
            "group_id.name",
            "group_id.url",
            "group_id.logo.id",
            "group_id.logo.type",
            "group_id.logo.folder.name",
          ],
          sort: ["group_id.name", "group_id.id"],
          limit: 101,
        }),
      ),
    );
    const assignments = parseCms(z.array(AssignmentSchema).max(100), rows, event, "local_group_areas");
    const place = assignments[0];
    if (!place || assignments.some(({ ars }) => directoryArs(ars) !== directoryArs(place.ars))) return empty;
    const groups = assignments.flatMap(({ group_id }) => {
      const row = GroupRowSchema.safeParse(group_id);
      if (!row.success) return [];
      const group = LocalGroupSchema.safeParse({ ...row.data, logo: row.data.logo ?? null });
      return group.success ? [group.data] : [];
    });
    setResponseHeader(event, "Cache-Control", "public, max-age=60");
    return parseCms(
      LocalGroupsResponseSchema,
      {
        area: { ars: directoryArs(place.ars), name: place.area_name },
        groups: [...new Map(groups.map((group) => [group.id, group])).values()],
      },
      event,
      "local_groups",
    );
  } catch {
    throw createError({ statusCode: 502, statusMessage: "Local groups unavailable" });
  }
});
