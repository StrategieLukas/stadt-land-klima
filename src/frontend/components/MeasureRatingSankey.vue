<template>
  <div class="my-8 border-t-4 border-gray-200 pt-6">
    <h2 class="mb-1 font-heading text-h2 font-bold text-gray">{{ $t("measure_rating.history.title") }}</h2>
    <p class="mb-4 text-sm text-gray-500">
      {{ $t("measure_rating.history.description") }}
    </p>

    <p v-if="failed" role="alert">
      {{ $t("generic.error_try_again") }}
      <button type="button" class="underline" @click="retry++">{{ $t("data.dashboard.retry") }}</button>
    </p>
    <div v-else-if="!history" class="py-8 text-center text-sm text-gray-400">{{ $t("generic.loading") }}</div>
    <div v-else-if="!hasData" class="py-4 text-sm text-gray-500">{{ $t("measure_rating.history.no_data") }}</div>

    <template v-else>
      <!-- Change summary chips (only when 2 versions exist) -->
      <div v-if="twoVersions" class="mb-4 flex flex-wrap gap-2 text-xs">
        <span
          v-if="improvedCount"
          class="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2 py-0.5 font-bold text-green-700"
          >↑ {{ $t("measure_rating.history.change.improved", { ":count": improvedCount }) }}</span
        >
        <span
          v-if="sameCount"
          class="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 font-bold text-gray-600"
          >→ {{ $t("measure_rating.history.change.same", { ":count": sameCount }) }}</span
        >
        <span
          v-if="degradedCount"
          class="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-bold text-red-700"
          >↓ {{ $t("measure_rating.history.change.degraded", { ":count": degradedCount }) }}</span
        >
        <span
          v-if="onlySingleCount"
          class="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 font-bold text-gray-400"
          >{{ $t("measure_rating.history.change.single_catalog", { ":count": onlySingleCount }) }}</span
        >
      </div>

      <!-- Alluvial SVG -->
      <div class="overflow-x-auto">
        <svg
          :viewBox="`0 0 ${SVG_W} ${svgH}`"
          :style="{ width: '100%', maxWidth: SVG_W + 'px', height: 'auto' }"
          class="block select-none"
          @mouseleave="hoveredKey = null"
        >
          <!-- Ribbons drawn first (behind node rects) -->
          <path
            v-for="r in ribbons"
            :key="r.key"
            :d="r.path"
            :fill="r.changeColor"
            :opacity="hoveredKey ? (hoveredKey === r.key ? 0.9 : 0.07) : 0.42"
            class="cursor-pointer"
            style="transition: opacity 0.08s ease"
            @mouseenter="hoveredKey = r.key"
            @click="navigateToMuni(r)"
          />

          <!-- Left node rects -->
          <g v-for="n in leftNodes" :key="`ln-${n.key}`" class="cursor-pointer" @click="toggleNode('left', n.key)">
            <rect
              :x="LEFT_X"
              :y="n.y1"
              :width="NODE_W"
              :height="n.h"
              :fill="n.color"
              rx="2"
              :opacity="selectedNode && !(selectedNode.side === 'left' && selectedNode.ratingKey === n.key) ? 0.4 : 1"
              style="transition: opacity 0.1s ease"
            />
            <text
              :x="LEFT_X - 7"
              :y="n.y1 + n.h / 2"
              text-anchor="end"
              dominant-baseline="middle"
              style="font-size: 10px; font-weight: 600"
              :fill="n.color"
              :opacity="selectedNode && !(selectedNode.side === 'left' && selectedNode.ratingKey === n.key) ? 0.4 : 1"
            >
              {{ n.shortLabel }} ({{ n.count }})
            </text>
          </g>

          <!-- Right node rects -->
          <g v-for="n in rightNodes" :key="`rn-${n.key}`" class="cursor-pointer" @click="toggleNode('right', n.key)">
            <rect
              :x="RIGHT_X"
              :y="n.y1"
              :width="NODE_W"
              :height="n.h"
              :fill="n.color"
              rx="2"
              :opacity="selectedNode && !(selectedNode.side === 'right' && selectedNode.ratingKey === n.key) ? 0.4 : 1"
              style="transition: opacity 0.1s ease"
            />
            <text
              :x="RIGHT_X + NODE_W + 7"
              :y="n.y1 + n.h / 2"
              dominant-baseline="middle"
              style="font-size: 10px; font-weight: 600"
              :fill="n.color"
              :opacity="selectedNode && !(selectedNode.side === 'right' && selectedNode.ratingKey === n.key) ? 0.4 : 1"
            >
              {{ n.shortLabel }} ({{ n.count }})
            </text>
          </g>

          <!-- Version header labels -->
          <text
            v-if="leftVersion"
            :x="LEFT_X + NODE_W / 2"
            :y="14"
            text-anchor="middle"
            style="font-size: 12px; font-weight: 700"
            fill="#6b7280"
          >
            {{ leftVersion.catalog_version.name }}
          </text>
          <text
            v-if="twoVersions && rightVersion"
            :x="RIGHT_X + NODE_W / 2"
            :y="14"
            text-anchor="middle"
            style="font-size: 12px; font-weight: 700"
            fill="#6b7280"
          >
            {{ rightVersion.catalog_version.name }}
          </text>
        </svg>
      </div>

      <!-- Hover info bar -->
      <div class="mt-2 flex min-h-10 items-center">
        <Transition name="fade-info">
          <div v-if="hoveredMuniData" class="flex flex-wrap items-center gap-2 text-sm">
            <NuxtLink
              v-if="hoveredMuniData.slug"
              :to="muniLink(hoveredMuniData, 'right')"
              class="font-semibold text-gray-800 hover:underline"
              >{{ hoveredMuniData.name }}</NuxtLink
            >
            <span v-else class="font-semibold text-gray-700">{{ hoveredMuniData.name }}</span>
            <template v-if="twoVersions && hoveredMuniData.leftRating !== null && hoveredMuniData.rightRating !== null">
              <span class="text-gray-300 select-none">|</span>
              <span
                class="slk-rating-chip rounded-sm px-1.5 py-0.5 text-xs font-bold text-white"
                :style="{
                  backgroundColor: ratingColorMap[hoveredMuniData.leftRating] || '#999',
                  color: ratingChipTextColor(hoveredMuniData.leftRating),
                }"
                >{{ leftVersion?.catalog_version.name }}: {{ ratingLabelMap[hoveredMuniData.leftRating] }}</span
              >
              <span class="font-bold" :style="{ color: hoveredMuniData.changeColor }">{{
                changeArrow(hoveredMuniData)
              }}</span>
              <span
                class="slk-rating-chip rounded-sm px-1.5 py-0.5 text-xs font-bold text-white"
                :style="{
                  backgroundColor: ratingColorMap[hoveredMuniData.rightRating] || '#999',
                  color: ratingChipTextColor(hoveredMuniData.rightRating),
                }"
                >{{ rightVersion?.catalog_version.name }}: {{ ratingLabelMap[hoveredMuniData.rightRating] }}</span
              >
            </template>
            <template v-else-if="hoveredMuniData.leftRating !== null">
              <span class="text-gray-300 select-none">|</span>
              <span
                class="slk-rating-chip rounded-sm px-1.5 py-0.5 text-xs font-bold text-white"
                :style="{
                  backgroundColor: ratingColorMap[hoveredMuniData.leftRating] || '#999',
                  color: ratingChipTextColor(hoveredMuniData.leftRating),
                }"
                >{{ ratingLabelMap[hoveredMuniData.leftRating] }}</span
              >
            </template>
          </div>
          <p v-else class="text-xs text-gray-400 italic">{{ $t("measure_rating.history.hover_hint") }}</p>
        </Transition>
      </div>

      <!-- Color legend -->
      <div v-if="twoVersions" class="mt-3 flex flex-wrap gap-4 text-xs text-gray-500">
        <span class="flex items-center gap-1.5"
          ><span class="inline-block h-2 w-8 rounded-sm" style="background: #4caf50; opacity: 0.7" />
          {{ $t("measure_rating.history.legend.improved") }}</span
        >
        <span class="flex items-center gap-1.5"
          ><span class="inline-block h-2 w-8 rounded-sm" style="background: #9e9e9e; opacity: 0.7" />
          {{ $t("measure_rating.history.legend.same") }}</span
        >
        <span class="flex items-center gap-1.5"
          ><span class="inline-block h-2 w-8 rounded-sm" style="background: #f44336; opacity: 0.7" />
          {{ $t("measure_rating.history.legend.degraded") }}</span
        >
        <span class="flex items-center gap-1.5"
          ><span class="inline-block h-2 w-8 rounded-sm" style="background: #90a4ae; opacity: 0.7" />
          {{ $t("measure_rating.history.legend.not_comparable") }}</span
        >
      </div>

      <!-- Selected-node municipality chips -->
      <Transition name="fade-info">
        <div v-if="selectedNode" class="mt-4 border-t border-gray-200 pt-4">
          <div class="mb-2 flex items-center gap-2">
            <span
              class="inline-block h-3 w-3 shrink-0 rounded-xs"
              :style="{ backgroundColor: RATING_CFG[selectedNode.ratingKey].color }"
            />
            <span class="text-sm font-semibold" :style="{ color: RATING_CFG[selectedNode.ratingKey].color }">
              {{ RATING_CFG[selectedNode.ratingKey].shortLabel }}
            </span>
            <span class="text-xs text-gray-400"
              >({{ $t("measure_catalog.singular") }}:
              {{
                selectedNode.side === "left" ? leftVersion?.catalog_version.name : rightVersion?.catalog_version.name
              }})</span
            >
            <button class="ml-auto text-sm leading-none text-gray-400 hover:text-gray-600" @click="selectedNode = null">
              ✕
            </button>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <NuxtLink
              v-for="m in selectedNodeMunis"
              :key="m.key"
              :to="muniLink(m, selectedNode.side)"
              class="slk-rating-chip inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium text-white transition-opacity hover:opacity-80"
              :style="{
                backgroundColor: RATING_CFG[selectedNode.ratingKey].color,
                color: ratingChipTextColor(selectedNode.ratingKey),
              }"
              >{{ m.name }}</NuxtLink
            >
          </div>
        </div>
      </Transition>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { MeasureComparison } from "~/shared/contracts/municipality";
import {
  historyVersions,
  measureHistoryRows,
  type MeasureVersion,
  type SankeyMunicipality,
} from "~/shared/measureHistory";
import { ref, shallowRef, computed, watch } from "vue";
const fetchContent = useContentFetch();

const props = defineProps<{
  current: (MeasureComparison & { measureId: string }) | null;
  measureVersions: MeasureVersion[];
}>();

const { $t } = useNuxtApp();
const router = useRouter();

// ── Layout constants ──────────────────────────────────────────────────────────
const SVG_W = 560;
const LEFT_X = 148; // left node rect x
const NODE_W = 12;
const RIGHT_X = 382; // right node rect x
const MID_X = Math.round((LEFT_X + NODE_W + RIGHT_X) / 2);
const PAD_TOP = 28; // space at top for version headers
const BUCKET_GAP = 8; // vertical gap between rating buckets

// ── Rating config ─────────────────────────────────────────────────────────────
const RATING_KEYS = ["1", "0.75", "0.5", "0.25", "0", "na", "unrated"] as const;
const RATING_CFG = {
  1: { label: $t("rating.fullfilled"), shortLabel: $t("rating.fullfilled"), color: "#1da64a" },
  0.75: { label: $t("rating.well_fullfilled"), shortLabel: $t("rating.well_fullfilled"), color: "#8bc34a" },
  0.5: { label: $t("rating.partially_fullfilled"), shortLabel: $t("rating.partially_fullfilled"), color: "#fdd835" },
  0.25: { label: $t("rating.hardly_fullfilled"), shortLabel: $t("rating.hardly_fullfilled"), color: "#f39200" },
  0: { label: $t("rating.not_fullfilled"), shortLabel: $t("rating.not_fullfilled"), color: "#d32f2f" },
  na: { label: $t("rating.not_applicable"), shortLabel: $t("rating.not_applicable"), color: "#9e9e9e" },
  unrated: {
    label: $t("administrative_areas.not_rated_yet"),
    shortLabel: $t("administrative_areas.not_rated_yet"),
    color: "#b0bec5",
  },
};
const ratingColorMap = Object.fromEntries(Object.entries(RATING_CFG).map(([k, v]) => [k, v.color]));
const ratingLabelMap = Object.fromEntries(Object.entries(RATING_CFG).map(([k, v]) => [k, v.label]));
const ratingIdxMap = Object.fromEntries(RATING_KEYS.map((k, i) => [k, i]));

function ratingChipTextColor(ratingKey: string | null) {
  return ratingKey === "0" ? "#ffffff" : "#000000";
}

// Commit rows and link targets together. A delayed request from an earlier
// selection must never replace the visible chart or change its links.
const history = shallowRef<{ versions: MeasureVersion[]; rows: SankeyMunicipality[] }>();
const munis = computed(() => history.value?.rows ?? []);
const leftVersion = computed(() => history.value?.versions[0]);
const rightVersion = computed(() => history.value?.versions[1]);
const twoVersions = computed(() => Boolean(rightVersion.value));
const hoveredKey = ref<string | null>(null);
const selectedNode = ref<{ side: "left" | "right"; ratingKey: `${keyof typeof RATING_CFG}` } | null>(null);
const failed = ref(false);
const retry = ref(0);

watch(
  [() => props.measureVersions, () => props.current, retry],
  async ([measures, current], _previous, onCleanup) => {
    failed.value = false;
    if (!current) return;
    const controller = new AbortController();
    const { signal } = controller;
    onCleanup(() => {
      controller.abort();
    });
    const versions = historyVersions(measures, current.measureId);
    try {
      const [left, right] = await Promise.all(
        versions.map(({ id: measureId }) =>
          measureId === current.measureId
            ? Promise.resolve(current)
            : fetchContent("/api/public/measure-ratings", {
                query: { measureId, view: "history" },
                signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
                retry: 0,
              }),
        ),
      );
      if (signal.aborted) return;
      history.value = { versions, rows: measureHistoryRows(left, right) };
      hoveredKey.value = null;
      selectedNode.value = null;
    } catch {
      if (!signal.aborted) {
        history.value = undefined;
        failed.value = true;
      }
    }
  },
  { immediate: true },
);

// ── Change helpers ─────────────────────────────────────────────────────────────
function changeType(m: SankeyMunicipality) {
  if (m.leftRating === null || m.rightRating === null) return "single";
  if ((m.leftRating === "na" || m.leftRating === "unrated") && (m.rightRating === "na" || m.rightRating === "unrated"))
    return "same";
  if (m.leftRating === "na" || m.leftRating === "unrated" || m.rightRating === "na" || m.rightRating === "unrated")
    return "na-change";
  const li = ratingIdxMap[m.leftRating] ?? 99;
  const ri = ratingIdxMap[m.rightRating] ?? 99;
  if (ri < li) return "improved";
  if (ri > li) return "degraded";
  return "same";
}
function changeColorOf(m: SankeyMunicipality) {
  switch (changeType(m)) {
    case "improved":
      return "#4caf50";
    case "degraded":
      return "#f44336";
    case "na-change":
      return "#90a4ae";
    case "same":
    case "single":
    default:
      return "#9e9e9e";
  }
}
function changeArrow(m: SankeyMunicipality) {
  const t = changeType(m);
  if (t === "improved") return "↑";
  if (t === "degraded") return "↓";
  return "→";
}

// ── Stats ─────────────────────────────────────────────────────────────────────
const hasData = computed(() => munis.value.length > 0);
const improvedCount = computed(() => munis.value.filter((m) => changeType(m) === "improved").length);
const sameCount = computed(() => munis.value.filter((m) => changeType(m) === "same").length);
const degradedCount = computed(() => munis.value.filter((m) => changeType(m) === "degraded").length);
const onlySingleCount = computed(() => munis.value.filter((m) => changeType(m) === "single").length);

// ── Layout computation ────────────────────────────────────────────────────────
const svgLayout = computed(() => {
  if (!hasData.value) return { leftNodes: [], rightNodes: [], ribbons: [] };

  const totalLeft = munis.value.filter((m) => m.leftRating !== null).length;
  const totalRight = munis.value.filter((m) => m.rightRating !== null).length;
  const MU_H = Math.max(3, Math.min(8, 380 / Math.max(totalLeft, totalRight, 1)));

  // Group municipalities into left/right buckets
  const leftBuckets: Record<string, SankeyMunicipality[]> = {};
  const rightBuckets: Record<string, SankeyMunicipality[]> = {};
  for (const m of munis.value) {
    if (m.leftRating !== null) {
      (leftBuckets[m.leftRating] ||= []).push(m);
    }
    if (m.rightRating !== null) {
      (rightBuckets[m.rightRating] ||= []).push(m);
    }
  }

  // Sort within buckets to minimize ribbon crossings
  // Left: sort by destination (right) rating index, then name
  for (const k of RATING_KEYS) {
    leftBuckets[k]?.sort((a, b) => {
      const d = (ratingIdxMap[a.rightRating ?? ""] ?? 99) - (ratingIdxMap[b.rightRating ?? ""] ?? 99);
      return d !== 0 ? d : a.name.localeCompare(b.name, "de");
    });
    // Right: sort by source (left) rating index, then name
    rightBuckets[k]?.sort((a, b) => {
      const d = (ratingIdxMap[a.leftRating ?? ""] ?? 99) - (ratingIdxMap[b.leftRating ?? ""] ?? 99);
      return d !== 0 ? d : a.name.localeCompare(b.name, "de");
    });
  }

  // Compute left bucket y positions + per-municipality y on left side
  let ly = PAD_TOP;
  const leftNodes = [];
  const leftMuniY: Record<string, number> = {};
  for (const k of RATING_KEYS) {
    const bucket = leftBuckets[k] || [];
    if (!bucket.length) continue;
    const h = bucket.length * MU_H;
    leftNodes.push({
      key: k,
      y1: ly,
      h,
      color: RATING_CFG[k].color,
      shortLabel: RATING_CFG[k].shortLabel,
      count: bucket.length,
    });
    bucket.forEach((m, i) => {
      leftMuniY[m.key] = ly + i * MU_H;
    });
    ly += h + BUCKET_GAP;
  }

  // Compute right bucket y positions + per-municipality y on right side
  let ry = PAD_TOP;
  const rightNodes = [];
  const rightMuniY: Record<string, number> = {};
  for (const k of RATING_KEYS) {
    const bucket = rightBuckets[k] || [];
    if (!bucket.length) continue;
    const h = bucket.length * MU_H;
    rightNodes.push({
      key: k,
      y1: ry,
      h,
      color: RATING_CFG[k].color,
      shortLabel: RATING_CFG[k].shortLabel,
      count: bucket.length,
    });
    bucket.forEach((m, i) => {
      rightMuniY[m.key] = ry + i * MU_H;
    });
    ry += h + BUCKET_GAP;
  }

  // Build ribbon paths (only when two versions, and municipality has both ratings)
  const ribbons = [];
  if (twoVersions.value) {
    const lx = LEFT_X + NODE_W;
    const rx = RIGHT_X;
    for (const m of munis.value) {
      if (m.leftRating === null || m.rightRating === null) continue;
      const lY1 = leftMuniY[m.key];
      const rY1 = rightMuniY[m.key];
      if (lY1 === undefined || rY1 === undefined) continue;
      const lY2 = lY1 + MU_H;
      const rY2 = rY1 + MU_H;
      const path = [
        `M ${lx} ${lY1}`,
        `C ${MID_X} ${lY1} ${MID_X} ${rY1} ${rx} ${rY1}`,
        `L ${rx} ${rY2}`,
        `C ${MID_X} ${rY2} ${MID_X} ${lY2} ${lx} ${lY2}`,
        "Z",
      ].join(" ");
      ribbons.push({ ...m, path, changeColor: changeColorOf(m) });
    }
  }

  return { leftNodes, rightNodes, ribbons };
});

const leftNodes = computed(() => svgLayout.value.leftNodes);
const rightNodes = computed(() => svgLayout.value.rightNodes);
const ribbons = computed(() => svgLayout.value.ribbons);

const svgH = computed(() => {
  const all = [...leftNodes.value, ...rightNodes.value].map((n) => n.y1 + n.h);
  return all.length ? Math.max(...all) + 20 : 100;
});

// ── Interaction ───────────────────────────────────────────────────────────────
const hoveredMuniData = computed(() => {
  if (!hoveredKey.value) return null;
  const m = munis.value.find((m) => m.key === hoveredKey.value);
  return m ? { ...m, changeColor: changeColorOf(m) } : null;
});

// ── Node interaction ─────────────────────────────────────────────────────────
function toggleNode(side: "left" | "right", ratingKey: `${keyof typeof RATING_CFG}`) {
  if (selectedNode.value?.side === side && selectedNode.value?.ratingKey === ratingKey) {
    selectedNode.value = null;
  } else {
    selectedNode.value = { side, ratingKey };
  }
}

const selectedNodeMunis = computed(() => {
  if (!selectedNode.value) return [];
  const { side, ratingKey } = selectedNode.value;
  return munis.value
    .filter((m) => (side === "left" ? m.leftRating : m.rightRating) === ratingKey)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
});

function muniLink(m: SankeyMunicipality, side: "left" | "right") {
  const version = side === "left" ? leftVersion.value : rightVersion.value;
  const vParam = version ? `?v=${encodeURIComponent(version.catalog_version.name)}` : "";
  const hash = version?.measure_id ? `#measure-${encodeURIComponent(version.measure_id)}` : "";
  return `/municipalities/${m.slug}${vParam}${hash}`;
}

function navigateToMuni(ribbon: SankeyMunicipality) {
  if (ribbon.slug) void router.push(muniLink(ribbon, "right"));
}
</script>

<style scoped>
.fade-info-enter-active,
.fade-info-leave-active {
  transition: opacity 0.12s ease;
}
.fade-info-enter-from,
.fade-info-leave-to {
  opacity: 0;
}
</style>
