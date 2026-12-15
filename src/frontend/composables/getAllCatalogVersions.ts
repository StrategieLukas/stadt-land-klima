import { tryUseNuxtApp } from "#app";
import { z } from "zod";
import { CatalogSchema, type Catalog } from "~/shared/contracts/search";

// The public catalogue is independent of route selection. Never share results across renders.
const catalogsByRender = new WeakMap<object, Promise<Catalog[]>>();

async function fetchCatalogs() {
  return z.array(CatalogSchema).parse(await $fetch("/api/public/catalogs", { retry: 0 }));
}

export async function getAllCatalogVersions() {
  const render = tryUseNuxtApp()?.ssrContext;
  if (!render) return fetchCatalogs();
  const pending = catalogsByRender.get(render) ?? fetchCatalogs();
  catalogsByRender.set(render, pending);
  try {
    return (await pending).map((catalog) => ({ ...catalog }));
  } catch (error) {
    if (catalogsByRender.get(render) === pending) catalogsByRender.delete(render);
    throw error;
  }
}
