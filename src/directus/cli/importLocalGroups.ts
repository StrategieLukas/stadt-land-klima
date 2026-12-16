import { createItem, readItems, updateItem } from "@directus/sdk";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import createDirectusClient from "./tasks/shared/createDirectusClient.ts";
import {
  arsSchema,
  locationKey,
  parseFfb,
  parseFff,
  parseLocalZero,
  partnerSchema,
  partnerUrls,
  sourceEntrySchema,
  stateCode,
  type SourceEntry,
} from "./tasks/special/localGroupSources.ts";

type Stored = { id: string; source_key: string; source_snapshot: SourceEntry | null };
type Group = Partial<Stored> & {
  name?: string;
  url?: string;
  status?: "draft";
  source_seen_at?: string;
  areas?: { ars: string }[];
};
type Cms = { local_groups: Group[] };

async function readJson(url: URL) {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "error" });
  if (!response.ok) throw new Error(`Area lookup returned HTTP ${response.status}`);
  return response.json();
}

const areaSchema = z.object({ ars: arsSchema, name: z.string() });
async function resolveArea(row: SourceEntry, base: string) {
  if (row.ars) {
    const url = new URL("/api/area-by-slug", base);
    url.searchParams.set("slug", row.ars);
    const match = areaSchema.parse(await readJson(url));
    if (match.ars !== row.ars) throw new Error("Area lookup returned a different ARS");
    return row.ars;
  }
  const state = stateCode(row.state);
  if (!row.place || !state) return null;
  const url = new URL("/api/area-search", base);
  url.searchParams.set("term", row.place);
  url.searchParams.set("mode", "reasonable");
  const matches = z
    .array(areaSchema)
    .parse(await readJson(url))
    .filter((area) => area.ars.startsWith(state) && locationKey(area.name) === locationKey(row.place!));
  return matches.length === 1 ? matches[0].ars : null;
}

async function main() {
  const { values } = parseArgs({
    options: {
      source: { type: "string" },
      input: { type: "string" },
      mapping: { type: "string" },
      apply: { type: "boolean" },
    },
  });
  const source = partnerSchema.parse(values.source);
  const mapping = new Map(
    values.mapping
      ? Object.entries(z.record(z.string(), arsSchema).parse(JSON.parse(await readFile(values.mapping, "utf8"))))
      : [],
  );
  const seenAt = new Date().toISOString();
  let incoming;
  if (values.input) {
    incoming = JSON.parse(await readFile(values.input, "utf8")) as unknown;
  } else {
    const response = await fetch(partnerUrls[source], { signal: AbortSignal.timeout(20_000), redirect: "error" });
    if (!response.ok) throw new Error(`Partner returned HTTP ${response.status}`);
    const body = await response.text();
    incoming =
      source === "fff"
        ? parseFff(body)
        : source === "ffb"
          ? parseFfb(JSON.parse(body))
          : parseLocalZero(JSON.parse(body));
  }
  const entries = z.array(sourceEntrySchema).min(1).max(5000).parse(incoming);
  const keyed = new Map(entries.map((entry) => [entry.key, entry]));
  if (keyed.size !== entries.length) throw new Error("Partner data contains duplicate entry keys");

  const client = createDirectusClient<Cms>();
  const stored = z
    .array(z.object({ id: z.uuid(), source_key: z.string(), source_snapshot: sourceEntrySchema.nullable() }))
    .parse(
      await client.request(
        readItems("local_groups", {
          filter: { source_key: { _starts_with: `${source}:` } },
          fields: ["id", "source_key", "source_snapshot"],
          limit: -1,
        }),
      ),
    );
  const remaining = new Map(stored.map((row) => [row.source_key, row]));
  const plan: { key: string; existing?: Stored; snapshot: SourceEntry }[] = [];
  const base = process.env.LOCAL_GROUP_AREAS_URL || "http://frontend:3000";
  for (const entry of entries) {
    const key = `${source}:${entry.key}`;
    const existing = remaining.get(key);
    remaining.delete(key);
    const suggested = { ...entry, ars: mapping.get(entry.key) ?? entry.ars };
    const previous = existing?.source_snapshot;
    const ars =
      suggested.ars || !previous?.ars || previous.place !== suggested.place || previous.state !== suggested.state
        ? await resolveArea(suggested, base)
        : previous.ars;
    const snapshot = { ...suggested, ars };
    plan.push({ key, existing, snapshot });
  }
  console.log(
    JSON.stringify(
      {
        source,
        added: plan.filter(({ existing }) => !existing).map(({ snapshot }) => snapshot),
        changed: plan
          .filter(
            ({ existing, snapshot }) =>
              existing && JSON.stringify(existing.source_snapshot) !== JSON.stringify(snapshot),
          )
          .map(({ snapshot }) => snapshot),
        unresolved: plan.filter(({ snapshot }) => !snapshot.ars || !snapshot.url).map(({ key }) => key),
        missing: [...remaining.keys()],
      },
      null,
      2,
    ),
  );
  if (!values.apply) return;

  // A refresh observes source data. Directus editors own published fields and assignments.
  for (const { key, existing, snapshot } of plan) {
    const observation = { source_seen_at: seenAt, source_snapshot: snapshot };
    if (existing) {
      await client.request(updateItem("local_groups", existing.id, observation));
    } else if (snapshot.url) {
      await client.request(
        createItem("local_groups", {
          ...observation,
          source_key: key,
          name: snapshot.name,
          url: snapshot.url,
          status: "draft",
          ...(snapshot.ars ? { areas: [{ ars: snapshot.ars }] } : {}),
        }),
      );
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Local group import failed");
  process.exitCode = 1;
});
