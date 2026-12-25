import { z } from "zod";
import {
  legacyIdentity,
  resolveAreaIdentity,
  type MunicipalityIdentity,
  type SlzAreaKey,
} from "~/shared/municipalityArs";
import { fetchStadtlandzahl } from "./stadtlandzahl";

const fullKey = /^\d{12}$/;
const response = z.object({
  results: z
    .array(z.object({ ars: z.string().regex(fullKey), municipality_ars: z.string().regex(fullKey).nullish() }))
    .max(8),
});
type Entry = { identity: MunicipalityIdentity; expires: number };
const entries = new Map<string, Entry>();
const pending = new Map<string, Promise<MunicipalityIdentity>>();

function cached(key: string) {
  const hit = entries.get(key);
  if (hit && hit.expires > Date.now()) return hit.identity;
  entries.delete(key);
  return undefined;
}

function lookup(key: string) {
  const live = cached(key);
  if (live) return live;
  const legacy = legacyIdentity(key);
  // A previously paired key can become a separate stored area, or lose its link.
  const other = key === legacy.area ? legacy.municipality : legacy.area;
  if (other && cached(other)) return { area: key, municipality: null };
  return legacy;
}

// Bulk maps and statistics must never issue one upstream request per CMS row.
export function directoryArs<T>(ars: T): T | string {
  return typeof ars === "string" ? lookup(ars).area : ars;
}

export function municipalityArs(ars: unknown) {
  return typeof ars === "string" ? lookup(ars).municipality : null;
}

export function municipalityKeys(ars: string) {
  const { area, municipality } = lookup(ars);
  return municipality && municipality !== area ? [area, municipality] : [area];
}

async function search(key: string) {
  const result = await fetchStadtlandzahl("/api/search/areas/", { params: { q: key }, timeout: 2000 });
  return response.parse(result).results;
}

function remember(identity: MunicipalityIdentity) {
  const entry = { identity, expires: Date.now() + 10 * 60_000 };
  const keys = new Set([identity.area, identity.municipality]);
  for (const key of keys) {
    if (!key) continue;
    const old = entries.get(key);
    if (old) forget(old);
  }
  for (const key of keys) if (key) entries.set(key, entry);
  while (entries.size > 20000) {
    const first = entries.values().next();
    if (first.done) break;
    forget(first.value);
  }
  return identity;
}

function forget(entry: Entry) {
  entries.delete(entry.identity.area);
  if (entry.identity.municipality) entries.delete(entry.identity.municipality);
}

/** Resolve single identifiers or hydrate joins from checked SLZ results. Never trust a client-supplied pair. */
export async function resolveMunicipality(ars: string, source?: SlzAreaKey): Promise<MunicipalityIdentity> {
  if (!fullKey.test(ars)) return { area: ars, municipality: null };
  const hit = cached(ars);
  if (
    hit &&
    (source?.municipality_ars === undefined || (hit.area === ars && hit.municipality === source.municipality_ars))
  )
    return hit;
  if (source?.municipality_ars === null || source?.municipality_ars === ars) {
    pending.delete(ars);
    return remember({ area: ars, municipality: source.municipality_ars });
  }
  const active = pending.get(ars);
  if (active) return active;
  const fallback = () => (source?.municipality_ars !== undefined ? { area: ars, municipality: null } : lookup(ars));
  if (pending.size >= 32) return fallback();
  const task: Promise<MunicipalityIdentity> = resolveAreaIdentity(ars, search, source)
    .then((identity) => (pending.get(ars) === task ? remember(identity) : lookup(ars)))
    .catch(fallback)
    .finally(() => {
      if (pending.get(ars) === task) pending.delete(ars);
    });
  pending.set(ars, task);
  return task;
}

export async function resolveAreaId(id: string) {
  const match = /(^|--)(\d{12})$/.exec(id);
  if (!match?.[2]) return id;
  return id.slice(0, -12) + (await resolveMunicipality(match[2])).area;
}
