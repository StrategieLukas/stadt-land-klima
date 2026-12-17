import { tryUseNuxtApp } from "#app";
import { z } from "zod";
import { CatalogSchema, type Catalog } from "~/shared/contracts/search";

const catalogs = z.array(CatalogSchema);
// A render can need the catalogue from several components at once.
const catalogsByRender = new WeakMap<object, Promise<Catalog[]>>();

async function fetchCatalogs() {
  return catalogs.parse(await $fetch("/api/public/catalogs", { retry: 0 }));
}

export async function getAllCatalogVersions() {
  const app = tryUseNuxtApp();
  const render = app?.ssrContext;
  // Later navigations must see newly published catalogues and changes of default.
  if (!render && !app?.isHydrating) return fetchCatalogs();
  const snapshot = useState<Catalog[] | undefined>("public-catalogs");
  if (snapshot.value) return snapshot.value.map((catalog) => ({ ...catalog }));
  if (!render) return fetchCatalogs();

  const pending = catalogsByRender.get(render) ?? fetchCatalogs();
  catalogsByRender.set(render, pending);
  try {
    const versions = await pending;
    snapshot.value = versions;
    return versions.map((catalog) => ({ ...catalog }));
  } finally {
    if (catalogsByRender.get(render) === pending) catalogsByRender.delete(render);
  }
}
