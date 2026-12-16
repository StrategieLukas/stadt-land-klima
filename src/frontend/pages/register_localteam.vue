<template>
  <div class="mx-auto w-full max-w-3xl py-8">
    <NuxtLink to="/municipalities" class="font-heading text-h4 text-light-blue">
      ← {{ $t("municipalities.back_to_overview") }}
    </NuxtLink>

    <div class="mt-6">
      <h1 class="mb-2 font-heading text-h1 font-bold text-green">{{ $t("localteam.register.title") }}</h1>
      <p class="mb-6 text-gray-600">
        {{ $t("localteam.register.intro") }}
      </p>
      <!-- Step indicator -->
      <div class="mb-6 flex items-center gap-2 select-none xs:gap-3">
        <!-- Step 1 -->
        <div class="flex items-center gap-1.5 xs:gap-2">
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors"
            :class="selectedArea ? 'bg-green text-white' : 'bg-green text-white'"
          >
            <svg v-if="selectedArea" class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7" />
            </svg>
            <span v-else>1</span>
          </div>
          <span class="hidden text-sm font-medium xs:inline" :class="selectedArea ? 'text-gray-400' : 'text-gray-800'">
            {{ $t("localteam.register.step.select_municipality") }}
          </span>
        </div>
        <div class="flex-1 border-t-2" :class="selectedArea ? 'border-green' : 'border-gray-200'" />
        <!-- Step 2 -->
        <div class="flex items-center gap-1.5 xs:gap-2">
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors"
            :class="
              registrationSuccess
                ? 'bg-green text-white'
                : selectedArea
                  ? 'bg-green text-white'
                  : 'bg-gray-200 text-gray-400'
            "
          >
            <svg v-if="registrationSuccess" class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7" />
            </svg>
            <span v-else>2</span>
          </div>
          <span
            class="hidden text-sm font-medium xs:inline"
            :class="registrationSuccess ? 'text-gray-400' : selectedArea ? 'text-gray-800' : 'text-gray-400'"
          >
            {{ $t("localteam.register.step.contact_details") }}
          </span>
        </div>
        <div class="flex-1 border-t-2" :class="registrationSuccess ? 'border-green' : 'border-gray-200'" />
        <!-- Step 3 -->
        <div class="flex items-center gap-1.5 xs:gap-2">
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors"
            :class="registrationSuccess ? 'bg-green text-white' : 'bg-gray-200 text-gray-400'"
          >
            <svg v-if="registrationSuccess" class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7" />
            </svg>
            <span v-else>3</span>
          </div>
          <span
            class="hidden text-sm font-medium xs:inline"
            :class="registrationSuccess ? 'font-semibold text-green' : 'text-gray-400'"
          >
            {{ $t("localteam.register.step.get_started") }}
          </span>
        </div>
      </div>

      <!-- Step 1: No municipality selected yet → show search -->
      <div v-if="!selectedArea">
        <div class="rounded-xs bg-white p-4 shadow-list sm:p-8">
          <h2 class="mb-1 font-heading text-h2 font-bold text-green">{{ $t("localteam.register.select.title") }}</h2>
          <p class="mb-5 text-sm text-gray-500">
            {{ $t("localteam.register.select.description") }}
          </p>
          <AdministrativeAreaSearchBar
            :key="initialSearch"
            ref="searchBarRef"
            :initial-query="initialSearch"
            reasonable-munips-to-rate="include"
            :route-builder="handleAreaSelect"
          />
        </div>
      </div>

      <!-- Step 2: Municipality selected → mini-map + form or already-exists notice -->
      <div v-else class="space-y-6">
        <!-- Mini-map for geolocation validation -->
        <div class="overflow-hidden rounded-xs shadow-list">
          <div class="flex items-center gap-2 border-b border-gray-200 bg-gray-50 px-4 py-3">
            <svg class="h-4 w-4 shrink-0 text-green" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
              />
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
            <span class="text-sm font-medium text-gray-700">
              {{ $t("localteam.register.selected_municipality") }}:
              <strong class="text-green">{{ selectedArea.name }}</strong>
              <span v-if="selectedArea.prefix" class="font-normal text-gray-500"> ({{ selectedArea.prefix }})</span>
            </span>
          </div>

          <!-- Map -->
          <ClientOnly>
            <AdministrativeAreaMap
              v-if="areaGeoData"
              :geo-center="areaGeoData.geo_center"
              :geo-area="areaGeoData.geo_area"
              :administrative-area-name="selectedArea.name"
            />
            <div v-else-if="geoLoading" class="flex h-64 items-center justify-center bg-gray-100">
              <SlkFlowerSpinner :size="32" />
            </div>
            <div v-else class="flex h-24 items-center justify-center bg-gray-100">
              <span class="text-sm text-gray-400 italic">{{ $t("map.not_available") }}</span>
            </div>
          </ClientOnly>

          <!-- Bottom bar: verify -->
          <div class="flex items-center gap-1.5 border-t border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-500">
            <svg class="h-4 w-4 shrink-0 text-green" fill="currentColor" viewBox="0 0 20 20">
              <path
                fill-rule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clip-rule="evenodd"
              />
            </svg>
            {{ $t("localteam.register.verify_municipality") }}
          </div>
        </div>

        <div v-if="teamStatus === 'loading'" class="rounded-xs bg-white p-4 shadow-list sm:p-8" role="status">
          {{ $t("generic.loading") }}
        </div>
        <div v-else-if="teamStatus === 'error'" class="rounded-xs bg-white p-4 shadow-list sm:p-8">
          <p role="alert">{{ $t("localteam.register.error.lookup") }}</p>
          <button type="button" class="mt-4 text-sm text-light-blue hover:underline" @click="refreshTeam">
            {{ $t("generic.try_again") }}
          </button>
          <button type="button" class="mt-4 block text-sm text-light-blue hover:underline" @click="resetSelection">
            {{ $t("localteam.register.select_other_municipality") }}
          </button>
        </div>

        <RegisterMunicipalityForm
          v-else-if="showForm"
          :key="selectedArea.ars + registrationMode"
          :mode="registrationMode"
          :municipality-name="selectedArea.name"
          :ars="selectedArea.ars"
          :population="selectedArea.population"
          :state="selectedArea.state"
          :geolocation="areaGeoData?.geo_center"
          can-change
          @change-municipality="resetSelection"
          @team-changed="refreshTeam"
          @success="registrationSuccess = true"
        />

        <div v-else-if="teamInfo" class="rounded-xs bg-white p-4 shadow-list sm:p-8">
          <div v-if="rating" class="mb-5 flex items-start gap-3 sm:gap-4">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" :class="rating.colors">
              <svg aria-hidden="true" class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" :d="rating.icon" />
              </svg>
            </div>
            <div>
              <h2 class="mb-1 font-heading text-h2 font-bold text-gray-800">{{ $t(rating.title) }}</h2>
              <p class="text-sm text-gray-600">
                <span v-html="sanitizeHtml($t(rating.body, { ':name': selectedArea.name }))"></span>
              </p>
            </div>
          </div>
          <div class="flex flex-col gap-3 sm:flex-row">
            <CanonicalButton
              v-if="rating?.title === 'rating.completed' && teamInfo.slug"
              :href="`/municipalities/${encodeURIComponent(teamInfo.slug)}`"
              :label="$t('rating.view')"
              icon-slug="icon_login_arrow"
              color="green"
              class="flex-1"
            />
            <CanonicalButton
              type="button"
              :label="$t(teamInfo.hasTeam ? 'localteam.join' : 'localteam.create')"
              :icon-slug="teamInfo.hasTeam ? 'mdi:account-group-outline' : 'mdi:account-multiple-plus-outline'"
              :color="teamInfo.hasTeam ? 'blue' : 'green'"
              class="flex-1"
              @click="showForm = true"
            />
          </div>
          <button type="button" class="mt-4 block text-sm text-light-blue hover:underline" @click="resetSelection">
            {{ $t("localteam.register.select_other_municipality") }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { z } from "zod";
import { sanitizeHtml } from "~/utils/sanitizeHtml";
import { AreaSchema, type Area } from "~/shared/contracts/search";
import { parseGeoData } from "~/shared/contracts/geometry";
import { RegistrationArsSchema } from "~/shared/contracts/submissions";
import type { AreaResult } from "~/types/components/navigation";
import { singleRouteValue } from "~/shared/routeValues";

const route = useRoute();
const router = useRouter();
const { $stadtlandzahlAPI, $t } = useNuxtApp();

const TeamInfo = z.object({
  hasTeam: z.boolean(),
  slug: z.string().nullable(),
  percentageRated: z.union([z.number(), z.string()]).nullable(),
  published: z.boolean(),
});
type SelectedArea = Pick<Area, "name" | "ars" | "prefix" | "population" | "state">;

const registrationSuccess = ref(false);
const joinRequested = computed(() => route.query.mode === "join");
const initialSearch = computed(() =>
  joinRequested.value && !route.query.ars ? (singleRouteValue(route.query.name)?.trim().slice(0, 200) ?? "") : "",
);
const showForm = ref(false);
const selectedArea = ref<SelectedArea | null>(null);
const teamInfo = ref<z.infer<typeof TeamInfo> | null>(null);
const teamStatus = ref<"loading" | "ready" | "error">("loading");
const areaGeoData = ref<{
  geo_center: import("geojson").Point | null;
  geo_area: import("geojson").GeoJsonObject | null;
} | null>(null);
const geoLoading = ref(false);
const searchBarRef = ref<{ focus: () => void } | null>(null);
let selection = 0;
let teamRequest = 0;

const registrationMode = computed(() => (teamInfo.value?.hasTeam ? "join" : "create"));
const rating = computed(() => {
  const team = teamInfo.value;
  if (!team?.hasTeam) return null;
  if (team.published && Number(team.percentageRated) >= 100) {
    return {
      title: "rating.completed",
      body: "localteam.register.completed.body",
      colors: "bg-green-100 text-green",
      icon: "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z",
    } as const;
  }
  if (Number(team.percentageRated ?? 0) > 0) {
    return {
      title: "localteam.active_rating_in_progress",
      body: "localteam.register.in_progress.body",
      colors: "bg-yellow-100 text-yellow-600",
      icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
    } as const;
  }
  return {
    title: "localteam.active_rating_not_started",
    body: "localteam.register.not_started.body",
    colors: "bg-gray-100 text-gray-600",
    icon: "M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  } as const;
});

function handleAreaSelect(area: AreaResult): null {
  const parsed = AreaSchema.safeParse(area);
  if (parsed.success) void selectArea(parsed.data);
  return null;
}

function clearSelection() {
  selection++;
  teamRequest++;
  selectedArea.value = null;
  teamInfo.value = null;
  teamStatus.value = "loading";
  showForm.value = false;
  registrationSuccess.value = false;
  areaGeoData.value = null;
  geoLoading.value = false;
}

async function resetSelection() {
  clearSelection();
  if (route.query.ars || route.query.name) {
    await router.replace({ path: route.path, query: joinRequested.value ? { mode: "join" } : {} });
  }
  await nextTick();
  searchBarRef.value?.focus();
}

async function refreshTeam() {
  const area = selectedArea.value;
  if (!area) return;
  const request = ++teamRequest;
  teamStatus.value = "loading";
  showForm.value = false;
  try {
    const status = TeamInfo.parse(await $fetch("/api/register-check", { query: { ars: area.ars, name: area.name } }));
    if (request !== teamRequest) return;
    teamInfo.value = status;
    // The URL expresses intent only. The server decides whether the selected area has a team.
    showForm.value = joinRequested.value && status.hasTeam;
    teamStatus.value = "ready";
  } catch {
    if (request === teamRequest) teamStatus.value = "error";
  }
}

async function selectArea(area: SelectedArea, fromQuery = false) {
  clearSelection();
  selectedArea.value = area;
  const current = selection;
  geoLoading.value = true;
  if (!fromQuery) void refreshTeam();
  try {
    const details = await $stadtlandzahlAPI?.fetchStatsByARS(area.ars);
    if (current !== selection || !details) return;
    if (details.geo_center || details.geo_area) {
      areaGeoData.value = {
        geo_center: details.geo_center
          ? { type: "Point", coordinates: [details.geo_center.lon, details.geo_center.lat] }
          : null,
        geo_area: parseGeoData(details.geo_area),
      };
    }
    selectedArea.value = {
      ...area,
      name: details.name,
      prefix: details.prefix,
      population: details.data_products?.population_data?.population ?? area.population,
      state: details.state ?? area.state,
    };
  } finally {
    if (current === selection) {
      geoLoading.value = false;
      if (fromQuery) await refreshTeam();
    }
  }
}

function applyQuery() {
  const ars = RegistrationArsSchema.safeParse(singleRouteValue(route.query.ars));
  if (!ars.success) {
    clearSelection();
    return;
  }
  const name = singleRouteValue(route.query.name)?.trim().slice(0, 200) || ars.data;
  void selectArea({ name, ars: ars.data, prefix: "", population: null, state: null }, true);
}

onMounted(applyQuery);
watch(() => [route.query.ars, route.query.name, route.query.mode], applyQuery);

usePageSeo({ title: $t("localteam.register.title") });
</script>
