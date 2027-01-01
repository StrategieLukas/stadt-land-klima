<script setup lang="ts">
import { ref } from "vue";
import { routeSlug } from "~/shared/routeValues";
import type { z } from "zod";
import type { MunicipalityPageSchema } from "~/shared/contracts/municipality";
const fetchContent = useContentFetch();

const route = useRoute();
const slug = routeSlug(route.params.slug);
if (!slug) throw createError({ statusCode: 404, statusMessage: "Municipality not found" });
const { $t, $locale } = useNuxtApp();
const catalogs = await getAllCatalogVersions();
const currentCatalogVersion = catalogs.find((catalog) => catalog.isCurrentFrontend);
if (!currentCatalogVersion) throw createError({ statusCode: 502, statusMessage: "Catalog unavailable" });
const currentId = currentCatalogVersion.id;
const usingFallbackCatalog = ref(false);
type PageData = z.output<typeof MunicipalityPageSchema>["directusData"];
const directusData = ref<
  | (PageData & {
      ratingsMeasures: NonNullable<PageData["ratingsBySector"]>[keyof NonNullable<PageData["ratingsBySector"]>];
    })
  | null
>(null);
// Keep only the selected public result in the payload. The browser does not
// need a second round of municipality lookups for every catalogue.
const { data: guide, error } = await useAsyncData(`election-guide:${slug}:${$locale}`, async () => {
  const results = await Promise.all(
    catalogs.map((catalog) =>
      fetchContent(`/api/public/municipalities/${encodeURIComponent(slug)}`, { query: { v: catalog.name } }),
    ),
  );
  const eligible = results.filter((result) => Number(result.directusData?.municipalityScore?.percentage_rated) > 80);
  const selected =
    eligible.find((result) => result.selectedCatalogVersion.id === currentId) ??
    eligible.sort(
      (a, b) =>
        new Date(b.selectedCatalogVersion.date_created ?? 0).getTime() -
        new Date(a.selectedCatalogVersion.date_created ?? 0).getTime(),
    )[0];
  return { missing: results.every((result) => !result.municipality), selected: selected ?? null };
});
if (error.value) throw error.value;
const municipalityMissing = guide.value?.missing;
const selected = guide.value?.selected;
if (selected?.directusData) {
  usingFallbackCatalog.value = selected.selectedCatalogVersion.id !== currentId;
  directusData.value = {
    ...selected.directusData,
    ratingsMeasures: Object.values(selected.directusData.ratingsBySector ?? {}).flat(),
  };
}

// Set title
const seoText = useSeoText();
const title = [seoText("seo.preview.guide"), directusData.value?.municipalityScore?.municipality?.name]
  .filter(Boolean)
  .join(" · ");
usePageSeo({
  title,
});
</script>

<template>
  <div v-if="directusData?.municipalityScore">
    <ElectionInfo
      :municipality-score="directusData.municipalityScore"
      :ratings-measures="directusData.ratingsMeasures ?? []"
      :using-fallback-catalog="usingFallbackCatalog"
      :current-catalog-version="currentCatalogVersion"
    />
  </div>
  <!-- Municipality completely missing -->
  <div v-else-if="municipalityMissing">
    <p>{{ $t("elections.guide.not_rated") }}</p>
  </div>
  <!-- Municipality exists, but not sufficiently rated to generate questions -->
  <div v-else>
    <p>{{ $t("elections.guide.not_fully_rated") }}</p>
  </div>
</template>
