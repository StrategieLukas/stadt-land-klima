<template>
  <div class="organisation-page w-full py-8 pb-16">
    <header class="mb-10">
      <h1 class="mb-4 font-heading text-4xl font-black text-gray sm:text-6xl">
        {{ $t("organisation.title") }}
      </h1>
      <p class="max-w-3xl text-lg leading-relaxed text-gray">
        {{ $t("organisation.teams.description") }}
      </p>
    </header>

    <h2 class="mb-3 font-heading text-3xl font-bold text-gray">
      {{ $t("organisation.teams.title") }}
    </h2>
    <p v-if="showDiagram" class="mb-8 text-sm text-gray italic">{{ $t("organisation.teams.diagram_hint") }}</p>

    <div v-if="teamError" role="alert" class="mb-4 space-y-3">
      <p>{{ $t("organisation.teams.load_error") }}</p>
      <CanonicalButton
        type="button"
        :label="$t('organisation.teams.retry')"
        icon-slug="mdi:refresh"
        color="dark"
        :on-click="retryTeams"
      />
    </div>
    <p v-else-if="!teams.length && teamStatus === 'success'">{{ $t("organisation.teams.empty") }}</p>
    <div v-if="teams.length" class="flex flex-col items-start gap-8 lg:flex-row">
      <div ref="diagramRef" class="org-diagram-column shrink-0" data-testid="organisation-flower">
        <OrganisationFlowerDiagram
          v-if="showDiagram"
          :categories="diagramCategories"
          :active="active"
          :localteam-locations="localteamLocations ?? []"
          @select="select"
        />

        <!-- Keep the index available on large screens too when individual diagram labels would overlap. -->
        <nav
          class="mt-6 flex flex-col gap-4"
          :class="{ 'sm:hidden': showDiagram }"
          :aria-label="$t('organisation.team_index')"
        >
          <div v-for="category in indexCategories" :key="category.key">
            <button
              type="button"
              class="mb-2 rounded-sm font-heading text-base font-bold text-(--slk-text-strong) focus-visible:outline-2 focus-visible:outline-offset-2"
              :aria-pressed="active === `category:${category.key}`"
              @click="select('category', category.key)"
            >
              {{ category.label }}
            </button>
            <ul v-if="category.teams.length" class="flex flex-wrap gap-2">
              <li v-for="team in category.teams" :key="team.key">
                <button
                  type="button"
                  class="slk-filter-pill rounded-full border"
                  :class="{ 'slk-filter-pill--active': active === `team:${team.key}` }"
                  :aria-pressed="active === `team:${team.key}`"
                  @click="select('team', team.key)"
                >
                  {{ team.label }}
                </button>
              </li>
            </ul>
          </div>
        </nav>
      </div>

      <!-- The panel takes its natural height and never scrolls or clips internally. The stable page
           scrollbar gutter (main.css) keeps the diagram width steady when its height changes. -->
      <div class="org-detail-panel">
        <OrganisationTeamDetailPanel
          v-if="activeTeam || activeCategory"
          :team="activeTeam"
          :category="activeCategory"
          :members="regularMembers"
          @select-team="(key) => select('team', key)"
          @select-member="(id) => scrollToMember(id, activeTeam?.color ?? memberColor(id))"
        />
        <div
          v-else
          class="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-(--slk-border) text-center text-(--slk-text-muted)"
          :style="placeholderStyle"
        >
          <svg class="h-10 w-10 opacity-25" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="1.5"
              d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
            />
          </svg>
          <p class="text-sm font-medium">{{ $t("organisation.select_group") }}</p>
        </div>
      </div>
    </div>

    <!-- ── All members ─────────────────────────────────────────────────────── -->
    <section v-if="allMembers.length" class="mt-12">
      <h2 class="mb-6 font-heading text-3xl font-bold text-gray">
        {{ $t("organisation.all_members") }}
      </h2>

      <template v-if="activeTeam && teamMembers.length">
        <div class="mb-6 grid grid-cols-1 gap-6 xs:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          <OrganisationMemberCard
            v-for="member in teamMembers"
            :key="`active-${member.id}`"
            :member="member"
            :teams="memberTeams(member.id)"
            :highlight-color="activeTeam.color"
          />
        </div>
        <hr class="mb-6 border-(--slk-border)" />
      </template>

      <div class="grid grid-cols-1 gap-6 xs:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        <OrganisationMemberCard
          v-for="member in otherMembers"
          :key="`other-${member.id}`"
          :member="member"
          :teams="memberTeams(member.id)"
        />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { staticSearchMessages } from "~/shared/staticSearchMessages";
import type { TeamMember } from "~/shared/contracts/content";
import type { FlowerCategory } from "~/shared/organisationFlowerLayout";
import { organisationTeamIcon } from "~/shared/organisationTeamIcons";
import {
  COMPLETED_TEAM_COLOR,
  ORGANISATION_CATEGORY_COLORS,
  ORGANISATION_CATEGORY_DESCRIPTIONS,
  ORGANISATION_CATEGORY_LABELS,
  ORGANISATION_TEAM_CATEGORIES,
  isOrganisationTeamCategory,
  resolveTeamKey,
  type OrganisationPanelCategory,
  type OrganisationViewTeam,
} from "~/shared/organisationTeams";

const fetchContent = useContentFetch();
const { $t, $translateDynamic } = useNuxtApp();

usePageSeo({ title: $t("organisation") });

const FALLBACK_COLOR = "#16bae7";

// ── Data ──────────────────────────────────────────────────────────────────────
const { data: members } = await useAsyncData("org-members", () => fetchContent("/api/org-members"));
const {
  data: cmsTeams,
  error: teamError,
  status: teamStatus,
  refresh: refreshTeams,
} = await useAsyncData("org-teams", () => fetchContent("/api/public/organisation-teams"));
const { data: localteamLocations } = await useAsyncData("org-localteam-locations", () =>
  fetchContent("/api/public/localteam-locations"),
);

function retryTeams() {
  void refreshTeams().then(() => {
    if (!teamError.value) handleHash(route.hash);
  });
}

// Only localise unchanged seed labels. Authored names, mail groups and translated content take priority.
const germanLabels: Readonly<Record<string, string>> = staticSearchMessages["de-DE"];
function teamLabel(key: string, label: string | null | undefined) {
  const name = label?.trim() || key;
  const message = `organisation.seed.${key}`;
  if (germanLabels[message] !== name) return name;
  const translated = $translateDynamic(message);
  return translated === message ? name : translated;
}

const teams = computed<OrganisationViewTeam[]>(() =>
  (cmsTeams.value ?? []).map((team) => {
    const completed = team.category === "project" && team.status === "completed";
    // Teams take their category colour: the diagram shows four calm colour families instead of a
    // different saturated colour per Team.
    const color = ORGANISATION_CATEGORY_COLORS[team.category];
    return {
      key: team.team_key,
      label: teamLabel(team.team_key, team.label),
      color: completed ? COMPLETED_TEAM_COLOR : color,
      category: team.category,
      completed,
      icon: organisationTeamIcon(team.team_key, team.category),
      map: team.category === "local" && team.team_key === "localteams",
      description: team.description,
      tasks: team.tasks,
      email: team.email ?? "",
      contacts: team.contacts,
      head: team.head,
      deputy: team.deputy,
      memberIds: team.member_ids,
      acceptsJobs: team.accepts_jobs,
      jobs: team.jobs,
    };
  }),
);
const teamByKey = computed(() => new Map(teams.value.map((team) => [team.key, team])));

const byLastName = (a: TeamMember, b: TeamMember) => (a.last_name ?? "").localeCompare(b.last_name ?? "", "de");

// Leaders remain reachable from their avatars even when they are not assigned as ordinary members.
const allMembers = computed(() => {
  const result = new Map((members.value ?? []).map((member) => [member.id, member]));
  for (const team of teams.value) {
    for (const leader of [team.head, team.deputy]) {
      if (leader && !result.has(leader.id)) result.set(leader.id, { ...leader, bio: null, public_email: null });
    }
  }
  return [...result.values()].sort(byLastName);
});

/** The team response is the canonical membership projection. */
function membersOf(team: OrganisationViewTeam) {
  const leaders = new Set([team.head?.id, team.deputy?.id]);
  const ids = new Set(team.memberIds);
  return allMembers.value.filter((member) => !leaders.has(member.id) && ids.has(member.id));
}

const diagramCategories = computed<(FlowerCategory & { key: (typeof ORGANISATION_TEAM_CATEGORIES)[number] })[]>(() =>
  ORGANISATION_TEAM_CATEGORIES.map((category) => ({
    key: category,
    label: $t(ORGANISATION_CATEGORY_LABELS[category]),
    color: ORGANISATION_CATEGORY_COLORS[category],
    teams: teams.value
      .filter((team) => team.category === category)
      .map((team) => ({
        key: team.key,
        label: team.label,
        color: team.color,
        completed: team.completed,
        map: team.map,
        icon: team.icon,
      })),
  })),
);

const showDiagram = computed(() => teams.value.length > 0 && teams.value.length <= 24);
const indexCategories = computed(() =>
  diagramCategories.value.map((category) => ({
    ...category,
    teams: category.teams.filter((team) => !team.map),
  })),
);

// ── Selection ─────────────────────────────────────────────────────────────────
const active = ref<string | null>(null);

/** The Lokalteams map Team has no detail panel of its own: selecting it opens its category. */
function selection(kind: "team" | "category", key: string) {
  const team = kind === "team" ? teamByKey.value.get(key) : undefined;
  return team?.map ? `category:${team.category}` : `${kind}:${key}`;
}

function select(kind: "team" | "category", key: string) {
  const value = selection(kind, key);
  active.value = active.value === value ? null : value;
}

const activeTeam = computed(() => {
  const team = active.value?.startsWith("team:") ? teamByKey.value.get(active.value.slice(5)) : undefined;
  return team && !team.map ? team : null;
});
const activeCategory = computed<OrganisationPanelCategory | null>(() => {
  const key = active.value?.startsWith("category:") ? active.value.slice(9) : null;
  if (!key || !isOrganisationTeamCategory(key)) return null;
  return {
    key,
    label: $t(ORGANISATION_CATEGORY_LABELS[key]),
    description: $t(ORGANISATION_CATEGORY_DESCRIPTIONS[key]),
    color: ORGANISATION_CATEGORY_COLORS[key],
    teams: teams.value.filter((team) => team.category === key && !team.map),
  };
});

const regularMembers = computed(() => (activeTeam.value ? membersOf(activeTeam.value) : []));
const teamMembers = computed(() => {
  const team = activeTeam.value;
  if (!team) return [];
  const ids = new Set([team.head?.id, team.deputy?.id, ...regularMembers.value.map((member) => member.id)]);
  return allMembers.value.filter((member) => ids.has(member.id));
});
const otherMembers = computed(() => {
  const shown = new Set(teamMembers.value.map((member) => member.id));
  return allMembers.value.filter((member) => !shown.has(member.id));
});

/** Teams shown as chips on a member card, including the ones the person leads. */
function memberTeams(id: string) {
  return teams.value
    .filter((team) => team.head?.id === id || team.deputy?.id === id || team.memberIds.includes(id))
    .map(({ key, label, color }) => ({ key, label, color }));
}

function memberColor(id: string) {
  return memberTeams(id)[0]?.color ?? FALLBACK_COLOR;
}

// ── Hash-based navigation (search results and old links) ─────────────────────
const route = useRoute();

function handleHash(hash: string) {
  if (!hash) return;
  if (hash.startsWith("#team-")) {
    let key: string;
    try {
      key = resolveTeamKey(decodeURIComponent(hash.slice("#team-".length)));
    } catch {
      return;
    }
    if (!teamByKey.value.has(key)) return;
    active.value = selection("team", key);
    void nextTick(() =>
      document.getElementById("team-detail-panel")?.scrollIntoView({ behavior: scrollBehavior(), block: "start" }),
    );
  } else if (hash.startsWith("#category-")) {
    active.value = `category:${hash.slice("#category-".length)}`;
  } else if (hash.startsWith("#member-")) {
    const id = hash.slice("#member-".length);
    scrollToMember(id, memberColor(id));
  }
}

watch(() => route.hash, handleHash);

// ── Placeholder height ───────────────────────────────────────────────────────
// Before a selection the empty placeholder matches the diagram height beside it.
const diagramRef = ref<HTMLElement | null>(null);
const diagramHeight = ref(0);
const isLg = ref(false);

let resizeObserver: ResizeObserver | null = null;
let mediaQuery: MediaQueryList | null = null;
const onMediaChange = (event: MediaQueryListEvent) => {
  isLg.value = event.matches;
};

onMounted(() => {
  mediaQuery = window.matchMedia("(min-width: 1024px)");
  isLg.value = mediaQuery.matches;
  mediaQuery.addEventListener("change", onMediaChange);
  resizeObserver = new ResizeObserver(([entry]) => {
    diagramHeight.value = entry?.contentRect.height ?? 0;
  });
  if (diagramRef.value) resizeObserver.observe(diagramRef.value);
  if (route.hash) handleHash(route.hash);
});

watch(diagramRef, (current, previous) => {
  if (previous) resizeObserver?.unobserve(previous);
  if (current) resizeObserver?.observe(current);
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  mediaQuery?.removeEventListener("change", onMediaChange);
});

const placeholderStyle = computed(() =>
  showDiagram.value && isLg.value && diagramHeight.value > 0
    ? { minHeight: `${diagramHeight.value}px` }
    : { minHeight: "220px" },
);

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

function scrollToMember(id: string, color: string) {
  const el = document.getElementById(`member-${id}`);
  if (!el) return;
  el.style.setProperty("--highlight-color-strong", `color-mix(in srgb, ${color} 70%, var(--slk-surface))`);
  el.style.setProperty("--highlight-color-soft", `color-mix(in srgb, ${color} 35%, var(--slk-surface))`);
  el.scrollIntoView({
    behavior: scrollBehavior(),
    block: "center",
  });
  el.classList.remove("member-highlight");
  el.getBoundingClientRect();
  el.classList.add("member-highlight");
  el.addEventListener(
    "animationend",
    () => {
      el.classList.remove("member-highlight");
    },
    { once: true },
  );
}
</script>

<style>
/* Plain CSS (not Tailwind arbitrary values) so the widths survive production builds. */
.org-diagram-column {
  width: 100%;
  margin-left: auto;
  margin-right: auto;
}
@media (min-width: 640px) {
  .org-diagram-column {
    width: 86%;
  }
}
@media (min-width: 768px) {
  .org-diagram-column {
    width: 72%;
  }
}
@media (min-width: 1024px) {
  .org-diagram-column {
    width: 56%;
    margin-left: 0;
    margin-right: 0;
  }
}

.org-detail-panel {
  width: 100%;
}
@media (min-width: 1024px) {
  .org-detail-panel {
    width: 44%;
  }
}

@keyframes memberHighlight {
  0% {
    box-shadow: 0 0 0 0 var(--highlight-color-strong, #16bae7);
  }
  30% {
    box-shadow: 0 0 0 8px var(--highlight-color-soft, #16bae7);
  }
  100% {
    box-shadow: 0 0 0 0 transparent;
  }
}
.member-highlight {
  animation: memberHighlight 1.2s ease-out;
}
/* Without motion, the highlight is a static outline that ends with the same animation event. */
@keyframes memberHighlightStatic {
  0% {
    outline: 3px solid var(--highlight-color-strong, #16bae7);
    outline-offset: 2px;
  }
  100% {
    outline: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .member-highlight {
    animation: memberHighlightStatic 1.2s step-end;
  }
}
</style>
