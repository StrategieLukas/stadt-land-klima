<template>
  <div class="measure-preview">
    <header v-if="hasMeasureData">
      <div>
        <h3>
          {{ measureData.name }} <small>{{ measureData.measure_id }}</small>
        </h3>
        <p v-if="municipalityName">
          {{ municipalityName }}<span v-if="municipalityState"> · {{ municipalityState }}</span>
        </p>
      </div>
      <a v-if="measureLink" :href="measureLink" target="_blank" rel="noopener noreferrer">
        {{ $t("directus.fields.view_measure_on_frontend") }} <v-icon name="open_in_new" small />
      </a>
    </header>
    <div v-if="!resolvedMeasureId" class="v-notice info">
      <v-icon name="info" />
      <div class="content">
        <div class="title">{{ $t("directus.interfaces.no_measure_found_error") }}</div>
      </div>
    </div>

    <div v-else-if="loading" class="loading-container">
      <v-progress-circular indeterminate />
      <span class="loading-text">{{ $t("generic.loading") }}</span>
    </div>

    <div v-else-if="error" class="v-notice danger">
      <v-icon name="error" />
      <div class="content">
        <div class="title">{{ $t("error") }}</div>
        <div class="text">{{ error }}</div>
      </div>
    </div>

    <div v-else-if="hasMeasureData" class="measure-content">
      <details v-for="fieldKey in fieldsToDisplay" :key="fieldKey" class="field-preview">
        <summary>{{ getFieldLabel(fieldKey) }}</summary>
        <div v-if="fieldKey === RecommendedSearchQueriesField" class="field-content">
          <div v-if="recommendedSearchQueries.length > 0" class="search-query-content">
            <label class="search-engine-selector">
              <span>{{ $t("directus.interfaces.measure_preview.search_engine") }}</span>
              <select v-model="selectedSearchEngineId">
                <option v-for="engine in SearchEngines" :key="engine.id" :value="engine.id">
                  {{ engine.label }}
                </option>
              </select>
            </label>
            <ul class="search-query-list">
              <li v-for="query in recommendedSearchQueries" :key="query">
                <a :href="searchUrlFor(query)" target="_blank" rel="noopener noreferrer">
                  {{ query }}
                </a>
              </li>
            </ul>
          </div>
          <div v-else class="field-content empty">{{ $t("no_content_available") }}</div>
        </div>
        <div
          v-else-if="measureData[fieldKey]"
          class="field-content"
          v-html="sanitizeMeasureHtml(measureData[fieldKey])"
        />
        <div v-else class="field-content empty">{{ $t("no_content_available") }}</div>
      </details>
      <RatingDialogue
        v-if="collection === 'ratings_measures' && primaryKey && primaryKey !== '+' && resolvedMeasureId"
        :key="primaryKey"
        :id="String(primaryKey)"
        :measure="String(resolvedMeasureId)"
        :tree="treeFor(measureData.measure_id, asRecord(measureData.catalog_version)?.name)"
        :state="municipalityState"
        :population="municipalityPopulation"
        @set-field-value="emit('setFieldValue', $event)"
      />
    </div>
    <div v-else class="v-notice warning">
      <v-icon name="warning" />
      <div class="content">
        <div class="title">{{ $t("no_measure_data_available") }}</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { clientFailure } from "../../../../../frontend/shared/securityLog";

import RatingDialogue from "./RatingDialogue.vue";
import { treeFor } from "./decisionTree";
import type { Change } from "./assessmentDraft";
import { ref, computed, watch, inject, getCurrentInstance, onBeforeUnmount, type Ref } from "vue";
import DOMPurify from "dompurify";
import { routeSlug } from "../../../../../frontend/shared/routeValues";

type Api = {
  get: (path: string, config?: { params?: Record<string, string> }) => Promise<{ data?: { data?: unknown } }>;
};

const emit = defineEmits<{ setFieldValue: [change: Change] }>();
const props = defineProps<{
  value?: string | number | null;
  field: string;
  collection: string;
  primaryKey?: string | number | null;
  frontend_base_url?: string;
  measure_field?: string;
  fields_to_display?: string[];
  options?: {
    frontend_base_url?: string;
    measure_field?: string;
    fields_to_display?: string[];
  } | null;
}>();

const RecommendedSearchQueriesField = "recommended_search_queries";

const SearchEngines = [
  {
    id: "ecosia",
    label: "Ecosia",
    searchUrl: (query: string) => `https://www.ecosia.org/search?q=${encodeURIComponent(query)}`,
  },
  {
    id: "duckduckgo",
    label: "DuckDuckGo",
    searchUrl: (query: string) => `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
  },
  {
    id: "brave",
    label: "Brave",
    searchUrl: (query: string) => `https://search.brave.com/search?q=${encodeURIComponent(query)}`,
  },
  {
    id: "startpage",
    label: "Startpage",
    searchUrl: (query: string) => `https://www.startpage.com/sp/search?query=${encodeURIComponent(query)}`,
  },
  {
    id: "google",
    label: "Google",
    searchUrl: (query: string) => `https://www.google.com/search?q=${encodeURIComponent(query)}`,
  },
];

const api = inject<Api>("api");

// ─── Derived config ───────────────────────────────────────────────────────────

/** The field on the parent item that holds the measure ID */
const measureField = computed(() => props.options?.measure_field ?? props.measure_field ?? "measure_id");

/** Fields from the measure record to render in the preview */
const fieldsToDisplay = computed(
  () =>
    props.options?.fields_to_display ??
    props.fields_to_display ?? [
      "description_about",
      "description_evaluation_criteria",
      "description_verification",
      RecommendedSearchQueriesField,
    ],
);

// ─── State ────────────────────────────────────────────────────────────────────

const resolvedMeasureId: Ref<string | number | null> = ref(null);
const measureData: Ref<Record<string, unknown>> = ref({});
const municipalityName: Ref<string | null> = ref(null);
const municipalityPopulation = ref<number | null>(null);
const municipalityState = ref<string | null>(null);
const loading: Ref<boolean> = ref(false);
const error: Ref<string | null> = ref(null);
const selectedSearchEngineId: Ref<string> = ref(SearchEngines[0].id);

const measureLink = computed(() => {
  const slug = routeSlug(measureData.value.slug);
  const baseUrl = props.options?.frontend_base_url ?? props.frontend_base_url;
  if (!slug || !baseUrl) return null;
  try {
    const url = new URL(`${baseUrl.replace(/\/+$/, "")}/measures/${encodeURIComponent(slug)}`);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const catalog = measureData.value.catalog_version;
    if (catalog && typeof catalog === "object" && "name" in catalog && typeof catalog.name === "string")
      url.searchParams.set("v", catalog.name);
    return url.href;
  } catch {
    return null;
  }
});

const hasMeasureData = computed(() => Object.keys(measureData.value).length > 0);

function sanitizeMeasureHtml(value: unknown): string {
  if (typeof value !== "string") return "";
  return DOMPurify.sanitize(value, { ADD_ATTR: ["target", "rel", "download"] });
}
const recommendedSearchQueries = computed(() =>
  parseSearchQueries(measureData.value[RecommendedSearchQueriesField])
    .map(replaceMunicipalityPlaceholder)
    .filter((query, index, queries) => queries.indexOf(query) === index),
);

// ─── Watchers ─────────────────────────────────────────────────────────────────

// Debounce to avoid firing an API call on every keystroke when value is
// bound to a text field that the user is actively editing.
let fetchDebounce: ReturnType<typeof setTimeout> | null = null;

let generation = 0;
function scheduleFetch() {
  const request = ++generation;
  if (fetchDebounce) clearTimeout(fetchDebounce);
  fetchDebounce = setTimeout(() => ensureMeasureLoaded(request), 300);
}

watch(
  () => props.primaryKey,
  () => {
    // A reused form must never show the prior municipality's assessment.
    measureData.value = {};
    municipalityName.value = municipalityState.value = null;
    municipalityPopulation.value = null;
    resolvedMeasureId.value = null;
    scheduleFetch();
  },
  { immediate: true },
);
watch(() => props.value, scheduleFetch);
watch(() => props.options, scheduleFetch, { deep: true });
onBeforeUnmount(() => {
  generation++;
  if (fetchDebounce) clearTimeout(fetchDebounce);
});

async function ensureMeasureLoaded(request: number): Promise<void> {
  const pk = props.primaryKey;
  let id: unknown = props.field === measureField.value ? props.value : null;
  if (pk && pk !== "+") {
    try {
      const parent = await fetchParentItem(pk);
      if (request !== generation) return;
      municipalityName.value = extractMunicipalityName(parent);
      const municipalities = asRecord(parent.localteam_id)?.municipality_id;
      const municipality =
        Array.isArray(municipalities) && municipalities.length !== 1 ? null : firstRecord(municipalities);
      const state = municipality?.state;
      municipalityPopulation.value = typeof municipality?.population === "number" ? municipality.population : null;
      municipalityState.value = typeof state === "string" ? state.trim() : null;
      if (props.field !== measureField.value) id = parent[measureField.value];
    } catch (err) {
      if (request !== generation) return;
      clientFailure("app.custom-slk-interfaces.measure-infos.interface.ensureMeasureLoaded.failed", err);
      municipalityName.value = municipalityState.value = null;
      municipalityPopulation.value = null;
    }
  }
  if (!id || (typeof id !== "string" && typeof id !== "number") || !api) {
    measureData.value = {};
    resolvedMeasureId.value = null;
    loading.value = false;
    return;
  }
  resolvedMeasureId.value = id;
  loading.value = true;
  error.value = null;
  try {
    const fields = [...new Set([...fieldsToDisplay.value, "name", "slug", "measure_id", "catalog_version.name"])].join(
      ",",
    );
    const response = await api.get(`/items/measures/${id}`, { params: { fields } });
    if (request === generation) measureData.value = asRecord(response?.data?.data) ?? {};
  } catch (err) {
    if (request !== generation) return;
    clientFailure("app.custom-slk-interfaces.measure-infos.interface.fetchMeasure.failed", err);
    error.value = (err as Error)?.message || "Failed to fetch measure";
    measureData.value = {};
  } finally {
    if (request === generation) loading.value = false;
  }
}

async function fetchParentItem(pk: string | number): Promise<Record<string, unknown>> {
  const resp = await api?.get(`/items/${props.collection}/${pk}`, {
    params: {
      fields: [
        measureField.value,
        "localteam_id.municipality_name",
        "localteam_id.municipality_id.name",
        "localteam_id.municipality_id.state",
        "localteam_id.municipality_id.population",
      ].join(","),
    },
  });
  return asRecord(resp?.data?.data) ?? {};
}

function parseSearchQueries(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item));
  }
  if (typeof value !== "string") {
    return [];
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item));
      }
    } catch {
      // Fall through to line parsing for malformed values.
    }
  }

  return trimmed
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^[-*]\s+/, "")
        .replace(/^\d+\.\s+/, ""),
    )
    .filter((line) => line.length > 0);
}

function replaceMunicipalityPlaceholder(query: string): string {
  const name = municipalityName.value?.trim();
  return name ? query.replace(/\bKOMMUNE\b/g, name) : query;
}

function searchUrlFor(query: string): string {
  const engine = SearchEngines.find((candidate) => candidate.id === selectedSearchEngineId.value) ?? SearchEngines[0];
  return engine.searchUrl(query);
}

function extractMunicipalityName(item: Record<string, unknown>): string | null {
  const localteam = asRecord(item.localteam_id);
  const localteamName = localteam?.municipality_name;
  if (typeof localteamName === "string" && localteamName.trim()) {
    return localteamName;
  }

  const municipality = firstRecord(localteam?.municipality_id);
  const municipalityName = municipality?.name;
  return typeof municipalityName === "string" && municipalityName.trim() ? municipalityName : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function firstRecord(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    return value.map(asRecord).find((item) => item !== null) ?? null;
  }
  return asRecord(value);
}

// ─── Label resolution ─────────────────────────────────────────────────────────

function getFieldLabel(fieldKey: string): string {
  const translationKey = `ratings_measures.fields.${fieldKey}`;
  // $t is injected globally by Directus — not available in script setup directly,
  // so we use getCurrentInstance as a fallback-safe approach.
  const $t = getCurrentInstance()?.appContext.config.globalProperties.$t;
  if (typeof $t === "function") {
    const translation = $t(translationKey);
    if (translation && translation !== translationKey) return translation;
  }
  return fieldKey.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
</script>

<style scoped>
.measure-preview {
  --v-notice-padding: 12px 16px;
}

.measure-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
h3 {
  font-size: 19px;
  font-weight: 600;
}
small {
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}
.field-preview {
  background-color: var(--theme--background-subdued);
  border-radius: var(--theme--border-radius);
  padding: 8px 12px;
}
summary {
  cursor: pointer;
  font-weight: 500;
}
.field-preview[open] summary {
  margin-bottom: 8px;
}
a,
summary:focus-visible {
  color: var(--theme--foreground-accent);
}
a {
  text-decoration: underline;
}
.field-content {
  color: var(--theme--foreground);
  font-size: 15px;
  line-height: 1.6;
}

.field-content.empty {
  color: var(--theme--foreground);
  font-style: italic;
}

.field-content :deep(p) {
  margin: 0 0 8px;
}

.field-content :deep(p:last-child) {
  margin-bottom: 0;
}

.field-content :deep(ul),
.field-content :deep(ol) {
  margin: 8px 0;
  padding-left: 20px;
}

.field-content :deep(li) {
  margin-bottom: 4px;
}

.search-query-content {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.search-engine-selector {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--theme--foreground);
  font-size: 13px;
}

.search-engine-selector select {
  color: var(--theme--foreground);
  background: var(--theme--background);
  border: 1px solid var(--theme--border-color);
  border-radius: var(--theme--border-radius);
  padding: 4px 8px;
}

.search-query-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding-left: 18px;
}

.search-query-list a {
  color: var(--theme--foreground-accent);
  text-decoration: underline;
  font-weight: 500;
}

.loading-container {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  color: var(--theme--foreground);
}

.loading-text {
  font-size: 14px;
}

.v-notice {
  --v-notice-margin: 0;
}
</style>
