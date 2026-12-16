import { z } from "zod";
import { CatalogSchema, type Catalog } from "~/shared/contracts/search";

const catalogs = z.array(CatalogSchema);

export async function getAllCatalogVersions() {
  // Reuse the server's checked list during hydration only. Later navigations
  // must still observe newly published catalogues and changes of default.
  const snapshot =
    import.meta.server || tryUseNuxtApp()?.isHydrating ? useState<Catalog[] | undefined>("public-catalogs") : undefined;
  if (snapshot?.value) return snapshot.value;
  const versions = catalogs.parse(await $fetch("/api/public/catalogs"));
  if (snapshot) snapshot.value = versions;
  return versions;
}
