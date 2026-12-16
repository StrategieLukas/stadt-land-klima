<template>
  <svg
    :viewBox="`0 0 ${SVG_W} ${SVG_H}`"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    class="germany-map-indicator block"
    :style="indicatorStyle"
  >
    <!-- State shapes rendered from real GeoJSON -->
    <path
      v-for="(d, i) in statePaths"
      :key="i"
      :d="d"
      fill="var(--germany-map-fill)"
      stroke="var(--germany-map-stroke)"
      stroke-width="0.5"
      stroke-linejoin="round"
      stroke-linecap="round"
    />

    <!-- Marker: only shown when lat/lon are valid and within Germany -->
    <template v-if="marker">
      <!-- Outer glow ring -->
      <circle :cx="marker[0]" :cy="marker[1]" r="4" fill="var(--germany-map-marker)" fill-opacity="0.2" />
      <!-- Outer filled ring -->
      <circle :cx="marker[0]" :cy="marker[1]" r="2.8" fill="var(--germany-map-marker)" />
      <!-- Contrasting inner -->
      <circle :cx="marker[0]" :cy="marker[1]" r="1.4" fill="var(--germany-map-marker-inner)" />
      <!-- Center dot -->
      <circle :cx="marker[0]" :cy="marker[1]" r="0.6" fill="var(--germany-map-marker)" />
    </template>
  </svg>
</template>

<script setup lang="ts">
import type { PropType } from "vue";

import { computed } from "vue";
import {
  GERMANY_MAP_HEIGHT as SVG_H,
  GERMANY_MAP_WIDTH as SVG_W,
  germanyStatePaths as statePaths,
  projectGermany,
} from "~/utils/germanyStatePaths";

const props = defineProps({
  /** WGS84 latitude */
  lat: { type: Number as PropType<number | null | undefined>, default: null },
  /** WGS84 longitude */
  lon: { type: Number as PropType<number | null | undefined>, default: null },
  /** Display width in pixels */
  size: { type: Number as PropType<number | undefined>, default: 80 },
  /** State fill color */
  fillColor: { type: String as PropType<string | undefined>, default: "#dbeafe" },
  /** State stroke color */
  strokeColor: { type: String as PropType<string | undefined>, default: "#93c5fd" },
  /** Marker color */
  markerColor: { type: String as PropType<string | undefined>, default: "#006e94" },
  /** State fill color in dark mode */
  darkFillColor: { type: String as PropType<string | undefined>, default: "var(--slk-blue-tint)" },
  /** State stroke color in dark mode */
  darkStrokeColor: { type: String as PropType<string | undefined>, default: "var(--slk-blue)" },
  /** Marker color in dark mode */
  darkMarkerColor: { type: String as PropType<string | undefined>, default: "var(--slk-blue-bright)" },
});

const indicatorStyle = computed(() => ({
  width: `${props.size}px`,
  height: "auto",
  "--germany-map-fill-light": props.fillColor,
  "--germany-map-stroke-light": props.strokeColor,
  "--germany-map-marker-light": props.markerColor,
  "--germany-map-fill-dark": props.darkFillColor,
  "--germany-map-stroke-dark": props.darkStrokeColor,
  "--germany-map-marker-dark": props.darkMarkerColor,
}));

const marker = computed(() => {
  if (props.lon == null || props.lat == null) return null;
  const point = projectGermany(props.lon, props.lat);
  const [x, y] = point;
  return x >= 0 && x <= SVG_W && y >= 0 && y <= SVG_H ? point : null;
});
</script>

<style>
.germany-map-indicator {
  --germany-map-fill: var(--germany-map-fill-light);
  --germany-map-stroke: var(--germany-map-stroke-light);
  --germany-map-marker: var(--germany-map-marker-light);
  --germany-map-marker-inner: #ffffff;
}

html[data-theme="staedteChallengeDark"] .germany-map-indicator {
  --germany-map-fill: var(--germany-map-fill-dark);
  --germany-map-stroke: var(--germany-map-stroke-dark);
  --germany-map-marker: var(--germany-map-marker-dark);
  --germany-map-marker-inner: var(--slk-surface);
}
</style>
