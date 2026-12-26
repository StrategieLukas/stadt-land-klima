<template>
  <div>
    <!-- Loading -->
    <div v-if="loading" class="flex items-center justify-center gap-2 py-12">
      <SlkFlowerSpinner :size="28" />
      <span class="text-sm text-gray-500">{{ $t("generic.loading") }}</span>
    </div>

    <DataProductUnavailable
      v-else-if="hasNoProductData(collection.id, summary)"
      :collection="collection"
      :collection-id="collection.id"
      :ars="ars"
      :area-name="municipalityName"
    />

    <template v-else>
      <!-- Summary failure does not invalidate independent charts. -->
      <p v-if="error" role="status" class="px-4 py-8 text-center text-sm text-gray">
        {{ $t("generic.loading_error") }}
      </p>
      <!-- Row 1: KPI + Histogram -->
      <div v-if="(kpiElement && !error) || histogramElements.length" class="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <!-- KPI card -->
        <div v-if="kpiElement && !error" class="flex flex-col justify-center rounded-xl bg-gray-50 p-4">
          <div class="text-4xl leading-none font-black tabular-nums" :style="{ color: kpiColor }">
            {{ kpiDisplayValue }}
          </div>
          <div v-if="kpiUnit" class="mt-1 text-xs text-gray-500">
            {{ kpiUnit }}
            <template v-if="kpiElement.population_normalized"> / 1 000 Einw.</template>
          </div>
          <div v-if="kpiLabel" class="mt-1 text-xs leading-snug text-gray-400">
            {{ kpiLabel }}
          </div>
        </div>

        <!-- Histograms (all of them) -->
        <template v-if="histogramElements.length">
          <div v-for="hist in histogramElements" :key="hist.plot_id" class="min-h-[180px]">
            <h4 class="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">Verteilung (alle Kommunen)</h4>
            <CollectionVegaChart
              :ars="ars"
              :element="hist"
              :collection-id="collection.id"
              :spec="hist.vegalite_spec"
              :height="180"
              :export-area-name="municipalityName"
              :export-ars="ars"
              :export-title="localizedStr(hist.title) || 'Verteilung'"
              :export-subtitle="localizedStr(hist.description) || collectionDescription"
              :export-collection-name="collectionTitle"
              :export-updated-at="exportUpdatedAt"
              :export-attribution="exportAttribution"
            />
          </div>
        </template>
      </div>

      <!-- Row 2: Maps -->
      <div v-if="primaryMapLibreElement || combinedMapSpec" class="mb-6 w-full" style="height: 420px">
        <ClientOnly v-if="primaryMapLibreElement"
          ><MapLibreRenderElement
            :element="primaryMapLibreElement"
            :ars="ars"
            :export-area-name="municipalityName"
            :export-ars="ars"
            :export-title="localizedStr(primaryMapLibreElement.title) || collectionTitle"
            :export-subtitle="localizedStr(primaryMapLibreElement.description) || collectionDescription"
            :export-collection-name="collectionTitle"
            :export-updated-at="exportUpdatedAt"
            :export-attribution="exportAttribution"
        /></ClientOnly>
        <CollectionVegaChart
          v-else-if="combinedMapSpec"
          :ars="ars"
          :element="vegaMapElements[0]"
          :collection-id="collection.id"
          :spec="combinedMapSpec"
          :export-area-name="municipalityName"
          :export-ars="ars"
          :export-title="localizedStr(vegaMapElements[0]?.title) || collectionTitle"
          :export-subtitle="localizedStr(vegaMapElements[0]?.description) || collectionDescription"
          :export-collection-name="collectionTitle"
          :export-updated-at="exportUpdatedAt"
          :export-attribution="exportAttribution"
        />
      </div>

      <!-- Row 3: Time series -->
      <template v-if="timeSeriesElements.length">
        <div v-for="ts in timeSeriesElements" :key="ts.field" class="mb-4 w-full" style="height: 250px">
          <CollectionVegaChart
            :ars="ars"
            :element="ts"
            :collection-id="collection.id"
            :spec="ts.vegalite_spec"
            :export-area-name="municipalityName"
            :export-ars="ars"
            :export-title="localizedStr(ts.title) || collectionTitle"
            :export-subtitle="localizedStr(ts.description) || collectionDescription"
            :export-collection-name="collectionTitle"
            :export-updated-at="exportUpdatedAt"
            :export-attribution="exportAttribution"
          />
        </div>
      </template>

      <!-- Pipeline -->
      <div v-if="pipeline?.pipeline_steps?.length" class="mt-6">
        <details class="group rounded-sm border border-gray-200">
          <summary
            class="flex cursor-pointer items-center justify-between rounded-sm bg-gray-50 px-4 py-3 transition-colors select-none hover:bg-gray-100"
          >
            <span class="text-sm font-semibold text-gray-700">Datenpipeline</span>
            <svg
              class="h-4 w-4 text-gray-400 transition-transform group-open:rotate-180"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
            </svg>
          </summary>
          <div class="space-y-3 px-4 pt-2 pb-4">
            <div
              v-for="(step, idx) in pipeline.pipeline_steps"
              :key="typeof step.asset_key === 'string' ? step.asset_key : idx"
              class="flex items-start gap-3"
            >
              <div
                class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#006e94]/10 text-xs font-bold text-[#006e94]"
              >
                {{ idx + 1 }}
              </div>
              <div class="min-w-0">
                <p class="font-mono text-sm break-all text-gray-800">{{ step.asset_key }}</p>
                <p v-if="step.last_materialized" class="mt-0.5 text-xs text-gray-400">
                  Zuletzt aktualisiert: {{ formatDate(step.last_materialized) }}
                </p>
                <p v-if="step.description" class="mt-0.5 text-xs text-gray-500">
                  {{ step.description }}
                </p>
              </div>
            </div>
          </div>
        </details>
      </div>

      <!-- Description -->
      <div v-if="collectionDescription" class="mt-4 text-sm leading-relaxed text-gray-600">
        {{ collectionDescription }}
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { thresholdColor } from "~/shared/thresholds";
import type { z } from "zod";
import { SummarySchema, PipelineSchema } from "~/shared/contracts/slz";
import { cloneVisualization, asRecord } from "~/shared/visualization";
import type { PropType } from "vue";
import type { Collection, CollectionSummary } from "~/types/slz-api";
import type { GeoJsonObject } from "geojson";
import type { Area } from "~/shared/contracts/search";

import { ref, computed, onMounted, watch } from "vue";
import { hasMapVisual, hasNoProductData, mapLibreSpec } from "~/utils/dataProducts";

const props = defineProps({
  collection: {
    type: Object as PropType<Collection>,
    required: true,
  },
  ars: {
    type: String,
    required: true,
  },
  municipalityName: {
    type: String as PropType<string | undefined>,
    default: "",
  },
  baseUrl: {
    type: String,
    required: true,
  },
  population: {
    type: Number as PropType<number | null | undefined>,
    default: null,
  },
  exportUpdatedAt: {
    type: String as PropType<string | undefined>,
    default: "",
  },
  exportAttribution: {
    type: String as PropType<string | undefined>,
    default: "",
  },
  initialSummary: { type: Object as PropType<CollectionSummary | null | undefined>, default: undefined },
  // Legacy props kept for compatibility with existing call sites
  areaBoundary: { type: Object as PropType<GeoJsonObject | null | undefined>, default: null },
  nearbyAreas: { type: Array as PropType<Area[] | undefined>, default: () => [] },
  hideMap: { type: Boolean as PropType<boolean | undefined>, default: false },
});

// State
const loading = ref(false);
const error = ref(false);
const summary = ref<z.infer<typeof SummarySchema> | null>(null);
const pipeline = ref<z.infer<typeof PipelineSchema> | null>(null);

// Render element grouping
const renderElements = computed(() => props.collection?.render_elements ?? []);

const kpiElement = computed(() => renderElements.value.find((e) => e.type === "kpi") ?? null);

function localizedStr(obj: Record<string, string> | null | undefined) {
  if (!obj) return "";
  return obj["de-DE"] || "";
}

const kpiUnit = computed(() => localizedStr(kpiElement.value?.unit));
const kpiLabel = computed(() => localizedStr(kpiElement.value?.label));
const collectionTitle = computed(() => localizedStr(props.collection?.title) || props.collection?.id || "");
const collectionDescription = computed(() => localizedStr(props.collection?.description));

const histogramElements = computed(() => renderElements.value.filter((e) => e.type === "histogram" && e.vegalite_spec));

const mapElements = computed(() => renderElements.value.filter((e) => e.type === "map" && hasMapVisual(e)));
const primaryMapLibreElement = computed(() => mapElements.value.find((e) => mapLibreSpec(e)) ?? null);
const vegaMapElements = computed(() => mapElements.value.filter((e) => !mapLibreSpec(e) && e.vegalite_spec));

const timeSeriesElements = computed(() =>
  renderElements.value.filter((e) => e.type === "time_series" && e.vegalite_spec),
);

// Map spec composition
function injectAreaParam(url: string, ars: string) {
  try {
    const u = new URL(url);
    u.searchParams.set("area", ars);
    u.searchParams.set("limit", "2000");
    return u.toString();
  } catch {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}area=${encodeURIComponent(ars)}&limit=2000`;
  }
}

function cloneWithArea(spec: unknown, ars: string) {
  const s = cloneVisualization(spec);
  const data = asRecord(s.data);
  if (typeof data?.url === "string") data.url = injectAreaParam(data.url, ars);
  return s;
}

const combinedMapSpec = computed(() => {
  const els = vegaMapElements.value;
  if (!els.length || !props.ars) return null;

  // Suppress maps that would show a single uniform-color municipality boundary.
  // This happens when the collection aggregates to one value per area (e.g. transit
  // score, debt). The summary's aggregate.count field tells us how many items exist
  // for this area; ≤ 1 means the feature IS the boundary itself — not useful as a map.
  const aggCount = summary.value?.aggregate?.count ?? null;
  if (aggCount !== null && aggCount <= 1) return null;

  if (els.length === 1) {
    return cloneWithArea(els[0]!.vegalite_spec, props.ars);
  }

  const layers = els.map((el) => {
    const s = cloneWithArea(el.vegalite_spec, props.ars);
    return {
      data: s.data,
      mark: s.mark,
      ...(s.transform ? { transform: s.transform } : {}),
      ...(s.encoding ? { encoding: s.encoding } : {}),
    };
  });

  const base = cloneVisualization(els[0]!.vegalite_spec);
  return {
    $schema: base.$schema ?? "https://vega.github.io/schema/vega-lite/v5.json",
    width: "container",
    height: "container",
    projection: base.projection ?? { type: "mercator" },
    layer: layers,
  };
});

// KPI
const kpiRawValue = computed(() => {
  if (!kpiElement.value || !summary.value?.aggregate) return null;
  const field = kpiElement.value.field;
  const agg = summary.value.aggregate;
  return field && typeof agg[field] === "number" ? agg[field] : null;
});

const kpiValue = computed(() => {
  const raw = kpiRawValue.value;
  if (raw === null) return null;
  if (kpiElement.value?.population_normalized && props.population) {
    return (raw / props.population) * 1000;
  }
  return raw;
});

const kpiDisplayValue = computed(() => {
  const v = kpiValue.value;
  if (v === null || v === undefined) return "\u2014";
  if (kpiElement.value?.is_percentage) {
    const t = kpiElement.value.thresholds ?? {};
    const vals = Object.values(t).filter((x) => typeof x === "number" && x > 0);
    const isRatioScale = vals.length > 0 && Math.max(...vals) <= 1;
    const pct = isRatioScale ? v * 100 : v;
    return `${pct.toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
  }
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)} M`;
  if (v >= 10_000) return v.toLocaleString("de-DE");
  if (!Number.isInteger(v)) return v.toLocaleString("de-DE", { maximumFractionDigits: 1 });
  return v.toLocaleString("de-DE");
});

const kpiColor = computed(() => thresholdColor(kpiValue.value, kpiElement.value?.thresholds ?? {}, "#006e94"));

// Fetch
async function loadData() {
  if (props.initialSummary !== undefined) {
    summary.value = props.initialSummary ? SummarySchema.parse(props.initialSummary) : null;
    error.value = !!props.ars && !summary.value && renderElements.value.length > 0;
    return;
  }
  if (!props.collection?.id || !props.ars) return;
  loading.value = true;
  error.value = false;
  summary.value = null;
  pipeline.value = null;

  try {
    const collectionId = props.collection.id;
    const base = `${props.baseUrl}/api/collections/${collectionId}`;

    const [summaryResult, pipelineResult] = await Promise.allSettled([
      $fetch(`${base}/summary/`, { params: { area: props.ars }, timeout: 10000, retry: 0 }),
      $fetch(`${base}/pipeline/`, { timeout: 8000, retry: 0 }),
    ]);

    if (summaryResult.status === "fulfilled") {
      summary.value = SummarySchema.parse(summaryResult.value);
    }
    if (pipelineResult.status === "fulfilled") {
      const details = PipelineSchema.safeParse(pipelineResult.value);
      if (details.success) pipeline.value = details.data;
    }

    if (renderElements.value.length > 0 && !summary.value) {
      error.value = true;
    }
  } catch {
    error.value = true;
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.collection?.id,
  () => loadData(),
  { immediate: true },
);
watch(
  () => props.ars,
  () => loadData(),
);

onMounted(async () => {
  if (props.initialSummary === undefined || hasNoProductData(props.collection.id, props.initialSummary)) return;
  try {
    pipeline.value = PipelineSchema.parse(
      await $fetch(`${props.baseUrl}/api/collections/${props.collection.id}/pipeline/`, { timeout: 8000, retry: 0 }),
    );
  } catch {
    // Optional pipeline details do not block the product view.
  }
});

// Formatting
function formatDate(iso: string | undefined) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}
</script>
