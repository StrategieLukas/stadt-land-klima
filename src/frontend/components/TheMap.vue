<template>
  <div class="top-4 left-4 z-1000 rounded-sm bg-white p-2 shadow-sm">
    <label class="flex items-center gap-2 text-sm font-medium">
      <input v-model="showMunicipalitiesWithUnfinishedRating" type="checkbox" class="toggle toggle-sm" />
      {{ $t("map.showUnfinishedRatings") }}
    </label>
  </div>

  <ClientOnly>
    <div class="relative z-0 h-[75svh] w-full">
      <LMap
        v-if="clientReady"
        ref="mapRef"
        :zoom="6"
        :center="[51.1657, 10.4515]"
        style="height: 100%; width: 100%"
        class="h-full w-full"
        @ready="onMapReady"
      >
        <LTileLayer :key="tileUrl" :url="tileUrl" :attribution="attribution" :subdomains="subdomains" :max-zoom="20" />

        <!-- Germany border -->
        <LGeoJson :geojson="germanyPolygon ?? []" :options="germanyStyle" />

        <!-- State borders -->
        <LGeoJson :geojson="statePolygons ?? []" :options="stateStyle" />

        <!-- Global grey mask -->
        <LRectangle
          :bounds="[
            [-90, -180],
            [90, 180],
          ]"
          :fill-color="maskStyle.fillColor"
          :fill-opacity="maskStyle.fillOpacity"
          :weight="maskStyle.weight"
          :interactive="maskStyle.interactive"
        />

        <!-- Germany cover to reveal map underneath -->
        <LGeoJson :geojson="germanyPolygon ?? []" :options="germanyCoverStyle" />

        <!-- Municipality markers -->
        <LMarker
          v-for="s in filteredMunicipalityScores"
          :key="s.municipality.slug"
          :lat-lng="[s.municipality.lat!, s.municipality.lon!]"
          v-bind="leafletMarkerProps(leafletMarkerIcon(getCustomIcon(s)))"
        >
          <LPopup>
            <div class="space-y-1 text-sm">
              <div class="font-semibold">{{ s.municipality.name }}</div>
              <template v-if="isMunicipalityScoreComplete(s)">
                <div>Score: {{ Number(s.score_total).toFixed(2) }}</div>
                <NuxtLink
                  :to="{ path: `/municipalities/${s.municipality.slug}`, query: { v: props.catalogVersion?.name } }"
                  class="text-blue-600 underline hover:text-blue-800"
                >
                  {{ $t("map.icon.popup.goToRanking") }}
                </NuxtLink>
              </template>
              <template v-else>
                <div>{{ $t("map.icon.popup.ratingNotFinished") }}</div>
                <div v-if="s.percentage_rated !== null">
                  {{
                    $t("map.icon.popup.percentageRated", { ":percentage_rated": formatProgress(s.percentage_rated) })
                  }}
                </div>
                <div class="pt-2">
                  <CanonicalButton
                    :href="localteamRegistrationHref(s.municipality.ars, s.municipality.name, 'join')"
                    :label="$t('localteam.join')"
                    icon-slug="icon_team"
                    color="dark-green"
                    variant="outline"
                  />
                </div>
              </template>
            </div>
          </LPopup>
        </LMarker>
      </LMap>
    </div>
  </ClientOnly>
</template>

<script setup lang="ts">
import { createMapProgressFormatter, leafletMarkerIcon, leafletMarkerProps } from "~/shared/leafletMarker";
import type { Map as LeafletMap, Control, DivIcon as LeafletDivIcon } from "leaflet";
import { parseGeoData } from "~/shared/contracts/geometry";
import type { PropType } from "vue";
import type { MapAssessment } from "~/shared/contracts/map";
import type { Catalog } from "~/shared/contracts/search";

import { ref, computed, watch, onMounted } from "vue";
import { LMap, LTileLayer, LMarker, LPopup, LGeoJson, LRectangle } from "@vue-leaflet/vue-leaflet";
import "leaflet/dist/leaflet.css";
import germanyGeoJson from "~/assets/germany-polygon.json?raw";
import germanyStatesGeoJson from "~/assets/germany-state-borders.json?raw";
import { isMunicipalityScoreComplete } from "~/shared/municipality-score-publishing";
import { localteamRegistrationHref } from "~/utils/localteamContact";

const { $t, $locale } = useNuxtApp();
const formatProgress = createMapProgressFormatter($locale);
const { attribution, subdomains, tileUrl } = useCartoBasemap();

const props = defineProps({
  municipalityScores: { type: Array as PropType<MapAssessment[] | undefined>, default: () => [] },
  catalogVersion: { type: null as unknown as PropType<Catalog | null>, required: true },
});

const showMunicipalitiesWithUnfinishedRating = ref(false);
const clientReady = ref(false);
const leaflet = shallowRef<typeof import("leaflet") | null>(null);
let DivIcon: typeof LeafletDivIcon | null = null;
let mapInstance: LeafletMap | null = null;
let legendControl: Control | null = null;
const PinSvg = ref("");

const germanyPolygon = parseGeoData(germanyGeoJson);
const statePolygons = parseGeoData(germanyStatesGeoJson);

const germanyStyle = {
  color: "#1E3A8A",
  weight: 2,
  fillOpacity: 0, // no fill
};

const stateStyle = {
  color: "#1E40AF",
  weight: 1,
  fillOpacity: 0, // no fill
};

const maskStyle = {
  fillColor: "#808080",
  fillOpacity: 0.1,
  weight: 0,
  interactive: false,
};

const germanyCoverStyle = {
  fillColor: "#FFFFFF",
  fillOpacity: 0.3,
  weight: 0,
  interactive: false,
};

const filteredMunicipalityScores = computed(() => {
  if (!props.municipalityScores || !Array.isArray(props.municipalityScores)) {
    return [];
  }

  return props.municipalityScores
    .map((s) => {
      const coords = s.municipality.geolocation?.coordinates;
      // Inject lat/lon fields into municipality
      const mun = {
        ...s.municipality,
        lat: typeof coords?.[1] === "number" ? coords[1] : null,
        lon: typeof coords?.[0] === "number" ? coords[0] : null,
      };
      // Return new scores object with the municipality's scores added
      return {
        ...s,
        municipality: mun,
      };
    })
    .filter((s) => typeof s.municipality.lat === "number" && typeof s.municipality.lon === "number")
    .filter((s) => shouldShow(s));
});

onMounted(async () => {
  leaflet.value = await import("leaflet");
  DivIcon = leaflet.value.DivIcon;
  PinSvg.value = (await import("~/assets/images/Pin.svg?raw")).default;
  clientReady.value = true;
});

watch([showMunicipalitiesWithUnfinishedRating, filteredMunicipalityScores], () => {
  if (mapInstance) {
    if (legendControl) mapInstance.removeControl(legendControl);
    addLegend(mapInstance);
  }
});

function shouldShow(municipalityScore: MapAssessment) {
  return showMunicipalitiesWithUnfinishedRating.value
    ? Number(municipalityScore.percentage_rated) > 0
    : isMunicipalityScoreComplete(municipalityScore);
}

function onMapReady(map: LeafletMap) {
  mapInstance = map;
  addLegend(map);
}

function addLegend(map: LeafletMap) {
  if (!leaflet.value) return;
  const L = leaflet.value;
  legendControl = new L.Control({ position: "topright" });
  legendControl.onAdd = () => {
    const div = L.DomUtil.create("div", "bg-white rounded-lg shadow-lg p-3 m-2 space-y-1 text-sm");
    const lines = [
      ["text-rating-4", "Score 80-100%"],
      ["text-rating-3", "Score 60-79%"],
      ["text-rating-2", "Score 40-59%"],
      ["text-rating-1", "Score 20-39%"],
      ["text-rating-0", "Score 0-19%"],
      ["text-rating-na", $t("map.icon.popup.ratingNotFinished.short"), !showMunicipalitiesWithUnfinishedRating.value],
    ];
    div.innerHTML = lines
      .map(([cls, text, hidden]) => {
        const style = hidden ? "height:0; overflow:hidden; margin:0; padding:0;" : "";
        return `<div class="flex items-center gap-2 ${cls}" style="${style}">
        <div class="w-4 h-4">${PinSvg.value}</div>
        <span>${text}</span>
      </div>`;
      })
      .join("");
    return div;
  };
  legendControl.addTo(map);
}

function getCustomIcon(municipalityScore: MapAssessment) {
  if (!DivIcon || !PinSvg.value) return undefined;
  const score_total = Number(municipalityScore.score_total);
  let cssClass = "rating-na";
  if (isMunicipalityScoreComplete(municipalityScore)) {
    if (score_total < 20) cssClass = "rating-0";
    else if (score_total < 40) cssClass = "rating-1";
    else if (score_total < 60) cssClass = "rating-2";
    else if (score_total < 80) cssClass = "rating-3";
    else cssClass = "rating-4";
  }
  return new DivIcon({
    className: "",
    html: `<div class="text-${cssClass} w-8 h-8">${PinSvg.value}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 32],
    popupAnchor: [0, -32],
  });
}
</script>
