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
