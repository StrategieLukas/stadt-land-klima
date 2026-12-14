<template>
  <svg
    :viewBox="`0 0 ${FLOWER.size} ${FLOWER.size}`"
    class="org-flower block h-auto w-full select-none"
    xmlns="http://www.w3.org/2000/svg"
    role="group"
    :aria-label="$t('organisation.diagram.aria_label')"
  >
    <defs>
      <filter :id="ids.glow" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="48" />
      </filter>
      <filter :id="ids.depth" x="-25%" y="-25%" width="150%" height="150%">
        <feDropShadow dx="0" dy="5" stdDeviation="8" class="org-flower-shadow" />
      </filter>
      <linearGradient :id="ids.sheen" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.6" />
        <stop offset="0.48" stop-color="#ffffff" stop-opacity="0.12" />
        <stop offset="1" stop-color="#ffffff" stop-opacity="0" />
      </linearGradient>
      <radialGradient :id="ids.core" cx="0.36" cy="0.3" r="0.85">
        <stop offset="0" class="org-flower-core-stop-a" />
        <stop offset="1" class="org-flower-core-stop-b" />
      </radialGradient>
      <path v-for="petal in layout.categories" :id="labelPathId(petal.key)" :key="petal.key" :d="petal.labelPath" />
    </defs>

    <!-- Blurred colour beneath the translucent petals gives the frosted-glass impression. -->
    <g class="org-flower-glow" :filter="`url(#${ids.glow})`" aria-hidden="true">
      <circle
        v-for="petal in layout.categories"
        :key="petal.key"
        :cx="polar(300, petal.mid).x"
        :cy="polar(300, petal.mid).y"
        :r="150"
        :fill="categoryByKey.get(petal.key)?.color"
      />
    </g>

    <g :filter="`url(#${ids.depth})`">
      <!-- Inner ring: one petal per Team category -->
      <g
        v-for="petal in layout.categories"
        :key="`category-${petal.key}`"
        class="org-flower-petal org-flower-petal--category"
        :style="nudge(petal.direction)"
        role="button"
        tabindex="0"
        :aria-pressed="active === `category:${petal.key}`"
        :aria-label="categoryByKey.get(petal.key)?.label"
        @click="emit('select', 'category', petal.key)"
        @keydown.enter.prevent="emit('select', 'category', petal.key)"
        @keydown.space.prevent="emit('select', 'category', petal.key)"
      >
        <path :d="petal.path" class="org-flower-fill" :fill="categoryByKey.get(petal.key)?.color" />
        <path :d="petal.path" class="org-flower-sheen" :fill="`url(#${ids.sheen})`" />
        <path :d="petal.path" class="org-flower-edge" />
        <text class="org-flower-category-label" :font-size="petal.labelFontSize" aria-hidden="true">
          <textPath :href="`#${labelPathId(petal.key)}`" startOffset="50%" text-anchor="middle">
            {{ categoryByKey.get(petal.key)?.label }}
          </textPath>
        </text>
      </g>

      <!-- Outer ring: one petal per Team -->
      <g
        v-for="petal in layout.teams"
        :key="`team-${petal.key}`"
        class="org-flower-petal org-flower-petal--team"
        :class="{ 'org-flower-petal--completed': teamByKey.get(petal.key)?.completed }"
        :style="nudge(petal.direction)"
        role="button"
        tabindex="0"
        :aria-pressed="active === `team:${petal.key}`"
        :aria-label="teamByKey.get(petal.key)?.label"
        @click="emit('select', 'team', petal.key)"
        @keydown.enter.prevent="emit('select', 'team', petal.key)"
        @keydown.space.prevent="emit('select', 'team', petal.key)"
      >
        <path :d="petal.path" class="org-flower-fill" :fill="petalColor(petal.key)" />
        <path :d="petal.path" class="org-flower-sheen" :fill="`url(#${ids.sheen})`" />
        <path :d="petal.path" class="org-flower-edge" />
        <g
          v-if="teamByKey.get(petal.key)?.map"
          class="org-flower-map"
          :transform="`translate(${petal.anchor.x} ${petal.anchor.y}) scale(${MAP_SCALE}) translate(${-GERMANY_MAP_WIDTH / 2} ${-GERMANY_MAP_HEIGHT / 2})`"
          aria-hidden="true"
        >
          <path v-for="(d, index) in germanyStatePaths" :key="index" :d="d" :stroke-width="MAP_STROKE" />
        </g>
        <text
          v-else
          class="org-flower-team-label"
          :transform="`translate(${petal.label.x} ${petal.label.y}) rotate(${petal.label.rotate})`"
          :font-size="petal.label.fontSize"
          text-anchor="middle"
          aria-hidden="true"
        >
          <tspan
            v-for="(line, index) in petal.label.lines"
            :key="index"
            x="0"
            :y="(index - (petal.label.lines.length - 1) / 2) * petal.label.fontSize * 1.1"
            dominant-baseline="central"
          >
            {{ line }}
          </tspan>
        </text>
      </g>
    </g>

    <!-- Member dots: pointer shortcuts to the member cards; keyboard users reach members through the panel. -->
    <g class="org-flower-dots">
      <template v-for="petal in layout.teams" :key="`dots-${petal.key}`">
        <circle
          v-for="dot in petal.dots"
          :key="`${petal.key}-${dot.index}`"
          :cx="dot.x"
          :cy="dot.y"
          :r="FLOWER.dotRadius"
          class="org-flower-dot"
          :fill="petalColor(petal.key)"
          @click="selectMember(petal.key, dot.index)"
        >
          <title>{{ memberAt(petal.key, dot.index)?.name }}</title>
        </circle>
        <text
          v-if="petal.overflow"
          :x="petal.overflow.x"
          :y="petal.overflow.y"
          class="org-flower-overflow"
          text-anchor="middle"
          dominant-baseline="central"
          aria-hidden="true"
        >
          +{{ petal.hiddenMembers }}
        </text>
      </template>
    </g>

    <!-- Glass centre with the theme-specific square logo -->
    <g class="org-flower-core" aria-hidden="true">
      <circle :cx="FLOWER.centre" :cy="FLOWER.centre" :r="FLOWER.core" :fill="`url(#${ids.core})`" />
      <circle :cx="FLOWER.centre" :cy="FLOWER.centre" :r="FLOWER.core" class="org-flower-core-edge" />
      <image
        :href="logoLight"
        class="org-flower-logo org-flower-logo--light"
        :x="FLOWER.centre - LOGO_SIZE / 2"
        :y="FLOWER.centre - LOGO_SIZE / 2"
        :width="LOGO_SIZE"
        :height="LOGO_SIZE"
      />
      <image
        :href="logoDark"
        class="org-flower-logo org-flower-logo--dark"
        :x="FLOWER.centre - LOGO_SIZE / 2"
        :y="FLOWER.centre - LOGO_SIZE / 2"
        :width="LOGO_SIZE"
        :height="LOGO_SIZE"
      />
    </g>
  </svg>
</template>

<script setup lang="ts">
import logoLight from "~/assets/images/Stadt-Land-Kima-Logo_quad.png";
import logoDark from "~/assets/images/Stadt-Land-Kima-Logo_quad-dark.png";
import { FLOWER, layoutFlower, polar, type FlowerCategory } from "~/shared/organisationFlowerLayout";
import { GERMANY_MAP_HEIGHT, GERMANY_MAP_WIDTH, germanyStatePaths } from "~/utils/germanyStatePaths";

const props = defineProps<{ categories: FlowerCategory[]; active: string | null }>();
const emit = defineEmits<{ select: [kind: "team" | "category", key: string]; member: [id: string] }>();

const LOGO_SIZE = 150;
const MAP_SCALE = 1.15;
const MAP_STROKE = 0.7;
const COMPLETED_COLOR = "#9d9d9c";

const uid = useId();
const ids = { glow: `${uid}-glow`, depth: `${uid}-depth`, sheen: `${uid}-sheen`, core: `${uid}-core` };
const labelPathId = (key: string) => `${uid}-label-${key}`;

const categoryByKey = computed(() => new Map(props.categories.map((category) => [category.key, category])));
const teamByKey = computed(
  () => new Map(props.categories.flatMap(({ teams }) => teams.map((team) => [team.key, team]))),
);

const layout = computed(() =>
  layoutFlower(
    props.categories.map((category) => ({
      key: category.key,
      label: category.label,
      teams: category.teams.map((team) => ({
        key: team.key,
        label: team.label,
        memberCount: team.members.length,
        weight: team.map ? 1.6 : 1,
      })),
    })),
  ),
);

function petalColor(key: string) {
  const team = teamByKey.value.get(key);
  return team?.completed ? COMPLETED_COLOR : (team?.color ?? COMPLETED_COLOR);
}

function memberAt(key: string, index: number) {
  return teamByKey.value.get(key)?.members[index] ?? null;
}

function selectMember(key: string, index: number) {
  const member = memberAt(key, index);
  if (member) emit("member", member.id);
}

function nudge(direction: { x: number; y: number }) {
  return { "--org-nudge-x": `${direction.x * 6}px`, "--org-nudge-y": `${direction.y * 6}px` };
}
</script>

<style>
.org-flower {
  --org-fill-opacity: 0.22;
  --org-fill-opacity-strong: 0.36;
  --org-category-opacity: 0.4;
  --org-sheen-opacity: 1;
  --org-edge: rgb(255 255 255 / 0.78);
  --org-label: var(--slk-text-strong);
  --org-label-completed: var(--slk-text-muted);
  --org-glow-opacity: 0.34;
  --org-shadow: rgb(16 24 32 / 0.1);
  --org-core-a: rgb(255 255 255 / 0.95);
  --org-core-b: rgb(255 255 255 / 0.62);
  --org-core-edge: rgb(255 255 255 / 0.9);
  --org-map-fill: rgb(255 255 255 / 0.7);
  --org-map-stroke: #3f8342;
  overflow: visible;
}

html[data-theme="staedteChallengeDark"] .org-flower {
  --org-fill-opacity: 0.28;
  --org-fill-opacity-strong: 0.44;
  --org-category-opacity: 0.46;
  --org-sheen-opacity: 0.3;
  --org-edge: rgb(255 255 255 / 0.16);
  --org-glow-opacity: 0.22;
  --org-shadow: rgb(0 0 0 / 0.38);
  --org-core-a: rgb(42 57 71 / 0.95);
  --org-core-b: rgb(23 33 43 / 0.72);
  --org-core-edge: rgb(255 255 255 / 0.18);
  --org-map-fill: rgb(23 33 43 / 0.55);
  --org-map-stroke: #c4dc4a;
}

.org-flower-glow {
  opacity: var(--org-glow-opacity);
}

.org-flower-shadow {
  flood-color: var(--org-shadow);
  flood-opacity: 1;
}

.org-flower-petal {
  cursor: pointer;
  outline: none;
  transform: translate(0, 0);
  transition: transform 150ms ease;
}

.org-flower-fill {
  fill-opacity: var(--org-fill-opacity);
  transition: fill-opacity 150ms ease;
}

.org-flower-petal--category .org-flower-fill {
  fill-opacity: var(--org-category-opacity);
}

.org-flower-sheen {
  opacity: var(--org-sheen-opacity);
  pointer-events: none;
}

.org-flower-edge {
  fill: none;
  stroke: var(--org-edge);
  stroke-width: 1.5;
  pointer-events: none;
}

.org-flower-petal:hover,
.org-flower-petal:focus-visible,
.org-flower-petal[aria-pressed="true"] {
  transform: translate(var(--org-nudge-x), var(--org-nudge-y));
}

.org-flower-petal:hover .org-flower-fill,
.org-flower-petal:focus-visible .org-flower-fill,
.org-flower-petal[aria-pressed="true"] .org-flower-fill {
  fill-opacity: var(--org-fill-opacity-strong);
}

.org-flower-petal--category:hover .org-flower-fill,
.org-flower-petal--category[aria-pressed="true"] .org-flower-fill {
  fill-opacity: calc(var(--org-category-opacity) + 0.12);
}

/* The active petal keeps the organisation chart's dashed selection ring. */
.org-flower-petal[aria-pressed="true"] .org-flower-edge {
  stroke: var(--slk-text-strong);
  stroke-width: 2.5;
  stroke-dasharray: 8 5;
}

.org-flower-petal:focus-visible .org-flower-edge {
  stroke: var(--slk-text-strong);
  stroke-width: 4;
  stroke-dasharray: none;
}

.org-flower-category-label,
.org-flower-team-label {
  fill: var(--org-label);
  font-family: RobotoCondensed, Inter, sans-serif;
  font-weight: 700;
  pointer-events: none;
}

.org-flower-category-label {
  letter-spacing: 0.02em;
  dominant-baseline: central;
}

.org-flower-petal--completed .org-flower-team-label {
  fill: var(--org-label-completed);
  font-weight: 600;
}

.org-flower-map path {
  fill: var(--org-map-fill);
  stroke: var(--org-map-stroke);
  stroke-linejoin: round;
  pointer-events: none;
}

.org-flower-dot {
  cursor: pointer;
  fill-opacity: 0.85;
  stroke: var(--slk-surface);
  stroke-width: 1;
  transition: fill-opacity 150ms ease;
}

.org-flower-dot:hover {
  fill-opacity: 1;
}

.org-flower-overflow {
  fill: var(--slk-text-muted);
  font-family: RobotoCondensed, Inter, sans-serif;
  font-size: 13px;
  font-weight: 700;
}

.org-flower-core-stop-a {
  stop-color: var(--org-core-a);
}

.org-flower-core-stop-b {
  stop-color: var(--org-core-b);
}

.org-flower-core-edge {
  fill: none;
  stroke: var(--org-core-edge);
  stroke-width: 2;
}

.org-flower-logo--dark {
  display: none;
}

html[data-theme="staedteChallengeDark"] .org-flower-logo--light {
  display: none;
}

html[data-theme="staedteChallengeDark"] .org-flower-logo--dark {
  display: inline;
}

/* Team labels are too small to read on phones; the team index below the diagram replaces them. */
@media (max-width: 639px) {
  .org-flower-team-label {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .org-flower-petal,
  .org-flower-fill,
  .org-flower-dot {
    transition: none;
  }
}
</style>
