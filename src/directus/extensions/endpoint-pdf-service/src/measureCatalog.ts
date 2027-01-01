import type { AbstractService } from "@directus/types";
import { compile } from "html-to-text";

type CatalogMeasure = {
  status: string;
  catalog_version: { id: string; name: string; hidden: boolean };
  sector_id: { id: string; title: string; slug: string; catalog_sort: number | null } | null;
  measure_id: string;
  name: string;
  slug: string;
  description: string | null;
  description_about: string | null;
  description_benefit: string | null;
  description_evaluation_criteria: string | null;
  impact: number | null;
  social_impact: number | null;
  feasibility_political: string | null;
  feasibility_economical: string | null;
};

const toPlainText = compile({
  wordwrap: false,
  selectors: [
    { selector: "a", options: { ignoreHref: true } },
    { selector: "img", format: "skip" },
  ],
});

function plainText(value: string | null) {
  return value ? toPlainText(value).trim() : "";
}

function catalogEntry(row: CatalogMeasure, version: string) {
  const overview = plainText(row.description_about) || plainText(row.description);
  const benefits = plainText(row.description_benefit);
  return {
    code: row.measure_id,
    name: row.name,
    url: `https://www.stadt-land-klima.de/measures/${encodeURIComponent(row.slug)}?v=${encodeURIComponent(version)}`,
    overview,
    benefits: benefits === overview ? "" : benefits,
    criteria: plainText(row.description_evaluation_criteria),
    climate: row.impact,
    social: row.social_impact,
    controversy: row.feasibility_political,
    cost: row.feasibility_economical,
  };
}

/** The catalogue has no municipality context. Only the scoped measures service can supply data. */
export async function readMeasureCatalog(measures: Pick<AbstractService, "readByQuery">, catalogId: string) {
  const rows = (await measures.readByQuery({
    filter: {
      _and: [
        { catalog_version: { id: { _eq: catalogId } } },
        { catalog_version: { hidden: { _eq: false } } },
        { status: { _eq: "published" } },
      ],
    },
    fields: [
      "catalog_version.id",
      "catalog_version.name",
      "catalog_version.hidden",
      "status",
      "measure_id",
      "name",
      "slug",
      "sector_id.id",
      "sector_id.title",
      "sector_id.slug",
      "sector_id.catalog_sort",
      "description",
      "description_about",
      "description_benefit",
      "description_evaluation_criteria",
      "impact",
      "social_impact",
      "feasibility_political",
      "feasibility_economical",
    ],
    sort: ["measure_id", "id"],
    limit: 501,
  })) as CatalogMeasure[];

  if (!rows.length) return null;
  if (rows.length > 500 || Buffer.byteLength(JSON.stringify(rows)) > 5 * 1024 * 1024) {
    throw new Error("Catalogue exceeds PDF input limits");
  }
  const version = rows[0]!.catalog_version?.name;
  if (!version) return null;
  const groups = new Map<
    string,
    {
      title: string;
      slug: string;
      order: number;
      entries: ReturnType<typeof catalogEntry>[];
    }
  >();
  for (const row of rows) {
    if (
      row.status !== "published" ||
      row.catalog_version?.id !== catalogId ||
      row.catalog_version.hidden !== false ||
      row.catalog_version.name !== version
    ) {
      return null;
    }
    const sector = row.sector_id;
    const key = sector?.id ?? "unassigned";
    const group = groups.get(key) ?? {
      title: sector?.title ?? "Ohne Sektor",
      slug: sector?.slug ?? "",
      order: sector ? (sector.catalog_sort ?? Number.MAX_SAFE_INTEGER) : Infinity,
      entries: [],
    };
    group.entries.push(catalogEntry(row, version));
    groups.set(key, group);
  }

  return {
    version,
    url: `https://www.stadt-land-klima.de/measures?v=${encodeURIComponent(version)}`,
    count: rows.length,
    sectors: [...groups.values()]
      .sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
      .map(({ title, entries }) => ({ title, entries })),
  };
}
