<template>
  <div>
    <!-- ── Sticky breadcrumb nav ──────────────────────────────────────────── -->
    <nav ref="breadcrumbBar" class="sticky z-30" :style="`top: ${pillTop}px`">
      <!-- Full-viewport background: bleeds past the max-w container via negative offsets.
           No z-index needed — DOM order ensures content div (below) paints on top. -->
      <div
        class="absolute border-b border-gray-100 bg-white/90 backdrop-blur-xs"
        style="top: 0; bottom: 0; left: calc((100% - 100vw) / 2); right: calc((100% - 100vw) / 2)"
      />
      <div class="relative flex min-w-0 items-center gap-1 py-2 sm:gap-3">
        <div class="hidden flex-none xs:block">
          <GermanyMapIndicator
            v-if="displayLat !== null && displayLon !== null"
            :lat="displayLat"
            :lon="displayLon"
            :size="30"
          />
          <div v-else class="h-[30px] w-[30px] skeleton rounded-md" />
        </div>
        <ol class="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 text-xs sm:gap-1">
          <template v-if="!hasDisplayArea">
            <li class="h-3 w-20 skeleton" />
            <li class="text-gray-300 select-none">›</li>
            <li class="h-3 w-28 skeleton" />
          </template>
          <template v-else-if="!areaReady">
            <li>
              <BreadcrumbItem
                :label="$t('data.dashboard.germany')"
                :compact-label="countryCode"
                href="/data"
                :sibling-level="null"
              />
            </li>
            <li class="text-gray-300 select-none">›</li>
            <li class="h-3 w-32 skeleton" />
            <li class="text-gray-300 select-none">›</li>
            <li class="min-w-0 font-semibold text-gray-800">
              <span class="sm:hidden">{{ displayArea?.name }}</span>
              <span class="hidden sm:inline">{{ exportAreaName }}</span>
            </li>
          </template>
          <template v-else>
            <template v-if="(displayArea?.level ?? 0) > 1">
              <li>
                <BreadcrumbItem
                  :label="$t('data.dashboard.germany')"
                  :compact-label="countryCode"
                  href="/data"
                  :sibling-level="null"
                />
              </li>
              <li class="text-gray-300 select-none">›</li>
            </template>
            <template v-for="crumb in containedBy" :key="crumb.ars || crumb.name">
              <li>
                <BreadcrumbItem
                  :label="`${crumb.prefix} ${crumb.name}`.trim()"
                  :compact-label="compactLabel(crumb)"
                  :href="dataAreaHref(crumb)"
                  :sibling-level="crumb.level"
                  :ars-prefix="crumb.level === 4 ? crumb.ars.slice(0, 2) : ''"
                  :current-ars="crumb.ars"
                />
              </li>
              <li class="text-gray-300 select-none">›</li>
            </template>
            <li>
              <BreadcrumbItem
                :label="exportAreaName"
                :compact-label="displayArea ? compactLabel(displayArea) : exportAreaName"
                is-current
                :sibling-level="displayArea?.level === 1 ? null : displayArea?.level"
                :ars-prefix="displayArea?.level === 4 ? displayArea?.ars?.slice(0, 2) : ''"
                :current-ars="displayArea?.ars"
              />
            </li>
          </template>
        </ol>
        <a
          v-if="areaReady && collections.length"
          href="#alle-datenprodukte"
          class="inline-flex flex-none items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-1 py-0.5 text-xs font-semibold text-gray-700 shadow-xs transition-colors hover:border-[#006e94]/30 hover:text-[#006e94] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--slk-text-strong) motion-reduce:transition-none min-[22.5rem]:px-2 sm:px-3 sm:py-1.5"
          @click.prevent="scrollToAllProducts"
        >
          <Icon icon="mdi:view-grid-outline" class="hidden h-4 w-4 min-[22.5rem]:block" />
          <span class="text-center leading-tight whitespace-pre-line sm:leading-4 sm:whitespace-normal">{{
            $t("data.breadcrumb.products")
          }}</span>
        </a>
      </div>
    </nav>

    <!-- ── Route-level loading: avoid rendering stale area content during reused-page navigation. ── -->
    <section v-if="!hasDisplayArea" class="py-6">
      <div class="mb-4 flex items-center justify-center gap-3 text-sm text-gray-500">
        <SlkFlowerSpinner :size="28" />
        <span>{{ dataRouteLabel }}</span>
      </div>
      <div class="grid gap-5 xl:grid-cols-12 xl:items-center">
        <div class="rounded-lg border border-gray-200 p-5 xl:col-span-5">
          <div class="mb-4 h-3 w-24 skeleton" />
          <div class="mb-6 h-14 w-3/4 skeleton" />
          <div class="grid grid-cols-2 gap-4">
            <div class="h-14 skeleton" />
            <div class="h-14 skeleton" />
            <div class="h-14 skeleton" />
          </div>
        </div>
        <div class="h-[240px] skeleton rounded-lg sm:h-[280px] xl:col-span-7 xl:h-[320px]" />
      </div>
    </section>

    <!-- ── Overview layout (Germany / non-rateable Bundesland) ───────────── -->
    <template v-else-if="areaReady && usesOverviewLayout">
      <AreaOverview :area="area!" :contained-by="containedBy" />
    </template>

    <!-- ── Scrollytelling layout (Kreis / Gemeinde) ───────────────────────── -->
    <template v-else>
      <!-- ── Hero (Übersicht) ─────────────────────────────────────────────── -->
      <section
        id="uebersicht"
        class="grid gap-5 py-4 xl:grid-cols-12 xl:items-center"
        :style="`scroll-margin-top: ${headerHeight + 16}px`"
      >
        <div
          class="group/hero relative h-full overflow-hidden rounded-lg border border-gray-200 p-5 shadow-xs xl:col-span-5"
          :class="areaReady && heroBackgroundImage ? 'bg-gray-900' : 'bg-white'"
          :style="areaReady ? heroBackgroundStyle : undefined"
        >
          <div v-if="!areaReady" class="absolute inset-0 skeleton rounded-none" />
          <div v-else-if="heroBackgroundImage" class="absolute inset-0 h-full bg-black/45 backdrop-blur-[1px]" />
          <span
            v-if="areaReady && heroBackgroundImage && heroBackgroundAttribution"
            class="pointer-events-none absolute top-2 right-2 z-1 max-w-[calc(100%-1rem)] truncate rounded-sm bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white/90 opacity-0 transition-opacity group-hover/hero:opacity-100 focus-within:opacity-100"
            :title="heroBackgroundAttribution"
          >
            {{ heroBackgroundAttribution }}
          </span>
          <div class="relative">
            <p
              class="mb-2 text-xs font-bold tracking-widest uppercase"
              :class="areaReady && heroBackgroundImage ? 'text-white/80' : 'text-[#006e94]'"
            >
              {{ displayArea?.prefix }}
            </p>
            <h1
              class="mb-4 text-4xl leading-tight font-black wrap-anywhere sm:text-5xl xl:text-6xl"
              :class="areaReady && heroBackgroundImage ? 'text-white' : 'text-gray-900'"
            >
              {{ displayArea?.name }}
            </h1>

            <dl class="grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2 [&_dd]:wrap-anywhere [&>div]:min-w-0">
              <div v-if="displayArea?.population">
                <dt
                  class="mb-0.5 text-xs"
                  :class="areaReady && heroBackgroundImage ? 'text-white/70' : 'text-gray-500'"
                >
                  Einwohner
                </dt>
                <dd
                  class="text-2xl font-black tabular-nums"
                  :class="areaReady && heroBackgroundImage ? 'text-white' : 'text-gray-900'"
                >
                  {{ displayArea.population?.toLocaleString("de-DE") }}
                </dd>
              </div>
              <div v-if="displayArea?.level">
                <dt
                  class="mb-0.5 text-xs"
                  :class="areaReady && heroBackgroundImage ? 'text-white/70' : 'text-gray-500'"
                >
                  Verwaltungsebene
                </dt>
                <dd
                  class="text-2xl font-black"
                  :class="areaReady && heroBackgroundImage ? 'text-white' : 'text-gray-900'"
                >
                  {{ levelLabel(displayArea.level) }}
                </dd>
              </div>
              <div v-if="displayArea?.ars">
                <dt
                  class="mb-0.5 text-xs"
                  :class="areaReady && heroBackgroundImage ? 'text-white/70' : 'text-gray-500'"
                >
                  ARS
                </dt>
                <dd
                  class="text-2xl font-black tabular-nums"
                  :class="areaReady && heroBackgroundImage ? 'text-white' : 'text-gray-900'"
                >
                  {{ resolvedArea?.municipalityArs ?? displayArea.ars }}
                </dd>
              </div>
            </dl>
            <p
              v-if="resolvedArea?.municipalityArs && resolvedArea.municipalityArs !== resolvedArea.ars"
              class="mt-2 text-xs"
            >
              {{ $t("data.ars_source") }}
              © <a href="https://www.bkg.bund.de" class="underline">BKG</a> (2026)
              <a href="https://www.govdata.de/dl-de/by-2-0" class="underline">dl-de/by-2-0</a>,
              <a
                href="https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_vg_nuts.pdf"
                class="underline"
                >{{ $t("data.ars_sources") }}</a
              >
            </p>
          </div>
        </div>

        <div class="xl:col-span-7">
          <DataAreaHeroMap
            v-if="areaReady"
            :area="area!"
            :nearby-areas="nearbyAreas"
            :nearby-areas-loading="nearbyAreasLoading"
          />
          <div v-else class="h-[240px] skeleton rounded-lg sm:h-[280px] xl:h-[320px]" />
        </div>
      </section>

      <!-- ── Data product overview + scroll sections ──────────────────────── -->
      <section
        id="klimadaten"
        ref="exploreSection"
        class="py-2"
        :style="`scroll-margin-top: ${productScrollMarginTop}px`"
      >
        <div v-if="showCollectionsSkeleton">
          <div class="border-t border-gray-100 py-4">
            <div class="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div class="mb-2 h-3 w-28 skeleton" />
                <div class="h-8 w-60 skeleton" />
              </div>
              <div class="h-3 w-20 skeleton" />
            </div>
            <div class="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-4">
              <div
                v-for="i in 10"
                :key="i"
                class="h-[250px] overflow-hidden rounded-lg border border-gray-200 bg-white xl:h-[260px]"
              >
                <div class="relative h-full skeleton rounded-none">
                  <div class="absolute top-3 left-3 h-5 w-20 rounded-full bg-white/35" />
                  <div class="absolute bottom-16 left-3 h-5 w-3/5 rounded-sm bg-white/35" />
                  <div class="absolute inset-x-0 bottom-0 h-14 bg-white/25" />
                </div>
              </div>
            </div>
          </div>

          <div class="sticky z-20 -mx-2 bg-white/90 px-2 py-3 backdrop-blur-xs" :style="`top: ${sectorBarTop}px`">
            <div class="relative flex gap-2 overflow-hidden">
              <div v-for="i in 5" :key="i" class="h-8 w-36 skeleton rounded-full" />
            </div>
          </div>

          <div class="py-8">
            <div class="mb-4 h-10 w-72 skeleton" />
            <div v-for="i in 2" :key="i" class="overflow-visible border-t border-gray-100 pt-10 pb-6">
              <div class="grid gap-5 xl:grid-cols-12">
                <div class="space-y-4 xl:col-span-5">
                  <div class="h-[280px] skeleton rounded-lg" />
                  <div class="h-28 skeleton rounded-lg" />
                  <div class="h-16 skeleton rounded-lg" />
                </div>
                <div class="h-[340px] skeleton rounded-lg sm:h-[430px] xl:col-span-7 xl:h-full" />
              </div>
              <div class="mt-6 h-[688px] skeleton rounded-lg lg:h-[368px]" />
              <div class="mt-4 h-[66px] skeleton rounded-lg" />
            </div>
          </div>
        </div>

        <template v-else-if="collections.length">
          <DataProductsOverviewGrid
            :collections="collections"
            :ars="productArs"
            :base-url="baseUrl"
            :population="displayArea?.population ?? null"
            :area-name="exportAreaName"
            :scroll-margin-top="productScrollMarginTop"
            @select="scrollToCollection"
          />

          <nav class="sticky z-20 -mx-2 bg-white/90 px-2 py-3 backdrop-blur-xs" :style="`top: ${sectorBarTop}px`">
            <div
              class="pointer-events-none absolute border-b border-gray-100 bg-white/90 backdrop-blur-xs"
              style="top: 0; bottom: 0; left: calc((100% - 100vw) / 2); right: calc((100% - 100vw) / 2)"
            />
            <div class="relative flex min-w-0 items-center gap-3">
              <div class="no-scrollbar flex items-center gap-2 overflow-x-auto">
                <button
                  v-for="sector in productSectors"
                  :key="sector.key"
                  type="button"
                  class="inline-flex flex-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition-colors"
                  :class="
                    sector.key === activeSectorKey
                      ? 'border-transparent text-white'
                      : 'border-gray-200 bg-white text-gray-500 hover:text-[#006e94]'
                  "
                  :style="sector.key === activeSectorKey ? { backgroundColor: sector.color } : undefined"
                  @click="scrollToSector(sector.key)"
                >
                  <!-- eslint-disable vue/no-v-html -- SVG is imported from checked-in assets. -->
                  <span
                    v-if="sectorIconSvg(sector.key)"
                    class="flex h-5 w-5 shrink-0 items-center justify-center text-current [&>svg]:h-full [&>svg]:w-full"
                    :class="sector.key === activeSectorKey ? 'opacity-100' : 'opacity-60'"
                    v-html="sectorIconSvg(sector.key)"
                  />
                  <!-- eslint-enable vue/no-v-html -->
                  {{ sector.label }}
                </button>
              </div>
            </div>
          </nav>

          <div>
            <template v-for="group in groupedCollections" :key="group.key">
              <div
                :id="`sector-${group.key}`"
                :data-sector-heading-key="group.key"
                class="flex items-center gap-2 border-t border-gray-100 pt-8 pb-2"
                :style="`scroll-margin-top: ${productScrollMarginTop}px`"
              >
                <!-- eslint-disable vue/no-v-html -- SVG is imported from checked-in assets. -->
                <span
                  v-if="sectorIconSvg(group.key)"
                  class="flex h-10 w-10 shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full"
                  :style="{ color: group.color }"
                  v-html="sectorIconSvg(group.key)"
                />
                <!-- eslint-enable vue/no-v-html -->
                <h2 class="text-4xl font-black text-gray-900">{{ group.label }}</h2>
                <span class="justify-self-end text-xs text-gray-400">{{ group.collections.length }} Datenprodukte</span>
              </div>
              <DataProductScrollSection
                v-for="col in group.collections"
                :key="col.id"
                :collection="col"
                :eager="col.id === groupedCollections[0]?.collections[0]?.id"
                :targeted="route.hash === `#${col.id}`"
                :ars="productArs"
                :base-url="baseUrl"
                :population="displayArea?.population ?? null"
                :scroll-margin-top="productScrollMarginTop"
                :area-name="exportAreaName"
              />
            </template>
          </div>
        </template>

        <div v-else-if="collectionsReady" class="py-10 text-center text-sm text-gray-400">
          Keine Klimadatensätze verfügbar.
        </div>
      </section> </template
    ><!-- end scrollytelling -->
  </div>
</template>

<script setup lang="ts">
import { cmsImageUrl } from "~/shared/webImage";
import { clientDiagnostic } from "~/shared/securityLog";

import { parseGeoCenter } from "~/shared/contracts/geometry";
import { asRecord } from "~/shared/visualization";
import { CollectionsResponseSchema } from "~/shared/contracts/slz";
import type { Collection } from "~/types/slz-api";
import { AreaSchema, type Area } from "~/shared/contracts/search";
import { Icon } from "@iconify/vue";
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from "vue";
import { useHeaderHeight } from "~/composables/useHeaderHeight";
import { useMobileHeaderHidden } from "~/composables/useMobileHeaderHidden";
import { dataAreaHref, fetchContainedBy, areaToSlug } from "~/composables/useAreaBySlug";
import { dataState, stateScope } from "~/utils/dataRegions";
import { normalizeCollection, sectorColor, sectorKey, sectorLabel } from "~/utils/dataProducts";
import { DEFAULT_DATA_PAGE_CONFIG, isCollectionVisible } from "~/utils/dataPageVisibility";

const sectorSvgFiles = import.meta.glob<string>("@/assets/icons/icon_category_*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});
const sectorIconNames: Record<string, string> = {
  energy: "icon_category_energy",
  buildings: "icon_category_buildings",
  industry: "icon_category_industry",
  management: "icon_category_management",
  agriculture: "icon_category_agriculture",
  transport: "icon_category_transport",
};
const sectorIconSvgs = Object.fromEntries(
  Object.entries(sectorSvgFiles).map(([path, svg]) => {
    const name = path.split("/").pop()?.replace(".svg", "") || "";
    return [name, prepareIconSvg(svg)];
  }),
);

definePageMeta({
  key: (route) => route.path,
  middleware: [
    "data-availability",
    (to) => {
      const requestedSlug = String(to.params.slug ?? "");
      if (requestedSlug === "bundesrepublik-deutschland") {
        return navigateTo("/data", { redirectCode: 301 });
      }
      const state = dataState(requestedSlug);
      if (state && !["02", "11"].includes(state.ars)) {
        return navigateTo(
          { path: "/data", query: { scope: stateScope(state.ars) } },
          { redirectCode: 301, replace: true },
        );
      }
    },
  ],
});

// ── Route + config ───────────────────────────────────────────────────────────

const { $translateDynamic } = useNuxtApp();
const route = useRoute();
const router = useRouter();
const slug = computed(() => String(route.params.slug ?? ""));

const runtimeConfig = useRuntimeConfig();
const baseUrl = runtimeConfig.public.stadtlandzahlBaseUrl;
provideCollectionResources(baseUrl);
const { data: dataPageConfig } = await useDataPageConfig();
const { label: dataRouteLabel, seedArea, stop: stopDataRouteFeedback, clearSeedArea } = useDataRouteFeedback();

// ── Layout helpers ───────────────────────────────────────────────────────────

const countryCode = "DE";
function compactLabel(area: Pick<Area, "level" | "ars" | "name">) {
  if (area.level === 1) return countryCode;
  return area.level === 2 ? (dataState(area.ars)?.code ?? area.name) : area.name;
}

const breadcrumbBar = ref<HTMLElement | null>(null);
const breadcrumbHeight = ref(52);
let breadcrumbObserver: ResizeObserver | undefined;
onMounted(() => {
  if (!breadcrumbBar.value) return;
  breadcrumbObserver = new ResizeObserver(([entry]) => {
    if (entry) breadcrumbHeight.value = entry.target.getBoundingClientRect().height;
  });
  breadcrumbObserver.observe(breadcrumbBar.value);
});

const headerHeight = useHeaderHeight();
const mobileHeaderHidden = useMobileHeaderHidden();
const isDesktop = useState("layout-isDesktop");

const pillTop = computed(() => (isDesktop.value ? headerHeight.value : mobileHeaderHidden.value ? 0 : 64));

onUnmounted(() => {
  breadcrumbObserver?.disconnect();
  removeProductSectionListeners?.();
});

// ── Main data (SSR) ──────────────────────────────────────────────────────────

const pageDataKey = computed(() => `data-area-page-${slug.value}`);

const { data: pageData, pending: areaPending } = await useAsyncData(
  pageDataKey,
  async () => {
    const resolvedArea = await $fetch("/api/area-by-slug", {
      params: { slug: slug.value, includeGeo: true, geometryOnly: true, municipalityArs: true },
    });
    if (!resolvedArea)
      return {
        requestedSlug: slug.value,
        notFound: true,
        area: null,
        containedBy: [],
        municipalityImageId: null,
        municipalityImageCredits: null,
      };
    const ars = resolvedArea.ars;
    const [containedByChain, muniResult] = await Promise.all([
      fetchContainedBy(ars, resolvedArea.level ?? 6).catch(() => []),
      $fetch("/api/public/area-municipalities", { query: { ars } })
        .then((result) => result.municipalities)
        .catch(() => []),
    ]);

    return {
      requestedSlug: slug.value,
      notFound: false,
      area: resolvedArea,
      containedBy: containedByChain ?? [],
      municipalityImageId: muniResult?.[0]?.image ?? null,
      municipalityImageCredits: muniResult?.[0]?.image_credits ?? null,
    };
  },
  { watch: [slug], lazy: import.meta.client },
);

if (import.meta.server && pageData.value?.notFound) {
  throw createError({ statusCode: 404, statusMessage: "Gebiet nicht gefunden" });
}

if (import.meta.server && pageData.value?.area && /^\d+$/.test(slug.value)) {
  const resolved = pageData.value.area;
  await navigateTo(`/data/${areaToSlug(resolved.prefix ?? "", resolved.name)}`, { redirectCode: 301, replace: true });
}

watch(pageData, (value) => {
  if (value?.requestedSlug === slug.value && value?.notFound) {
    throw createError({ statusCode: 404, statusMessage: "Gebiet nicht gefunden" });
  }
  if (value?.requestedSlug === slug.value && value?.area && /^\d+$/.test(slug.value)) {
    void navigateTo(`/data/${areaToSlug(value.area.prefix ?? "", value.area.name)}`, { replace: true });
  }
});

const matchingSeedArea = computed(() => (seedArea.value?.slug === slug.value ? seedArea.value : null));
const resolvedArea = computed(() => {
  if (pageData.value?.requestedSlug !== slug.value) return null;
  const areaValue = pageData.value?.area;
  if (!areaValue?.name) return null;
  const pageSlug = areaToSlug(areaValue?.prefix ?? "", areaValue.name);
  return pageSlug === slug.value ||
    `${pageSlug}--${areaValue.ars}` === slug.value ||
    (areaValue.municipalityArs && `${pageSlug}--${areaValue.municipalityArs}` === slug.value)
    ? areaValue
    : null;
});
const area = computed(() => {
  const value = resolvedArea.value ?? matchingSeedArea.value;
  if (!value) return null;
  const parsed = AreaSchema.safeParse({
    ...value,
    population: value.population == null ? null : Number(value.population),
  });
  return parsed.success ? parsed.data : null;
});
const displayArea = computed(() => area.value);
const productArs = computed(() => displayArea.value?.ars ?? "");
const hasDisplayArea = computed(() => !!displayArea.value?.name);
const exportAreaName = computed(
  () => [displayArea.value?.prefix, displayArea.value?.name].filter(Boolean).join(" ") || String(slug.value),
);
const areaReady = computed(() => !!resolvedArea.value && !areaPending.value);
const containedBy = computed(() => (areaReady.value ? (pageData.value?.containedBy ?? []) : []));
const municipalityImageId = computed(() => (areaReady.value ? (pageData.value?.municipalityImageId ?? null) : null));
const municipalityImageCredits = computed(() =>
  areaReady.value ? (pageData.value?.municipalityImageCredits ?? null) : null,
);
const displayGeoCenter = computed(() => parseGeoCenter(displayArea.value?.geo_center ?? displayArea.value?.geoCenter));
const displayLat = computed(() => displayGeoCenter.value?.lat ?? null);
const displayLon = computed(() => displayGeoCenter.value?.lon ?? null);
const isAreaLoading = computed(() => !areaReady.value);
const usesOverviewLayout = computed(
  () => areaReady.value && (area.value?.level ?? 99) <= 2 && !area.value?.is_reasonable_for_municipal_rating,
);

// ── Nearby/bordering areas (CSR, intentionally decoupled) ────────────────────

const nearbyAreas = ref<Area[]>([]);
const nearbyAreasLoading = ref(false);

async function loadNearbyAreasForCurrentArea(signal: AbortSignal) {
  const currentArea = resolvedArea.value;

  nearbyAreas.value = [];
  nearbyAreasLoading.value = false;

  if (!areaReady.value || !currentArea?.ars || (currentArea.level ?? 6) <= 2) {
    return;
  }

  nearbyAreasLoading.value = true;

  try {
    const nearbyResult = await $fetch("/api/area-nearby", {
      params: { ars: currentArea.ars, radius_km: 45, levels: "4,5,6", limit: 24 },
      signal,
      timeout: 8000,
    }).catch(() => ({ areas: [] }));

    if (signal.aborted) return;
    const enrichedNearbyAreas = await Promise.all(
      (nearbyResult?.areas ?? [])
        .filter(isReasonableArea)
        .slice(0, 24)
        .map(async (nearbyArea) => {
          if (nearbyArea.geo_area ?? nearbyArea.geoArea) return nearbyArea;
          try {
            const withGeo = await $fetch("/api/area-by-slug", {
              params: { slug: nearbyArea.ars, includeGeo: true, geometryOnly: true },
              signal,
              timeout: 8000,
            });
            return { ...nearbyArea, ...withGeo };
          } catch {
            if (!signal.aborted)
              clientDiagnostic("app.pages.data._slug_.index.loadNearbyAreasForCurrentArea.degraded", "warn");
            return null;
          }
        }),
    );

    if (signal.aborted) return;
    nearbyAreas.value = enrichedNearbyAreas.filter((area): area is NonNullable<typeof area> => area !== null);
  } catch {
    if (!signal.aborted) nearbyAreas.value = [];
  } finally {
    if (!signal.aborted) nearbyAreasLoading.value = false;
  }
}

// Do not introduce the client-only loading chip during SSR hydration.
onMounted(() => {
  watch(
    [areaReady, () => resolvedArea.value?.ars, slug],
    (_area, _previous, onCleanup) => {
      const controller = new AbortController();
      onCleanup(() => {
        controller.abort();
      });
      void loadNearbyAreasForCurrentArea(controller.signal);
    },
    { immediate: true },
  );
});

// ── Published collection catalogue (SSR + hydration payload) ────────────────
const catalogueKey = computed(() => `data-area-collections:${slug.value}`);
const { data: catalogue, status: catalogueStatus } = await useAsyncData(
  catalogueKey,
  async (_app, { signal }) => {
    const requestedSlug = slug.value;
    if (!areaReady.value || usesOverviewLayout.value) return { requestedSlug, collections: [] };
    let items: Collection[] = [];
    try {
      const manifest = CollectionsResponseSchema.parse(
        await $fetch(`${baseUrl}/api/manifests/collections-index`, { signal, timeout: 8000, retry: 0 }),
      );
      items = manifest.collections.map(normalizeCollection);
    } catch (failure) {
      if (signal.aborted) throw failure;
    }
    if (!items.length) {
      try {
        const response = CollectionsResponseSchema.parse(
          await $fetch(`${baseUrl}/api/collections/`, {
            query: { metadata_only: "true" },
            signal,
            timeout: 10000,
            retry: 0,
          }),
        );
        items = response.collections.map(normalizeCollection);
      } catch (failure) {
        if (signal.aborted) throw failure;
      }
    }
    return {
      requestedSlug,
      collections: items.filter((item) =>
        isCollectionVisible(item.id, dataPageConfig.value ?? DEFAULT_DATA_PAGE_CONFIG),
      ),
    };
  },
  { watch: [areaReady, usesOverviewLayout], dedupe: "cancel" },
);
const collections = computed(() => (catalogue.value?.requestedSlug === slug.value ? catalogue.value.collections : []));
const collectionsReady = computed(() => areaReady.value && catalogueStatus.value === "success");
const showCollectionsSkeleton = computed(() => !collectionsReady.value);

// ── Product scroll navigation ────────────────────────────────────────────────

const exploreSection = ref<HTMLElement | { $el: HTMLElement } | null>(null);
const activeSectorKey = ref("");
let productSectionScrollFrame: number | null = null;
let removeProductSectionListeners: (() => void) | null = null;

const sectorBarTop = computed(() => pillTop.value + breadcrumbHeight.value);
const productScrollMarginTop = computed(() => sectorBarTop.value + 58);

const groupedCollections = computed(() => {
  const groups: { key: string; label: string; color: string | undefined; collections: Collection[] }[] = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  for (const collection of collections.value) {
    const key = sectorKey(collection);
    if (!byKey.has(key)) {
      const translationKey = `measure_sectors.${key}.title`;
      const translated = $translateDynamic(translationKey);
      const group = {
        key,
        label: translated && translated !== translationKey ? translated : sectorLabel(collection),
        color: sectorColor(collection),
        collections: [] as Collection[],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    byKey.get(key)?.collections.push(collection);
  }
  return groups;
});

const productSectors = computed(() => groupedCollections.value.map(({ key, label, color }) => ({ key, label, color })));

function sectorIconSvg(key: string) {
  const iconName = sectorIconNames[key];
  return iconName ? (sectorIconSvgs[iconName] ?? "") : "";
}

function prepareIconSvg(raw: string) {
  return String(raw)
    .replace(/<\?xml[^?]*\?>/g, "")
    .replace(/(<svg[^>]*?)\s+width="[^"]*"/g, "$1")
    .replace(/(<svg[^>]*?)\s+height="[^"]*"/g, "$1")
    .replace(/<rect[^>]*class="cls-2"[^/>]*\/>/g, "")
    .replace(/<rect[^>]*class="cls-2"[^>]*>[^<]*<\/rect>/g, "")
    .replace(/<rect[^>]*class="cls-3"[^/>]*\/>/g, "")
    .replace(/<rect[^>]*class="cls-3"[^>]*>[^<]*<\/rect>/g, "")
    .replace(/fill:\s*#[0-9a-fA-F]{3,6}/g, "fill: currentColor")
    .replace(/stroke:\s*#[0-9a-fA-F]{3,6}/g, "stroke: currentColor")
    .replace(/fill="(?:#[0-9a-fA-F]{3,6}|black|white)"/g, 'fill="currentColor"')
    .replace(/stroke="(?:#[0-9a-fA-F]{3,6}|black|white)"/g, 'stroke="currentColor"');
}

const heroBackgroundImage = computed(() => {
  if (municipalityImageId.value) {
    return cmsImageUrl(runtimeConfig.public.clientDirectusUrl, municipalityImageId.value, 1200);
  }
  return findAreaImageUrl(area.value);
});
const heroBackgroundAttribution = computed(
  () => municipalityImageCredits.value || findAreaImageAttribution(area.value),
);
const heroBackgroundStyle = computed(() =>
  heroBackgroundImage.value
    ? {
        backgroundImage: `url("${heroBackgroundImage.value}")`,
        backgroundPosition: "center",
        backgroundSize: "cover",
      }
    : undefined,
);

watch(
  productSectors,
  (sectors) => {
    if (!activeSectorKey.value && sectors.length) activeSectorKey.value = sectors[0]!.key;
  },
  { immediate: true },
);

watch(isAreaLoading, (loading) => {
  if (!loading) {
    stopDataRouteFeedback();
    clearSeedArea();
  }
});

function normalizeAssetUrl(url: unknown) {
  if (!url || typeof url !== "string") return "";
  if (url.startsWith("http://web:8070")) return url.replace("http://web:8070", baseUrl);
  return url;
}

function findAreaImageUrl(areaValue: Partial<Area> | null) {
  const candidates = [
    areaValue?.teaser_image_url,
    areaValue?.teaserImageUrl,
    areaValue?.teaser_image,
    areaValue?.teaserImage,
    areaValue?.cover_image_url,
    areaValue?.coverImageUrl,
    areaValue?.image_url,
    areaValue?.imageUrl,
    areaValue?.thumbnail_url,
    areaValue?.thumbnailUrl,
    areaValue?.map_urls?.public_transport_data,
    areaValue?.map_urls?.cycleway_infrastructure_data,
    areaValue?.map_urls?.solar_power_data,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (typeof candidate === "string") return normalizeAssetUrl(candidate);
    if (typeof candidate === "object") {
      const image = asRecord(candidate) ?? {};
      const nested = image.url ?? image.src ?? image.href ?? image.id;
      if (typeof nested === "string") return normalizeAssetUrl(nested);
    }
  }
  return "";
}

function findAreaImageAttribution(areaValue: Partial<Area> | null) {
  const candidates = [
    areaValue?.teaser_image,
    areaValue?.teaserImage,
    areaValue?.cover_image,
    areaValue?.coverImage,
    areaValue?.image,
  ];

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const attribution =
      (asRecord(candidate) ?? {}).attribution_key ??
      (asRecord(candidate) ?? {}).attributionKey ??
      (asRecord(candidate) ?? {}).attribution ??
      (asRecord(candidate) ?? {}).credits;
    if (typeof attribution === "string" && attribution.trim()) return attribution.trim();
  }
  return "";
}

function scrollToAllProducts() {
  const el = document.getElementById("alle-datenprodukte");
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - productScrollMarginTop.value;
  window.history.pushState(null, "", "#alle-datenprodukte");
  window.scrollTo({
    top,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

function scrollToCollection(collectionId: string) {
  const el = document.getElementById(collectionId) ?? document.querySelector(`[data-collection-id="${collectionId}"]`);
  if (!el) return;
  const hash = `#${collectionId}`;
  if (route.hash !== hash) void router.push({ hash });
  else {
    alignedProductHash = "";
    void alignProductHash();
  }
}

function scrollToSector(key: string) {
  const el = document.getElementById(`sector-${key}`);
  if (!el) return;
  activeSectorKey.value = key;
  const top = el.getBoundingClientRect().top + window.scrollY - productScrollMarginTop.value;
  window.history.pushState(null, "", `#sector-${key}`);
  window.scrollTo({ top, behavior: "smooth" });
}

function initProductSectionObserver() {
  removeProductSectionListeners?.();
  removeProductSectionListeners = null;
  if (typeof window === "undefined") return;

  updateActiveSectorFromScroll();
  window.addEventListener("scroll", scheduleActiveSectorUpdate, { passive: true });
  window.addEventListener("resize", scheduleActiveSectorUpdate, { passive: true });
  removeProductSectionListeners = () => {
    window.removeEventListener("scroll", scheduleActiveSectorUpdate);
    window.removeEventListener("resize", scheduleActiveSectorUpdate);
    if (productSectionScrollFrame) window.cancelAnimationFrame(productSectionScrollFrame);
    productSectionScrollFrame = null;
  };
}

function scheduleActiveSectorUpdate() {
  if (productSectionScrollFrame) return;
  productSectionScrollFrame = window.requestAnimationFrame(() => {
    productSectionScrollFrame = null;
    updateActiveSectorFromScroll();
  });
}

function updateActiveSectorFromScroll() {
  const headings = Array.from(document.querySelectorAll("[data-sector-heading-key]"));
  if (!headings.length) return;

  const activationY = window.scrollY + productScrollMarginTop.value + 8;
  let active = headings[0]?.getAttribute("data-sector-heading-key") ?? "";

  for (const heading of headings) {
    const top = heading.getBoundingClientRect().top + window.scrollY;
    if (top <= activationY) {
      active = heading.getAttribute("data-sector-heading-key") ?? active;
    } else {
      break;
    }
  }

  if (active) activeSectorKey.value = active;
}

let alignedProductHash = "";
async function alignProductHash() {
  const hash = route.hash;
  if (!hash || alignedProductHash === hash || !collections.value.some((item) => `#${item.id}` === hash)) return;
  await nextTick();
  if (document.fonts) await document.fonts.ready;
  if (route.hash !== hash) return;
  const element = document.getElementById(hash.slice(1));
  if (!element) return;
  alignedProductHash = hash;
  const top = element.getBoundingClientRect().top + window.scrollY - productScrollMarginTop.value;
  window.scrollTo({ top, behavior: "instant" });
}
watch(
  () => route.hash,
  () => {
    alignedProductHash = "";
    if (import.meta.client) void alignProductHash();
  },
);

onMounted(() => {
  watch(
    collections,
    async () => {
      await nextTick();
      initProductSectionObserver();
      void alignProductHash();
    },
    { immediate: true },
  );
});

// ── Helpers ──────────────────────────────────────────────────────────────────

function levelLabel(level: number | null | undefined) {
  const map: Record<number, string> = {
    1: "Bundesrepublik",
    2: "Bundesland",
    3: "Regierungsbezirk",
    4: "Kreis / Kreisfreie Stadt",
    5: "Verbandsgemeinde",
    6: "Gemeinde",
  };
  return map[level ?? 0] ?? `Ebene ${level}`;
}

function isReasonableArea(areaValue: Area) {
  return (areaValue?.is_reasonable_for_municipal_rating ?? areaValue?.isReasonableForMunicipalRating ?? true) === true;
}

const seoText = useSeoText();

// ── SEO ──────────────────────────────────────────────────────────────────────

usePageSeo({
  title: () => seoText("seo.data.title", { ":name": area.value?.name ?? "" }),
  description: () =>
    area.value?.name
      ? seoText("seo.data.area_description", { ":name": area.value.name })
      : seoText("seo.data.description"),
});
</script>
