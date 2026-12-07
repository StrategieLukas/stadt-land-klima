import { z } from "zod";
import { routeSlug } from "~/shared/routeValues";
import { createDirectusServerClient } from "./directusServerClient";
import { readMunicipalityCatalogs } from "./municipalityPageData";
import { parseCms } from "./parseCms";
import { readPublicItems } from "./publicItems";

const referenceSchema = z.object({ slug: z.string().nullable(), name: z.string() });
type Reference = z.output<typeof referenceSchema>;

function detailLinks(rows: Reference[], section: "municipalities" | "measures", reserved: string) {
  const links = new Map<string, { slug: string; name: string; path: string }>();
  for (const { slug: value, name } of rows) {
    const slug = routeSlug(value);
    if (slug && slug !== reserved) links.set(slug, { slug, name, path: `/${section}/${slug}` });
  }
  return [...links.values()];
}

/** Match the catalogue opened by unversioned detail URLs. Cache only the public projection. */
export const readPublicClimateReferences = defineCachedFunction(
  async () => {
    const catalogs = await readMunicipalityCatalogs(createDirectusServerClient());
    const catalog = catalogs.find((item) => item.isCurrentFrontend);
    if (!catalog) return { municipalities: [], measures: [], measureCount: 0 };

    const [scoreRows, measureRows] = await Promise.all([
      readPublicItems("municipality_scores", {
        fields: ["municipality.slug", "municipality.name"],
        filter: {
          catalog_version: { _eq: catalog.id },
          published: { _eq: true },
          percentage_rated: { _gte: 100 },
          municipality: { status: { _eq: "published" } },
        },
        sort: ["municipality.slug", "id"],
      }),
      readPublicItems("measures", {
        fields: ["slug", "name"],
        filter: { catalog_version: { _eq: catalog.id }, status: { _eq: "published" } },
        sort: ["measure_id", "id"],
      }),
    ]);

    const scores = parseCms(z.array(z.object({ municipality: referenceSchema })), scoreRows);
    const measures = parseCms(z.array(referenceSchema), measureRows);
    return {
      municipalities: detailLinks(
        scores.map((score) => score.municipality),
        "municipalities",
        "updates",
      ),
      measures: detailLinks(measures, "measures", "sectors"),
      measureCount: measures.length,
    };
  },
  { name: "public-climate-references", maxAge: 60, swr: false },
);
