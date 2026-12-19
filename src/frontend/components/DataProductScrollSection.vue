<template>
  <section
    :id="collection.id"
    ref="sectionRef"
    :data-collection-id="collection.id"
    :data-sector-key="sectorKeyValue"
    class="overflow-visible border-t border-gray-100 pt-10 pb-6"
    :style="`scroll-margin-top: ${scrollMarginTop}px`"
  >
    <DataProductUnavailable
      v-if="hasNoProductData(collection.id, collectionSummary)"
      :collection="effectiveCollection"
      :collection-id="collection.id"
      :ars="ars"
      :area-name="areaName"
      section
    />
    <div v-else class="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xs">
      <div class="grid overflow-hidden xl:grid-cols-12 xl:items-stretch">
        <div class="flex min-h-0 flex-col overflow-hidden border-gray-200 xl:col-span-5 xl:border-r">
          <div
            class="group/cover relative flex min-h-[240px] flex-1 flex-col justify-end overflow-hidden bg-white xl:min-h-0"
          >
            <img
              v-if="coverImageUrl"
              :src="coverImageUrl"
              :alt="title"
              class="absolute inset-0 h-full w-full object-cover"
              loading="lazy"
            />
            <span
              v-if="coverImageUrl && coverImageAttribution"
              class="pointer-events-none absolute top-2 right-2 z-1 max-w-[calc(100%-1rem)] truncate rounded-sm bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white/90 opacity-0 transition-opacity group-hover/cover:opacity-100 focus-within:opacity-100"
              :title="coverImageAttribution"
            >
              {{ coverImageAttribution }}
            </span>
            <div
              v-if="!coverImageUrl"
              class="absolute inset-0 flex items-center justify-center"
              :style="fallbackBackground"
            >
              <Icon
                :icon="iconifyStr ? String(iconifyStr) : 'mdi:chart-areaspline'"
                class="h-20 w-20 opacity-35"
                :style="{ color }"
              />
            </div>
            <div class="absolute inset-0 bg-linear-to-t from-black/75 via-black/20 to-transparent" />
            <div class="relative p-5 lg:p-6">
              <span
                class="mb-3 inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide text-white uppercase shadow-xs"
                :style="{ backgroundColor: color }"
              >
                {{ sector }}
              </span>
              <h2 class="text-3xl leading-none font-black text-white sm:text-4xl lg:text-5xl">
                {{ title }}
              </h2>
            </div>
          </div>

          <div class="flex-none border-t border-gray-200">
            <KPICard
              v-if="kpi"
              :element="kpi"
              :collection-slug="collection.id"
              :ars="ars"
              :base-url="baseUrl"
              :summary="collectionSummary"
              :population="population"
              flush
            />
            <p v-else-if="description" class="text-sm leading-relaxed text-gray-600">
              {{ description }}
            </p>
          </div>
        </div>

        <div class="h-[380px] sm:h-[440px] xl:col-span-7">
          <div class="flex h-full flex-col overflow-hidden bg-white">
            <div v-if="primaryVisual" class="flex-none border-b border-gray-100 px-4 py-2.5">
              <p class="text-sm leading-snug font-bold text-gray-900">{{ primaryVisualTitle }}</p>
              <p v-if="primaryVisualSubtitle" class="mt-1 line-clamp-2 text-xs leading-relaxed text-gray-500">
                {{ primaryVisualSubtitle }}
              </p>
            </div>
            <div
              v-if="renderLoading && !hasLoaded"
              class="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-gray-500"
            >
              <SlkFlowerSpinner :size="24" />
              Datenprodukt wird geladen…
            </div>
            <div v-else-if="primaryMapLibreSpec && primaryVisual" class="min-h-0 flex-1">
              <ClientOnly>
                <MapLibreRenderElement
                  :element="primaryVisual"
                  :ars="ars"
                  :export-area-name="areaName"
                  :export-ars="ars"
                  :export-title="primaryVisualTitle"
                  :export-subtitle="primaryVisualSubtitle"
                  :export-collection-name="title"
                  :export-updated-at="exportUpdatedAt"
                  :export-attribution="exportAttribution"
                />
              </ClientOnly>
            </div>
            <div v-else-if="primaryVisualSpec" class="min-h-0 flex-1">
              <CollectionVegaChart
                :ars="ars"
                :element="primaryVisual"
                :collection-id="effectiveCollection.id"
                :spec="primaryVisualSpec"
                :export-area-name="areaName"
                :export-ars="ars"
                :export-title="primaryVisualTitle"
                :export-subtitle="primaryVisualSubtitle"
                :export-collection-name="title"
                :export-updated-at="exportUpdatedAt"
                :export-attribution="exportAttribution"
              />
            </div>
            <DataImage
              v-else-if="primaryVisual?.type === 'image'"
              class="min-h-0 flex-1"
              :element="primaryVisual"
              :collection-slug="collection.id"
              :base-url="baseUrl"
            />
            <div v-else class="flex min-h-0 flex-1 items-center justify-center bg-gray-50 text-sm text-gray-400">
              Keine Kartenvisualisierung verfügbar.
            </div>
          </div>
        </div>
      </div>

      <div v-if="!hasLoaded || journeySteps.length || renderError" class="border-t border-gray-200 p-4">
        <DataProductJourneyCarousel
          v-if="hasLoaded && journeySteps.length"
          :steps="journeySteps"
          :collection="collection"
          :summary="collectionSummary"
          :ars="ars"
          :base-url="baseUrl"
          :population="population"
          :area-name="areaName"
          :export-updated-at="exportUpdatedAt"
          :export-attribution="exportAttribution"
        />

        <div v-else-if="renderError" class="text-sm text-gray-400">
          Weitere Visualisierungen konnten nicht geladen werden.
        </div>

        <div v-else>
          <div class="mb-3 flex items-center justify-between gap-3">
            <div class="h-4 w-24 animate-pulse rounded-sm bg-gray-100" />
            <div class="flex items-center gap-2">
              <div class="h-6 w-20 animate-pulse rounded-sm bg-gray-100" />
              <div class="h-6 w-6 animate-pulse rounded-sm bg-gray-100" />
              <div class="h-6 w-6 animate-pulse rounded-sm bg-gray-100" />
            </div>
          </div>
          <div class="grid gap-4 lg:grid-cols-2">
            <div class="overflow-hidden rounded-lg border border-gray-100 bg-white">
              <div class="border-b border-gray-100 p-4">
                <div class="h-4 w-2/3 animate-pulse rounded-sm bg-gray-100" />
                <div class="mt-2 h-3 w-4/5 animate-pulse rounded-sm bg-gray-100" />
              </div>
              <div class="m-3 h-[220px] animate-pulse rounded-sm bg-gray-50" />
            </div>
            <div class="hidden overflow-hidden rounded-lg border border-gray-100 bg-white lg:block">
              <div class="border-b border-gray-100 p-4">
                <div class="h-4 w-1/2 animate-pulse rounded-sm bg-gray-100" />
                <div class="mt-2 h-3 w-3/4 animate-pulse rounded-sm bg-gray-100" />
              </div>
              <div class="m-3 h-[220px] animate-pulse rounded-sm bg-gray-50" />
            </div>
          </div>
        </div>
      </div>

      <div class="border-t border-gray-200 p-4">
        <AttributionBlock :summary="collectionSummary" :collection="effectiveCollection" embedded />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Icon } from "@iconify/vue";
import { formatDataAttribution, resolveDataAttribution } from "~/utils/dataAttribution";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useCollectionRender } from "~/composables/useCollectionRender";
import type { Collection, CollectionSummary, RenderElement } from "~/types/slz-api";
import {
  bestVisualElement,
  collectionCoverImage,
  collectionIconifyStr,
  firstKpiElement,
  hasNoProductData,
  injectAreaIntoSpec,
  localizedText,
  mapLibreSpec,
  normalizeCollection,
  sectorColor,
  sectorKey,
  sectorLabel,
} from "~/utils/dataProducts";

const props = defineProps<{
  collection: Collection;
  ars: string;
  baseUrl: string;
  population?: number | null | undefined;
  scrollMarginTop: number;
  areaName?: string | undefined;
  eager?: boolean | undefined;
  targeted?: boolean | undefined;
}>();

const sectionRef = ref<HTMLElement | null>(null);
const hasLoaded = ref(false);
const collectionDetails = ref<Collection | null>(null);
const collectionSummary = ref<CollectionSummary | null>(null);
const runtimeConfig = useRuntimeConfig();
const { t } = useSlzLocale();
let observer: IntersectionObserver | null = null;

const {
  steps: renderSteps,
  loading: renderLoading,
  error: renderError,
  load,
  seedRender,
} = useCollectionRender(props.baseUrl);

const effectiveCollection = computed(() => collectionDetails.value ?? normalizeCollection(props.collection));
const title = computed(() => localizedText(effectiveCollection.value.title) || effectiveCollection.value.id);
const coverImage = computed(() =>
  collectionCoverImage(effectiveCollection.value, runtimeConfig.public.clientDirectusUrl),
);
const coverImageUrl = computed(() => coverImage.value.url);
const coverImageAttribution = computed(() => coverImage.value.attribution);
const iconifyStr = computed(() => collectionIconifyStr(effectiveCollection.value));
const description = computed(() => {
  const firstStepDescription = localizedText(effectiveCollection.value.narrative_steps?.[0]?.description);
  return firstStepDescription || localizedText(effectiveCollection.value.description);
});
const sector = computed(() => sectorLabel(effectiveCollection.value));
const sectorKeyValue = computed(() => sectorKey(effectiveCollection.value));
const color = computed(() => sectorColor(effectiveCollection.value));
const kpi = computed(() => firstKpiElement(effectiveCollection.value));
const summaryMetadata = computed(() => collectionSummary.value?.aggregate?.metadata ?? null);
const exportUpdatedAt = computed(() => summaryMetadata.value?.effective_date ?? "");
const exportAttribution = computed(() =>
  formatDataAttribution(
    resolveDataAttribution({ summary: collectionSummary.value, collection: effectiveCollection.value }, t),
  ),
);

const loadedElements = computed(() => renderSteps.value.flatMap((step) => step.elements));

const primaryVisual = computed<RenderElement | null>(
  () => bestVisualElement(loadedElements.value) ?? bestVisualElement(effectiveCollection.value.render_elements ?? []),
);

const primaryVisualSpec = computed(() =>
  !primaryMapLibreSpec.value && primaryVisual.value?.vegalite_spec
    ? injectAreaIntoSpec(primaryVisual.value.vegalite_spec as object, props.ars)
    : null,
);
const primaryMapLibreSpec = computed(() => mapLibreSpec(primaryVisual.value));
const primaryVisualTitle = computed(() => localizedText(primaryVisual.value?.title) || title.value);
const primaryVisualSubtitle = computed(() => localizedText(primaryVisual.value?.description) || description.value);

const primaryVisualPlotId = computed(() => primaryVisual.value?.plot_id ?? null);
const primaryKpiPlotId = computed(() => kpi.value?.plot_id ?? null);

const journeySteps = computed(() => {
  const heroPlotIds = new Set([primaryVisualPlotId.value, primaryKpiPlotId.value].filter(Boolean));
  if (!heroPlotIds.size) return renderSteps.value;

  return renderSteps.value
    .map((step) => ({
      ...step,
      elements: step.elements.filter((element) => !heroPlotIds.has(element.plot_id)),
    }))
    .filter((step) => step.elements.length > 0);
});

const fallbackBackground = computed(() => `background: linear-gradient(135deg, ${color.value}18, ${color.value}36);`);

const productData = await useCollectionPageData(
  () => props.collection.id,
  () => props.ars,
  !!props.eager,
);
watch(
  productData.data,
  (data) => {
    if (!data || data.collectionId !== props.collection.id || data.ars !== props.ars) return;
    collectionDetails.value = data.collection ? normalizeCollection(data.collection) : null;
    collectionSummary.value = data.summary;
    if (hasNoProductData(data.collectionId, data.summary)) {
      hasLoaded.value = true;
      return;
    }
    if (data.render) seedRender(data.render);
    else if (data.collection) void load(props.collection.id, data.collection);
    else renderError.value = true;
    hasLoaded.value = true;
  },
  { immediate: true },
);
async function loadSectionData() {
  if (hasLoaded.value || productData.status.value === "pending") return;
  await productData.refresh();
}
watch(
  () => props.targeted,
  (targeted) => {
    if (targeted && import.meta.client) void loadSectionData();
  },
);

onMounted(() => {
  if (props.targeted) void loadSectionData();
  if (!sectionRef.value || typeof IntersectionObserver === "undefined") {
    void loadSectionData();
    return;
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        void loadSectionData();
        observer?.disconnect();
        observer = null;
      }
    },
    { rootMargin: "760px 0px" },
  );
  observer.observe(sectionRef.value);
});

onBeforeUnmount(() => observer?.disconnect());
</script>
