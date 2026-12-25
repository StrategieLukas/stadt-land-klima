import { stateScope } from "~/utils/dataRegions";
import { z } from "zod";
import { AreaSchema } from "~/shared/contracts/search";
/**
 * Convert a prefix + name pair to a URL-safe slug.
 * e.g. "Stadtkreis" + "Karlsruhe"  → "stadtkreis_karlsruhe"
 *      "Gemeinde"   + "Bühl"        → "gemeinde_buehl"
 *      "Einheitsgemeinde" + "Weingarten (Baden)" → "einheitsgemeinde_weingarten-baden"
 *      "Verwaltungsgemeinschaft" + "Singen (Hohentwiel)" → "verwaltungsgemeinschaft_singen-hohentwiel"
 */
export function areaToSlug(prefix: string, name: string) {
  return (prefix + "_" + name)
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9_]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function dataAreaHref(area: { level?: number | null | undefined; ars: string; prefix: string; name: string }) {
  const scope = area.level === 2 ? stateScope(area.ars) : undefined;
  return scope ? `/data?scope=${scope}` : `/data/${areaToSlug(area.prefix, area.name)}`;
}

/**
 * Resolve a slug like "stadtkreis_karlsruhe" to a full area object.
 * Calls the Nuxt server route /api/area-by-slug which proxies to the REST
 * areas endpoint (works in both SSR and CSR contexts).
 */
export async function resolveSlugToArea(slug: string, geometryOnly = false) {
  if (!slug) return null;
  try {
    return AreaSchema.nullable().parse(
      await $fetch("/api/area-by-slug", { params: { slug, geometryOnly: geometryOnly ? "true" : undefined } }),
    );
  } catch {
    return null;
  }
}

/**
 * Build the breadcrumb chain (ancestor areas) for a given area.
 * Calls the internal Nuxt server route /api/area-ancestors, which proxies to
 * the stadtlandzahl backend using the correct Docker-internal URL.
 *
 * Returns an array ordered from Bundesland to nearest parent (excluding Germany
 * itself — rendered as a hardcoded first crumb in the template).
 * Level 3 (Regierungsbezirke) is excluded by the backend.
 */
export async function fetchContainedBy(ars: string, level: number) {
  if (!ars || level <= 2) return [];
  try {
    const res = await $fetch("/api/area-ancestors", { params: { ars } });
    return z.object({ ancestors: z.array(AreaSchema) }).parse(res).ancestors;
  } catch {
    return [];
  }
}
