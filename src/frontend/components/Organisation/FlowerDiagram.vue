<template>
  <svg
    ref="svgRef"
    :viewBox="`0 0 ${FLOWER.size} ${FLOWER.size}`"
    class="org-flower block h-auto w-full select-none"
    xmlns="http://www.w3.org/2000/svg"
    role="group"
    :aria-label="$t('organisation.diagram.aria_label')"
  >
    <!-- Inner ring: one section per Team category -->
    <g
      v-for="section in layout.categories"
      :id="sectionDomId(`category:${section.key}`)"
      :key="`category-${section.key}`"
      class="org-flower-section org-flower-section--category"
      role="button"
      :tabindex="tabStop === `category:${section.key}` ? 0 : -1"
      :aria-pressed="active === `category:${section.key}`"
      :aria-label="categoryByKey.get(section.key)?.label"
      @click="emit('select', 'category', section.key)"
      @focus="focused = `category:${section.key}`"
      @keydown="onKeydown($event, `category:${section.key}`)"
    >
      <path :d="section.path" class="org-flower-fill" :fill="categoryColor(section.key)" />
      <path :d="section.path" class="org-flower-edge" />
      <OrganisationFlowerLabel
        :label="section.label"
        :color="readableLabelColor(categoryColor(section.key))"
        class="org-flower-category-label"
      />
    </g>

    <!-- Outer ring: one section per Team; the Lokalteams section is a link to the municipality map -->
    <template v-for="section in layout.teams" :key="`team-${section.key}`">
      <a
        v-if="section.map"
        :id="sectionDomId(`team:${section.key}`)"
        :href="MAP_ROUTE"
        class="org-flower-section org-flower-section--map"
        :tabindex="tabStop === `team:${section.key}` ? 0 : -1"
        :aria-label="`${teamByKey.get(section.key)?.label}: ${$t('organisation.map_link')}`"
        @click.prevent="navigateTo(MAP_ROUTE)"
        @focus="focused = `team:${section.key}`"
        @keydown="onKeydown($event, `team:${section.key}`, true)"
      >
        <path :d="section.path" class="org-flower-fill" :style="{ fill: teamTint(section.key) }" />
        <path :d="section.path" class="org-flower-edge" />
        <g
          class="org-flower-map"
          :transform="`translate(${section.map.x} ${section.map.y}) scale(${section.map.scale}) translate(${-GERMANY_MAP_WIDTH / 2} ${-GERMANY_MAP_HEIGHT / 2})`"
          aria-hidden="true"
        >
          <path v-for="(d, index) in germanyStatePaths" :key="index" :d="d" :stroke-width="MAP_STROKE" />
          <circle
            v-for="(position, index) in localteamDots"
            :key="`localteam-${index}`"
            :cx="position[0]"
            :cy="position[1]"
            :r="LOCALTEAM_DOT_RADIUS"
            class="org-flower-localteam"
          />
        </g>
      </a>
      <g
        v-else
        :id="sectionDomId(`team:${section.key}`)"
        class="org-flower-section org-flower-section--team"
        :class="{ 'org-flower-section--completed': teamByKey.get(section.key)?.completed }"
        role="button"
        :tabindex="tabStop === `team:${section.key}` ? 0 : -1"
        :aria-pressed="active === `team:${section.key}`"
        :aria-label="teamByKey.get(section.key)?.label"
        @click="emit('select', 'team', section.key)"
        @focus="focused = `team:${section.key}`"
        @keydown="onKeydown($event, `team:${section.key}`)"
      >
        <path :d="section.path" class="org-flower-fill" :style="{ fill: teamTint(section.key) }" />
        <path :d="section.path" class="org-flower-edge" />
        <OrganisationFlowerLabel
          :label="section.label"
          color="var(--slk-text-strong)"
          :icon="teamByKey.get(section.key)?.icon ?? ''"
          class="org-flower-team-label"
        />
      </g>
    </template>

    <!-- Centre with the theme-specific square logo -->
    <g class="org-flower-core" aria-hidden="true">
      <circle :cx="FLOWER.centre" :cy="FLOWER.centre" :r="FLOWER.core" class="org-flower-core-disc" />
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
import { COMPLETED_TEAM_COLOR } from "~/shared/organisationTeams";
import logoLight from "~/assets/images/Stadt-Land-Kima-Logo_quad.png";
import logoDark from "~/assets/images/Stadt-Land-Kima-Logo_quad-dark.png";
import {
  FLOWER,
  FLOWER_NAVIGATION_KEYS,
  flowerNeighbour,
  layoutFlower,
  readableLabelColor,
  type FlowerCategory,
  type FlowerSectionId,
} from "~/shared/organisationFlowerLayout";
import { GERMANY_MAP_HEIGHT, GERMANY_MAP_WIDTH, germanyStatePaths, projectGermany } from "~/utils/germanyStatePaths";

const props = defineProps<{
  categories: FlowerCategory[];
  active: string | null;
  /** Rounded `[longitude, latitude]` per Lokalteam, drawn as dots on the map section. */
  localteamLocations: readonly (readonly [number, number])[];
}>();
const emit = defineEmits<{ select: [kind: "team" | "category", key: string] }>();

const LOGO_SIZE = 150;
const MAP_STROKE = 0.6;
const LOCALTEAM_DOT_RADIUS = 1.1;
const MAP_ROUTE = "/municipalities?view=map";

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
        map: team.map,
        icon: !team.map && Boolean(team.icon),
        weight: team.map ? 1.6 : 1,
      })),
    })),
    { width: GERMANY_MAP_WIDTH, height: GERMANY_MAP_HEIGHT },
  ),
);

// ── Keyboard: one tab stop with roving focus; arrows move between sections ──
const svgRef = ref<SVGSVGElement | null>(null);
const focused = ref<FlowerSectionId | null>(null);
const sectionIds = computed<FlowerSectionId[]>(() => [
  ...layout.value.categories.map((section) => `category:${section.key}` as const),
  ...layout.value.teams.map((section) => `team:${section.key}` as const),
]);
/** The section reached by Tab: the last focused one, else the selection, else the first category. */
const tabStop = computed(() => {
  for (const candidate of [focused.value, props.active]) {
    if (candidate && (sectionIds.value as string[]).includes(candidate)) return candidate;
  }
  return sectionIds.value[0] ?? null;
});

function onKeydown(event: KeyboardEvent, id: FlowerSectionId, link = false) {
  if (!link && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    const separator = id.indexOf(":");
    emit("select", id.slice(0, separator) as "team" | "category", id.slice(separator + 1));
    return;
  }
  if (!(FLOWER_NAVIGATION_KEYS as readonly string[]).includes(event.key)) return;
  event.preventDefault();
  const next = flowerNeighbour(layout.value, id, event.key);
  if (!next) return;
  focused.value = next;
  svgRef.value?.querySelector<SVGElement>(`#${CSS.escape(sectionDomId(next))}`)?.focus();
}

/** DOM id of a section, used to move focus; the diagram is rendered once per page. */
function sectionDomId(id: FlowerSectionId) {
  return `org-section-${id.replace(":", "-")}`;
}

const localteamDots = computed(() =>
  props.localteamLocations
    .map(([lon, lat]) => projectGermany(lon, lat))
    .filter(([x, y]) => x >= 0 && x <= GERMANY_MAP_WIDTH && y >= 0 && y <= GERMANY_MAP_HEIGHT),
);

function categoryColor(key: string) {
  return categoryByKey.value.get(key)?.color ?? COMPLETED_TEAM_COLOR;
}

/** Team sections are theme-aware tints of their category colour, so the saturated inner ring and
 *  the centre stay the visual anchor. */
function teamTint(key: string) {
  const team = teamByKey.value.get(key);
  const color = team?.color ?? COMPLETED_TEAM_COLOR;
  return `color-mix(in srgb, ${color} var(--org-team-tint), var(--slk-surface))`;
}
</script>

<style>
.org-flower {
  --org-team-tint: 28%;
  --org-map-fill: #ffffff;
  --org-map-stroke: #3f8342;
  --org-localteam: #707070;
  overflow: visible;
}

html[data-theme="staedteChallengeDark"] .org-flower {
  --org-team-tint: 35%;
  --org-map-fill: color-mix(in srgb, #ffffff 22%, var(--slk-surface));
  --org-map-stroke: #8fae3c;
  --org-localteam: #c4c4c4;
}

.org-flower-section {
  cursor: pointer;
  outline: none;
}

.org-flower-fill {
  transition: filter 150ms ease;
}

.org-flower-section:hover .org-flower-fill,
.org-flower-section[aria-pressed="true"] .org-flower-fill {
  filter: brightness(0.92);
}

.org-flower-edge {
  fill: none;
  stroke: none;
  pointer-events: none;
}

/* The active section keeps the organisation chart's dashed selection ring. */
.org-flower-section[aria-pressed="true"] .org-flower-edge {
  stroke: var(--slk-text-strong);
  stroke-width: 3;
  stroke-dasharray: 8 5;
}

.org-flower-section:focus-visible .org-flower-edge {
  stroke: var(--slk-text-strong);
  stroke-width: 4;
  stroke-dasharray: none;
}

.org-flower-category-label,
.org-flower-team-label {
  font-family: RobotoCondensed, Inter, sans-serif;
  font-weight: 700;
  pointer-events: none;
}

.org-flower-section--completed .org-flower-team-label {
  font-weight: 600;
}

.org-flower-map path {
  fill: var(--org-map-fill);
  stroke: var(--org-map-stroke);
  stroke-linejoin: round;
  pointer-events: none;
}

.org-flower-localteam {
  fill: var(--org-localteam);
  pointer-events: none;
}

.org-flower-core-disc {
  fill: var(--slk-surface);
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
  .org-flower-fill {
    transition: none;
  }
}
</style>
