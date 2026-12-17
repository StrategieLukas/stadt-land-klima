import { z } from "zod";
import { rateLimit } from "~/server/utils/rateLimit";
import { createError, defineEventHandler, setResponseHeader } from "h3";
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
const locations = defineCachedFunction(
  async () => {
    const rows = await readPublicItems(
      "municipalities",
      {
        filter: {
          status: { _eq: "published" },
          // Publishing a municipality does not change its team's default draft status.
          localteam_id: { status: { _in: ["published", "draft"] } },
          geolocation: { _nnull: true },
        },
        fields: ["localteam_id", "geolocation"],
      },
      15000,
    );
    const positions = new Map<string, [number, number]>();
    for (const row of parseCms(z.array(RowSchema), rows)) {
      const [lon, lat] = row.geolocation?.coordinates ?? [];
      // A Lokalteam covering several municipalities is shown once, at its first located municipality.
      if (lon === undefined || lat === undefined || positions.has(row.localteam_id)) continue;
      positions.set(row.localteam_id, [coordinate(lon), coordinate(lat)]);
    }
    return LocalteamLocationsSchema.parse([...positions.values()]);
  },
  { name: "published-localteam-locations", maxAge: 60, swr: false },
);

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "localteam-locations")))
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  const points = await locations();
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return points;
});
