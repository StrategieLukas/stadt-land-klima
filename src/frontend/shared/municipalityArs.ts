import { z } from "zod";

// Aachen is recorded under its municipal ARS in the CMS. The area directory
// serves the equivalent independent municipality under the level-5 code only.
// Never infer equivalence by trimming other ARS values or matching town names.
const aachenDirectory = "053340002000";
const aachenMunicipality = "053340002002";

export function directoryArs<T>(ars: T): T | string {
  return ars === aachenMunicipality ? aachenDirectory : ars;
}

export function municipalityKeys(ars: string) {
  return directoryArs(ars) === aachenDirectory ? [aachenDirectory, aachenMunicipality] : [ars];
}

const code = z.string().regex(/^(0[1-9]|1[0-6])\d{10}$/);
const area = z.object({ ars: code, level: z.number().int(), name: z.string().trim().min(1) });
export const areaChildren = z.object({
  count: z.number().int().nonnegative(),
  next: z.string().nullish(),
  results: area.array().max(2),
});

// A name search or population match alone cannot establish equal coverage.
// Query the whole ARS subtree without a name or rating-eligibility filter.
// Only one child at the requested level must cover the entire parent.
export async function preciseMunicipalityArs(
  parent: z.infer<typeof area>,
  children: (params: { ars: string; level: string; limit: string }) => Promise<unknown>,
) {
  const size = parent.level === 4 ? 5 : parent.level === 5 ? 9 : 0;
  if (!size || !code.safeParse(parent.ars).success || !/^0+$/.test(parent.ars.slice(size))) return parent.ars;
  const prefix = parent.ars.slice(0, size);
  for (let level = 6; level > parent.level; level--) {
    const page = areaChildren.safeParse(await children({ ars: prefix, level: String(level), limit: "2" }));
    if (!page.success || page.data.count !== 1 || page.data.next || page.data.results.length !== 1) continue;
    const candidate = page.data.results[0]!;
    if (
      candidate.level !== level ||
      !candidate.ars.startsWith(prefix) ||
      candidate.name.localeCompare(parent.name, "de", { sensitivity: "accent" }) !== 0
    )
      continue;
    return candidate.ars;
  }
  return parent.ars;
}
