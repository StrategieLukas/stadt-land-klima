import { z } from "zod";
import { GeoFeatureSchema } from "~/shared/contracts/geometry";
import { visualizationUrl } from "~/shared/visualizationSafety";

// Limit aggregate work even if an upstream keeps returning distinct next links.
const maxPages = 250;

const ItemPageSchema = z
  .object({
    type: z.literal("FeatureCollection"),
    features: z.array(GeoFeatureSchema),
    links: z.array(z.object({ rel: z.string(), href: z.string() })).default([]),
    numberMatched: z.number().int().nonnegative().nullish(),
    next: z.string().nullish(),
  })
  .loose();

export type CollectionItems = z.infer<typeof ItemPageSchema>;

export function isCollectionItemsUrl(input: string): boolean {
  return /\/api\/collections\/[^/]+\/items\/?$/.test(new URL(input, window.location.origin).pathname);
}

// Only pagination controls may change. In particular preserve the area, edition and geometry filters.
function collectionFilters(url: URL) {
  const params = new URL(url).searchParams;
  for (const key of ["offset", "limit", "cursor", "page"]) params.delete(key);
  params.sort();
  return params.toString();
}

// Anonymous GeoJSON rows have no stable identifier. Detect exact repeats across pages
// without conflating different properties at the same coordinates.
function anonymousKey(feature: CollectionItems["features"][number]) {
  return JSON.stringify(feature, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : value,
  );
}

/** Read bounded pages through the supplied collection URL; never request no_page. */
export async function fetchCollectionItems(input: string, signal?: AbortSignal): Promise<CollectionItems> {
  const first = new URL(visualizationUrl(input, window.location.origin), window.location.origin);
  first.searchParams.delete("no_page");
  first.searchParams.set("limit", "1000");
  const visited = new Set<string>();
  const filters = collectionFilters(first);
  const ids = new Set<string>();
  const anonymousPages = new Map<string, number>();
  let expected: number | undefined;
  const features: CollectionItems["features"] = [];
  let firstPage: CollectionItems | undefined;
  let url: URL | undefined = first;
  while (url) {
    visualizationUrl(url.toString(), window.location.origin);
    if (
      url.origin !== first.origin ||
      url.pathname !== first.pathname ||
      collectionFilters(url) !== filters ||
      url.searchParams.getAll("area").length > 1 ||
      visited.size >= maxPages ||
      visited.has(url.href)
    ) {
      throw new Error("Invalid collection pagination link");
    }
    visited.add(url.href);
    // Classified road networks currently return the whole geometry even with
    // limit=1000 (Karlsruhe is ~13 MB). Keep cancellation and a finite deadline
    // while allowing the upstream computation and body download to finish.
    const deadline = AbortSignal.timeout(60000);
    const response = await fetch(url, {
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      credentials: "omit",
      redirect: "error",
    });
    if (!response.ok) throw new Error(`Collection page returned HTTP ${response.status}`);
    const page = ItemPageSchema.parse(await response.json());
    firstPage ??= page;
    if (page.numberMatched != null) {
      expected ??= page.numberMatched;
      if (page.numberMatched !== expected) throw new Error("Collection changed during pagination");
    }
    const next = page.links.find((link) => link.rel === "next")?.href ?? page.next;
    for (const feature of page.features) {
      if (feature.id !== undefined) {
        const id = String(feature.id);
        if (ids.has(id)) throw new Error("Duplicate collection feature");
        ids.add(id);
      } else if (next || visited.size > 1) {
        const key = anonymousKey(feature);
        const previous = anonymousPages.get(key);
        if (previous !== undefined && previous !== visited.size) throw new Error("Duplicate collection feature");
        anonymousPages.set(key, visited.size);
      }
      features.push(feature);
    }
    url = next ? new URL(next, url) : undefined;
  }
  if (!firstPage) throw new Error("Collection returned no page");
  if (typeof expected === "number" && expected !== features.length) throw new Error("Incomplete collection");
  return {
    ...firstPage,
    features,
    numberMatched: expected ?? firstPage.numberMatched,
    numberReturned: features.length,
    links: firstPage.links.filter((link) => link.rel !== "next"),
    next: null,
  };
}
