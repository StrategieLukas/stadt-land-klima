<template>
  <div class="top-4 left-4 z-1000 rounded-sm bg-white p-2 shadow-sm">
    <label class="flex items-center gap-2 text-sm font-medium">
      <input v-model="showMunicipalitiesWithUnfinishedRating" type="checkbox" class="toggle toggle-sm" />
      {{ $t("map.showUnfinishedRatings") }}
    </label>
  </div>

  <div class="municipality-legend flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-2 text-xs">
    <span class="flex items-center gap-1">
      <span class="municipality-count" aria-hidden="true">#</span>
      {{ $t("stats.municipalities") }}
    </span>
    <span class="font-semibold">{{ $t("stats.chart.rating") }}</span>
    <span v-for="(label, index) in ratingBands" :key="label" class="flex items-center gap-1">
      <span aria-hidden="true" class="legend-pin" :class="`text-rating-${4 - index}`" />
      {{ label }}
    </span>
    <span v-if="showMunicipalitiesWithUnfinishedRating" class="flex items-center gap-1">
      <span aria-hidden="true" class="legend-pin text-rating-na" />
      {{ $t("map.icon.popup.ratingNotFinished.short") }}
    </span>
  </div>

  <ClientOnly>
    <div class="municipality-map relative z-0 h-[75svh] w-full" @keydown.esc="closePopup">
      <LMap
        v-if="leaflet"
        :zoom="6"
        :center="initialCenter"
        :max-zoom="maxZoom"
        class="h-full w-full"
        @ready="onMapReady"
      >
        <LTileLayer
          :key="tileUrl"
          :url="tileUrl"
          :attribution="attribution"
          :subdomains="subdomains"
          :max-zoom="maxZoom"
        />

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

        <LMarker
          v-for="marker in markers"
          :key="marker.key"
          :lat-lng="marker.anchor"
          :options="{ title: marker.title }"
          v-bind="leafletMarkerProps(leafletMarkerIcon(marker.icon))"
          v-on="{ ready: (layer: Marker) => prepareMarker(layer, marker) }"
        >
          <template v-if="!marker.canZoom" #default>
            <LPopup
              :options="{
                className: 'municipality-popup',
                maxWidth: 250,
                autoPanPaddingTopLeft: [12, 88],
                autoPanPaddingBottomRight: [12, 24],
              }"
            >
              <div class="municipality-popup-list">
                <div
                  v-for="s in marker.scores"
                  :key="s.municipality.slug"
                  class="municipality-popup-item space-y-1 text-sm"
                >
                  <div class="font-semibold">{{ s.municipality.name }}</div>
                  <template v-if="isMunicipalityScoreComplete(s)">
                    <div v-if="s.score_total !== null">
                      {{ $t("stats.chart.rating") }} {{ formatScore.format(s.score_total) }}%
                    </div>
                    <NuxtLink
                      :to="{ path: `/municipalities/${s.municipality.slug}`, query: { v: props.catalogVersion?.name } }"
                      class="municipality-rating-link underline"
                    >
                      {{ $t("map.icon.popup.goToRanking") }}
                    </NuxtLink>
                  </template>
                  <template v-else>
                    <div>{{ $t("map.icon.popup.ratingNotFinished") }}</div>
                    <div v-if="s.percentage_rated !== null">
                      {{
                        $t("map.icon.popup.percentageRated", {
                          ":percentage_rated": formatProgress(s.percentage_rated),
                        })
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
              </div>
            </LPopup>
          </template>
        </LMarker>
      </LMap>
    </div>
  </ClientOnly>
</template>

<script setup lang="ts">
// vue-leaflet exposes marker ready listeners at runtime only. Owner: app maintainers.
import { createMapProgressFormatter, leafletMarkerIcon, leafletMarkerProps } from "~/shared/leafletMarker";
import type { Map as LeafletMap, Marker } from "leaflet";
import { parseGeoData } from "~/shared/contracts/geometry";
import type { PropType } from "vue";
import type { MapAssessment } from "~/shared/contracts/map";
import type { Catalog } from "~/shared/contracts/search";
import { computed, onMounted, ref, shallowRef } from "vue";
import { LMap, LTileLayer, LMarker, LPopup, LGeoJson, LRectangle } from "@vue-leaflet/vue-leaflet";
import "leaflet/dist/leaflet.css";
import germanyGeoJson from "~/assets/germany-polygon.json?raw";
import germanyStatesGeoJson from "~/assets/germany-state-borders.json?raw";
import pinSvg from "~/assets/images/Pin.svg?raw";
import { getScorePercentageColor } from "~/shared/utils";
import { isMunicipalityScoreComplete } from "~/shared/municipality-score-publishing";
import { municipalityMarkers, type MunicipalityMarker } from "~/shared/municipalityMap";
import { localteamRegistrationHref } from "~/utils/localteamContact";

const { $t, $locale } = useNuxtApp();
const formatProgress = createMapProgressFormatter($locale);
const formatScore = new Intl.NumberFormat($locale, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
  roundingMode: "trunc",
});
const { attribution, subdomains, tileUrl } = useCartoBasemap();

const props = defineProps({
  municipalityScores: { type: Array as PropType<MapAssessment[] | undefined>, default: () => [] },
  catalogVersion: { type: null as unknown as PropType<Catalog | null>, required: true },
});

const showMunicipalitiesWithUnfinishedRating = ref(false);
const initialCenter: [number, number] = [51.1657, 10.4515];
const maxZoom = 20;
const ratingBands = ["80–100%", "60–<80%", "40–<60%", "20–<40%", "0–<20%"];
const leaflet = shallowRef<typeof import("leaflet") | null>(null);
const mapInstance = shallowRef<LeafletMap | null>(null);
const zoom = ref(6);
let focusAfterZoom: string | undefined;
let popupMarker: Marker | undefined;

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

onMounted(async () => {
  leaflet.value = await import("leaflet");
});

function onMapReady(map: LeafletMap) {
  mapInstance.value = map;
  map.on("zoomend", () => {
    zoom.value = map.getZoom();
  });
}

const markers = computed(() => {
  const map = mapInstance.value;
  const L = leaflet.value;
  if (!map || !L) return [];
  const groups = municipalityMarkers(props.municipalityScores, showMunicipalitiesWithUnfinishedRating.value, (point) =>
    map.project(point, zoom.value),
  );
  return groups.map((group) => {
    const { anchor, scores, points } = group;
    const count = scores.length;
    const canZoom = zoom.value < maxZoom && points.some(([lat, lng]) => lat !== anchor[0] || lng !== anchor[1]);
    const title =
      count === 1
        ? scores[0]!.municipality.name
        : `${count} ${$t("stats.municipalities")} · ${$t(canZoom ? "data.dashboard.zoom_in" : "generic.view.list")}`;
    const pending = scores.filter((score) => !isMunicipalityScoreComplete(score)).length;
    const names =
      count > 1
        ? scores
            .slice(0, 3)
            .map((s) => s.municipality.name)
            .join(", ") + (count > 3 ? "…" : "")
        : "";
    const description = [names, pending ? `${$t("map.icon.popup.ratingNotFinished.short")}: ${pending}` : ""]
      .filter(Boolean)
      .join(" · ");
    // Rebind Leaflet listeners whenever their locations, labels or navigation target change.
    const key = JSON.stringify([
      props.catalogVersion?.name,
      title,
      description,
      points,
      scores.map((s) => s.municipality.slug),
    ]);
    // Only the local SVG, known rating classes and numeric counts enter icon HTML.
    const icon = L.divIcon({
      className: "municipality-marker",
      html:
        count > 1
          ? `<span class="municipality-count">${count}</span>`
          : `<span class="municipality-pin text-${ratingClass(scores[0]!)}">${pinSvg}</span>`,
      iconSize: [44, 44],
      iconAnchor: [22, 38],
      popupAnchor: [0, -38],
    });
    return { ...group, key, title, description, icon, canZoom };
  });
});

function prepareMarker(layer: Marker, group: (typeof markers.value)[number]) {
  const element = layer.getElement();
  if (!element?.isConnected) return;
  element.setAttribute("aria-label", group.title);
  if (group.description) element.setAttribute("aria-description", group.description);
  if (focusAfterZoom && group.scores.some((score) => score.municipality.slug === focusAfterZoom)) {
    focusAfterZoom = undefined;
    element.focus({ preventScroll: true });
  }
  // Leaflet also synthesizes a map double-click for two rapid taps on
  // different markers. Keep that second zoom from moving the open popup.
  layer.on("dblclick", ({ originalEvent }) => {
    leaflet.value?.DomEvent.stopPropagation(originalEvent);
  });
  if (group.canZoom) {
    layer.on("click", () => {
      zoomToGroup(group);
    });
  } else {
    layer.on("popupopen", ({ popup }) => {
      popupMarker = layer;
      popup.getElement()?.querySelector(".leaflet-popup-close-button")?.setAttribute("aria-label", $t("generic.close"));
    });
    layer.on("popupclose", () => {
      popupMarker = undefined;
    });
  }
  layer.on("keydown", ({ originalEvent }) => {
    if (originalEvent.key !== "Enter" && originalEvent.key !== " ") return;
    originalEvent.preventDefault();
    if (group.canZoom) {
      focusAfterZoom = group.scores[0]?.municipality.slug;
      zoomToGroup(group);
    } else {
      layer.openPopup();
      layer
        .getPopup()
        ?.getElement()
        ?.querySelector<HTMLElement>(".leaflet-popup-content a")
        ?.focus({ preventScroll: true });
    }
  });
}

function zoomToGroup(group: MunicipalityMarker) {
  const map = mapInstance.value;
  const L = leaflet.value;
  if (!map || !L) return;
  const bounds = L.latLngBounds(group.points);
  const target = map.getBoundsZoom(bounds, false, L.point(104, 120));
  map.setView(bounds.getCenter(), Math.max(map.getZoom() + 1, target), { animate: false });
}

function closePopup() {
  const marker = popupMarker;
  marker?.closePopup();
  marker?.getElement()?.focus({ preventScroll: true });
}

function ratingClass(score: MapAssessment) {
  return isMunicipalityScoreComplete(score) ? getScorePercentageColor(score.score_total) : "rating-na";
}
</script>

<style scoped>
.municipality-legend {
  color: var(--slk-text-strong);
}
.legend-pin {
  width: 14px;
  height: 18px;
  background: currentColor;
  mask: url("~/assets/images/Pin.svg") center / contain no-repeat;
}
.municipality-count,
.municipality-map :deep(.municipality-count) {
  display: grid;
  place-items: center;
  font-weight: 700;
  border-radius: 50%;
  color: var(--slk-surface);
  background: var(--slk-blue);
}
.municipality-count {
  width: 20px;
  height: 20px;
}
.municipality-map :deep(.municipality-marker) {
  display: grid;
  place-items: center;
  border-radius: 50%;
}
.municipality-map :deep(.municipality-count) {
  width: 38px;
  height: 38px;
  font-size: 15px;
  border: 2px solid var(--slk-surface);
  box-shadow:
    0 1px 5px #0005,
    0 0 0 3px color-mix(in srgb, var(--slk-blue) 30%, transparent);
}
.municipality-map :deep(.municipality-pin svg) {
  display: block;
  width: 32px;
  height: 40px;
  filter: drop-shadow(0 1px 1px #0004);
}
.municipality-map :deep(.municipality-marker:focus-visible) {
  outline: 3px solid var(--slk-text-strong);
  box-shadow: 0 0 0 6px var(--slk-surface);
}
.municipality-map :deep(.municipality-marker:hover .municipality-count) {
  background: var(--slk-text-strong);
}
.municipality-map :deep(.municipality-popup .leaflet-popup-content-wrapper),
.municipality-map :deep(.municipality-popup .leaflet-popup-tip) {
  background: var(--slk-surface);
  color: var(--slk-text-strong);
}
.municipality-map :deep(.municipality-popup .leaflet-popup-close-button) {
  color: var(--slk-text-strong);
}
.municipality-popup-list {
  /* Leave room for the page gutters, Leaflet popup frame and pan padding. */
  max-width: calc(100vw - 128px);
  /* A short landscape map also needs space for controls and the selected pin. */
  max-height: min(36svh, 260px, max(64px, 75svh - 175px));
  overflow-y: auto;
  overflow-wrap: anywhere;
}
.municipality-popup-item {
  padding: 4px;
}
.municipality-popup-item + .municipality-popup-item {
  margin-top: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--slk-border);
}
.municipality-map .municipality-rating-link {
  color: var(--slk-blue);
}
.municipality-rating-link:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>
