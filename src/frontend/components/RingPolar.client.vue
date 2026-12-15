<template>
  <div class="slk-polar-ring h-full w-full">
    <svg class="h-full w-full" viewBox="0 0 320 320" aria-hidden="true">
      <circle cx="160" cy="160" r="125" fill="none" stroke-width="69" class="slk-polar-ring__surface" />
      <g v-for="entry in entries" :key="entry.sector.id" :transform="`translate(${entry.x} ${entry.y})`">
        <image
          v-if="entry.icon"
          :href="entry.icon"
          :class="{ 'slk-theme-icon--light': entry.darkIcon }"
          x="-11"
          y="-20"
          width="22"
          height="22"
        />
        <foreignObject v-if="entry.darkIcon" x="-11" y="-20" width="22" height="22" class="slk-theme-icon--dark">
          <div
            class="slk-sector-icon--themed h-full w-full"
            :style="{ '--sector-icon': `url(${entry.darkIcon})` }"
          ></div>
        </foreignObject>
        <text
          v-for="(line, index) in entry.lines"
          :key="index"
          :y="(entry.icon || entry.darkIcon ? 12 : 0) + index * 10"
          text-anchor="middle"
          class="fill-current font-heading text-[9px]"
        >
          {{ line }}
        </text>
      </g>
    </svg>
  </div>
</template>

<script setup lang="ts">
import type { MeasureSector } from "~/shared/contracts/sectors";

const props = defineProps<{ sectors: MeasureSector[] }>();
const { sectorIcon, sectorLabel } = useSectorPresentation();

const entries = computed(() =>
  props.sectors.map((sector, index, list) => {
    const angle = ((index + 0.5) / list.length) * 2 * Math.PI - Math.PI / 2;
    const lines: string[] = [];
    for (const word of sectorLabel(sector).split(/\s+/)) {
      const previous = lines.at(-1);
      if (previous && previous.length + word.length < 21) lines[lines.length - 1] = `${previous} ${word}`;
      else lines.push(word);
    }
    return {
      sector,
      icon: sectorIcon(sector),
      darkIcon: sector.icon_dark ? sectorIcon(sector, true) : undefined,
      lines: lines.slice(0, 3),
      x: 160 + 123 * Math.cos(angle),
      y: 160 + 123 * Math.sin(angle),
    };
  }),
);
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
