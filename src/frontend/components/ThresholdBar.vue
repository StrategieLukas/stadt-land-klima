<template>
  <div class="select-none">
    <!-- Zone bar with marker -->
    <div class="relative">
      <!-- Gradient zones -->
      <div class="flex h-2.5 overflow-hidden rounded-full">
        <div
          v-for="zone in zones"
          :key="zone.color"
          :style="{ width: zone.width + '%', backgroundColor: ZONE_COLORS[zone.color] }"
          class="shrink-0"
        />
      </div>

      <!-- Value marker -->
      <div v-if="markerPct !== null" class="absolute top-0 -translate-x-1/2" :style="{ left: markerPct + '%' }">
        <!-- Triangle pointing down, sitting on the bar -->
        <div class="slk-threshold-marker -mt-1.5 h-0 w-0" />
      </div>
    </div>

    <!-- Threshold labels below the bar -->
    <div class="relative mt-0.5 h-4">
      <span
        v-for="label in thresholdLabels"
        :key="label.pos"
        class="absolute -translate-x-1/2 text-[9px] leading-none text-gray-400"
        :style="{ left: label.pos + '%' }"
      >
        {{ label.text }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { SCORE_COLORS, thresholdZones } from "~/shared/thresholds";

const props = defineProps<{
  thresholds: Record<string, number>;
  value: number | null;
  unit?: string | undefined;
  isPercentage?: boolean | undefined;
}>();

const ZONE_COLORS = SCORE_COLORS;

// Normalize thresholds: if is_percentage and all values ≤ 1, treat as ratio scale → multiply by 100
const normalizedThresholds = computed(() => {
  const t = props.thresholds ?? {};
  const vals = Object.values(t).filter((x) => typeof x === "number" && x > 0);
  const isRatioScale = props.isPercentage && vals.length > 0 && Math.max(...vals) <= 1;
  const scale = isRatioScale ? 100 : 1;
  return {
    orange: t.orange != null ? t.orange * scale : null,
    yellow: t.yellow != null ? t.yellow * scale : null,
    lightgreen: t.lightgreen != null ? t.lightgreen * scale : null,
    darkgreen: t.darkgreen != null ? t.darkgreen * scale : null,
  };
});

const normalizedValue = computed(() => {
  if (props.value === null || props.value === undefined) return null;
  const t = props.thresholds ?? {};
  const vals = Object.values(t).filter((x) => typeof x === "number" && x > 0);
  const isRatioScale = props.isPercentage && vals.length > 0 && Math.max(...vals) <= 1;
  return isRatioScale ? props.value * 100 : props.value;
});

const axisMax = computed(() => {
  const nt = normalizedThresholds.value;
  const highest = Math.max(0, ...Object.values(nt).filter((value): value is number => value !== null));
  return Math.max(highest * 1.4, normalizedValue.value ?? 0, 1);
});

// Build ordered zones from threshold breakpoints
const zones = computed(() =>
  thresholdZones(
    Object.fromEntries(
      Object.entries(normalizedThresholds.value).filter((entry): entry is [string, number] => entry[1] !== null),
    ),
    axisMax.value,
  ),
);

const markerPct = computed(() => {
  const v = normalizedValue.value;
  if (v === null) return null;
  return Math.min(Math.max((v / axisMax.value) * 100, 0), 100);
});

const thresholdLabels = computed(() => {
  const nt = normalizedThresholds.value;
  const max = axisMax.value;
  return (["orange", "yellow", "lightgreen", "darkgreen"] as const)
    .filter((k) => nt[k] != null)
    .map((k) => ({
      pos: Math.min((nt[k]! / max) * 100, 99),
      text: nt[k]!.toLocaleString("de-DE", { maximumFractionDigits: 1 }),
    }));
});
</script>

<style>
.slk-threshold-marker {
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-top: 6px solid #1f2937;
}

html[data-theme="staedteChallengeDark"] .slk-threshold-marker {
  border-top-color: var(--slk-text-strong);
}
</style>
