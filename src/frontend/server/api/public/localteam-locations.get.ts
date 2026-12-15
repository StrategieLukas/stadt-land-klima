import { z } from "zod";
import { defineEventHandler, setResponseHeader } from "h3";
import { LocalteamLocationsSchema } from "~/shared/contracts/content";
import { PointSchema } from "~/shared/contracts/municipality";
import { parseCms } from "~/server/utils/parseCms";
import { readPublicItems } from "../../utils/publicItems";

const RowSchema = z.object({
  localteam_id: z.union([z.string(), z.number()]).transform(String),
  geolocation: PointSchema.nullish().catch(null),
});

/** Rounding to two decimals (~1 km) is plenty for a thumbnail and avoids publishing exact points. */
const coordinate = (value: number) => Math.round(value * 100) / 100;

/** One map position per Lokalteam, for the Germany thumbnail on the organisation page. */
export default defineEventHandler(async (event) => {
  const rows = await readPublicItems("municipalities", {
    filter: {
      status: { _in: ["published", "draft"] },
      localteam_id: { _nnull: true, status: { _neq: "archived" } },
      geolocation: { _nnull: true },
    },
    fields: ["localteam_id", "geolocation"],
  });
  const positions = new Map<string, [number, number]>();
  for (const row of parseCms(z.array(RowSchema), rows)) {
    const [lon, lat] = row.geolocation?.coordinates ?? [];
    // A Lokalteam covering several municipalities is shown once, at its first located municipality.
    if (lon === undefined || lat === undefined || positions.has(row.localteam_id)) continue;
    positions.set(row.localteam_id, [coordinate(lon), coordinate(lat)]);
  }
  setResponseHeader(event, "Cache-Control", "public, max-age=300");
  return LocalteamLocationsSchema.parse([...positions.values()]);
});
