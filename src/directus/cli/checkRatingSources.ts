import { readItems } from "@directus/sdk";
import { readFile } from "node:fs/promises";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { z } from "zod";
import createDirectusClient from "./tasks/shared/createDirectusClient.ts";
import { checkSources, type RatingSource } from "./tasks/special/ratingSources.ts";

const score = z.object({
  catalog_version: z.uuid(),
  municipality: z.object({ localteam_id: z.uuid().nullable() }),
});
const rating = z.object({
  id: z.uuid(),
  localteam_id: z.uuid(),
  source: z.string().max(100000),
  measure_id: z.object({ catalog_version: z.uuid(), measure_id: z.string() }),
});
async function publishedSources() {
  type Catalog = { id: string; hidden: boolean };
  type Municipality = { id: string; status: string; localteam_id: string | null };
  type Measure = { id: string; status: string; measure_id: string; catalog_version: string | Catalog };
  const client = createDirectusClient<{
    municipalities: Municipality[];
    measure_catalog: Catalog[];
    measures: Measure[];
    municipality_scores: {
      id: string;
      published: boolean;
      percentage_rated: number;
      catalog_version: string | Catalog;
      municipality: string | Municipality;
    }[];
    ratings_measures: {
      id: string;
      approved: boolean;
      applicable: boolean;
      status: string;
      rating: number | null;
      source: string | null;
      localteam_id: string | null;
      measure_id: string | Measure;
    }[];
  }>();
  const teams = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const rows = score.array().parse(
      await client.request(
        readItems("municipality_scores", {
          fields: ["catalog_version", { municipality: ["localteam_id"] }],
          filter: {
            published: { _eq: true },
            percentage_rated: { _gte: 100 },
            catalog_version: { hidden: { _eq: false } },
            municipality: { status: { _eq: "published" } },
          },
          sort: ["id"],
          limit: 500,
          offset,
        }),
      ),
    );
    for (const row of rows)
      if (row.municipality.localteam_id) teams.add(row.catalog_version + ":" + row.municipality.localteam_id);
    if (rows.length < 500) break;
    if (offset >= 10000) throw new Error("Score limit exceeded");
  }
  const sources: RatingSource[] = [];
  for (let offset = 0; teams.size; offset += 500) {
    const rows = rating.array().parse(
      await client.request(
        readItems("ratings_measures", {
          fields: ["id", "localteam_id", "source", { measure_id: ["catalog_version", "measure_id"] }],
          filter: {
            approved: { _eq: true },
            applicable: { _eq: true },
            status: { _eq: "published" },
            source: { _nnull: true },
            localteam_id: { _nnull: true },
            rating: { _nnull: true },
            measure_id: { status: { _eq: "published" }, catalog_version: { hidden: { _eq: false } } },
          },
          limit: 500,
          offset,
          sort: ["id"],
        }),
      ),
    );
    for (const row of rows) {
      const catalog = row.measure_id.catalog_version;
      if (teams.has(catalog + ":" + row.localteam_id))
        sources.push({
          rating: row.id,
          team: row.localteam_id,
          catalog,
          measure: row.measure_id.measure_id,
          source: row.source,
        });
    }
    if (rows.length < 500) break;
    if (offset >= 100000) throw new Error("Rating limit exceeded");
  }
  return sources;
}

async function main() {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, previous: { type: "string" } } });
  const previous = new Map<string, string>();
  if (values.previous) {
    const data = values.previous === "-" ? await text(process.stdin) : await readFile(values.previous, "utf8");
    const rows = z
      .array(
        z.object({
          url: z.string(),
          lastDigest: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .optional(),
        }),
      )
      .max(10000)
      .parse(JSON.parse(data).sources);
    for (const row of rows) if (row.lastDigest) previous.set(row.url, row.lastDigest);
  }
  const sources = await checkSources(await publishedSources(), values.check === true, previous);
  process.stdout.write(JSON.stringify({ createdAt: new Date().toISOString(), sources }, null, 2) + "\n");
}
main().catch(() => {
  console.error("Could not check rating sources. Verify CMS access, data limits and the previous report.");
  process.exitCode = 1;
});
