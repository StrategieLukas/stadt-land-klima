import { equivalentMunicipalities } from "./municipalityArsData.ts";

// SLZ uses the least specific record within each exact VG250 geometry group.
// Expand only verified pairs from the same boundary edition. A shared prefix,
// name or single search result cannot establish equivalence.
const byArea = new Map<string, string>();
const byMunicipality = new Map<string, string>();
for (const municipality of equivalentMunicipalities) {
  const area = municipality.slice(0, 9) + "000";
  byArea.set(area, municipality);
  byMunicipality.set(municipality, area);
}

export function directoryArs<T>(ars: T): T | string {
  return typeof ars === "string" ? (byMunicipality.get(ars) ?? ars) : ars;
}

export function preciseMunicipalityArs(ars: string) {
  return byArea.get(ars) ?? ars;
}

export function municipalityKeys(ars: string) {
  const area = directoryArs(ars);
  const municipality = byArea.get(area);
  return municipality ? [area, municipality] : [area];
}

export function directoryAreaId(slug: string) {
  return slug.replace(/(^|--)(\d{12})$/, (_, prefix: string, ars: string) => prefix + directoryArs(ars));
}

export type SlzAreaKey = { ars: string; municipality_ars?: string | null | undefined };
export type MunicipalityIdentity = { area: string; municipality: string | null };

export function legacyIdentity(ars: string): MunicipalityIdentity {
  const area = directoryArs(ars);
  return { area, municipality: byArea.get(area) ?? null };
}

// Numeric autocomplete is the small, geometry-free exact lookup in SLZ #14.
// A null source code is meaningful. Only older responses omit the field.
export async function resolveAreaIdentity(
  ars: string,
  search: (key: string) => Promise<SlzAreaKey[]>,
  source?: SlzAreaKey,
  fallback: (key: string) => MunicipalityIdentity = legacyIdentity,
): Promise<MunicipalityIdentity> {
  const single = (rows: SlzAreaKey[], key: string) => {
    const exact = rows.filter((row) => row.ars === key);
    if (exact.length) return exact.length === 1 ? exact[0] : undefined;
    return rows.length === 1 && rows[0]?.municipality_ars === key ? rows[0] : undefined;
  };
  const unpaired = { area: ars, municipality: null };
  const rows = source ? [source] : await search(ars);
  if (!rows.length) {
    // An alias can disappear after reimport. Check the former stored key before using the snapshot.
    const former = directoryArs(ars);
    if (former !== ars) {
      const current = await search(former);
      if (current.some((row) => row.municipality_ars !== undefined)) return unpaired;
    }
    return fallback(ars);
  }
  const row = single(rows, ars);
  if (!row) return rows.every((item) => item.municipality_ars === undefined) ? fallback(ars) : unpaired;
  if (row.municipality_ars === undefined) return fallback(ars);
  const municipality = row.municipality_ars;
  if (!municipality || municipality === row.ars || municipality === ars) return { area: row.ars, municipality };
  // A different area may actually own the suggested key. Ask SLZ which stored row wins.
  const reverse = single(await search(municipality), municipality);
  return reverse?.ars === row.ars && reverse.municipality_ars === municipality
    ? { area: row.ars, municipality }
    : unpaired;
}
