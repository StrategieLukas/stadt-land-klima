<template>
  <div class="slk-polar-ring h-full w-full">
    <svg class="h-full w-full" viewBox="0 0 320 320" aria-hidden="true">
      <circle cx="160" cy="160" r="126.4" fill="none" stroke-width="67.2" class="slk-polar-ring__surface" />
      <g v-for="entry in entries" :key="entry.id">
        <title>{{ entry.label }}</title>
        <foreignObject
          v-if="entry.mask"
          :x="entry.icon.x"
          :y="entry.icon.y"
          :width="entry.icon.size"
          :height="entry.icon.size"
        >
          <div class="slk-sector-icon--themed h-full w-full" :style="{ '--sector-icon': `url(${entry.mask})` }"></div>
        </foreignObject>
        <image
          v-else-if="entry.image"
          :href="entry.image"
          :x="entry.icon.x"
          :y="entry.icon.y"
          :width="entry.icon.size"
          :height="entry.icon.size"
        />
        <text
          v-for="(line, index) in entry.lines"
          :key="index"
          :x="entry.x + index * (entry.stepX ?? 0)"
          :y="entry.y + index * 15 * entry.scale"
          :text-anchor="entry.anchor"
          :font-size="12 * entry.scale"
          class="fill-current font-heading"
        >
          {{ line }}
        </text>
      </g>
    </svg>
  </div>
</template>

<script setup lang="ts">
import type { MeasureSector } from "~/shared/contracts/sectors";
import { polarRingLayout } from "~/utils/polarRing";

const props = defineProps<{ sectors: MeasureSector[] }>();
const { sectorIcon, sectorLabel } = useSectorPresentation();

// Measure in the heading font at 10× to avoid rounding each glyph to a whole pixel.
const context = document.createElement("canvas").getContext("2d");
if (context) context.font = "120px RobotoCondensed, sans-serif";
const fontReady = ref(document.fonts.check("12px RobotoCondensed"));
onMounted(async () => {
  if (!fontReady.value) {
    await document.fonts.ready;
    fontReady.value = true;
  }
});

const entries = computed(() => {
  const sectors = props.sectors.map((sector) => ({
    id: sector.id,
    label: sectorLabel(sector),
    // The transparent variant provides the outline in both palettes.
    mask: sector.icon_dark ? sectorIcon(sector, true) : undefined,
    image: sectorIcon(sector),
  }));
  const slots = polarRingLayout(sectors, (text) =>
    fontReady.value && context ? context.measureText(text).width / 10 : text.length * 6,
  );
  return sectors.map((sector, i) => ({ ...sector, ...slots[i]! }));
});
</script>

<style>
.slk-polar-ring {
  color: var(--slk-text-strong);
}
.slk-polar-ring__surface {
  stroke: var(--slk-surface-muted);
}
html[data-theme="staedteChallengeDark"] .slk-polar-ring__surface {
  stroke: var(--slk-blue-tint);
}
</style>
