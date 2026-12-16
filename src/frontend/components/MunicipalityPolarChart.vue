<template>
  <div v-if="sectors.length" ref="container" class="flex w-full justify-center" data-testid="municipality-polar-chart">
    <div class="relative flex h-96 w-full items-center justify-center">
      <div class="relative flex h-96 w-full cursor-pointer items-center justify-center">
        <div class="z-10 h-58/100 w-58/100">
          <ClientOnly>
            <PolarArea v-if="visible" :data="chartData" :options="chartOptions" />
          </ClientOnly>
        </div>
      </div>
      <div class="absolute h-full w-full items-center justify-center">
        <RingPolar :sectors="sectors" />
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, watch, ref, type PropType } from "vue";
import type { MeasureSector } from "~/shared/contracts/sectors";
import type { SubScores } from "~/types/components/municipality";

/* import resolveConfig from "tailwindcss/resolveConfig";
import tailwindConfig from "../tailwind.config";

const config = resolveConfig(tailwindConfig); */

import type { ChartOptions } from "chart.js";
import { PolarArea } from "vue-chartjs";
import {
  Chart,
  Title,
  Tooltip,
  Legend,
  BarElement,
  CategoryScale,
  LinearScale,
  ArcElement,
  RadialLinearScale,
} from "chart.js";
Chart.register(CategoryScale, LinearScale, RadialLinearScale, BarElement, Title, Tooltip, Legend, ArcElement);
const { sectorLabel } = useSectorPresentation();

function cssColor(name: string, fallback: string) {
  if (typeof window === "undefined") {
    return fallback;
  }

  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

const props = defineProps({
  sectors: { type: Array as PropType<MeasureSector[]>, required: true },
  subScores: {
    type: Object as PropType<SubScores>,
    required: true,
  },
  nameMunicipality: {
    type: String,
    required: true,
  },
});
const container = ref<HTMLElement | null>(null);
const visible = ref(false);
let resizeObserver: ResizeObserver | undefined;
onMounted(() => {
  const update = () => {
    visible.value = !!container.value && container.value.getBoundingClientRect().width > 0;
  };
  resizeObserver = new ResizeObserver(update);
  watch(
    container,
    (current, previous) => {
      if (previous) resizeObserver?.unobserve(previous);
      if (current) resizeObserver?.observe(current);
      update();
    },
    { immediate: true },
  );
  update();
});
onBeforeUnmount(() => resizeObserver?.disconnect());
const subScoresArray = computed(() =>
  props.sectors.map(({ id }) => {
    const score = Number(props.subScores[id] ?? 0);
    return Number.isFinite(score) ? Math.min(100, Math.max(0, Math.round(score * 10) / 10)) : 0;
  }),
);
const colorsArray = computed(() => createColorArray(subScoresArray.value));
const subScoresArrayScaled = computed(() => scaleToArea(subScoresArray.value));
const chartData = computed(() => ({
  labels: props.sectors.map(sectorLabel),
  datasets: [
    {
      label: props.nameMunicipality,
      data: subScoresArrayScaled.value,
      backgroundColor: colorsArray.value,
      borderWidth: 0,
    },
  ],
}));
const chartOptions: ChartOptions<"polarArea"> = {
  responsive: true,
  maintainAspectRatio: false,
  animation: { animateScale: false },
  onClick: (_event, elements) => {
    const index = elements[0]?.index;
    const sector = index === undefined ? undefined : props.sectors[index];
    if (sector) window.location.hash = `sector-${sector.slug}`;
  },
  plugins: {
    legend: {
      display: false,
    },
    tooltip: {
      callbacks: {
        label: function (context) {
          const label = `${subScoresArray.value[context.dataIndex] ?? 0}%`;
          return label;
        },
      },
    },
  },
  scales: {
    r: {
      type: "radialLinear",
      grid: {
        display: false,
        // Keep the radial sector dividers visible over the opaque fills.
        z: 1,
      },
      min: 0,
      max: 100,
      startAngle: 0,
      angleLines: {
        display: true,
        color: cssColor("--color-solid-gray-60", "#969696"),
        lineWidth: 1,
      },

      ticks: {
        display: false,
        stepSize: 20,
        z: 2,
      },
    },
  },
};

function scaleToArea(scoresArray: number[]) {
  return scoresArray.map((value) => Math.sqrt(value / 100) * 100);
}
function createColorArray(subScoresArray: number[]) {
  const tempColorsArray: string[] = [];
  subScoresArray.forEach(function (score, _index) {
    if (score < 20) {
      tempColorsArray.push("#D9000D");
    } else if (score < 40) {
      tempColorsArray.push("#F27C00");
    } else if (score < 60) {
      tempColorsArray.push("#FFD400");
    } else if (score < 80) {
      tempColorsArray.push("#AFCA0B");
    } else {
      tempColorsArray.push("#1DA64A");
    }
  });
  return tempColorsArray;
}
</script>
<style scoped></style>
