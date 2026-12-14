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
    <p class="mb-8 text-sm text-gray italic">{{ $t("organisation.teams.diagram_hint") }}</p>

    <div class="flex flex-col items-start gap-8 lg:flex-row">
      <div ref="diagramRef" class="org-diagram-column shrink-0" data-testid="organisation-flower">
        <OrganisationFlowerDiagram
          :categories="diagramCategories"
          :active="active"
          @select="select"
          @member="(id) => scrollToMember(id, memberColor(id))"
        />

        <!-- Phones hide the small petal labels; this index offers the same selection with readable targets. -->
        <nav class="mt-6 flex flex-col gap-4 sm:hidden" :aria-label="$t('organisation.team_index')">
          <div v-for="category in diagramCategories" :key="category.key">
            <button
              type="button"
              class="mb-2 rounded-sm font-heading text-base font-bold text-(--slk-text-strong) focus-visible:outline-2 focus-visible:outline-offset-2"
              :aria-pressed="active === `category:${category.key}`"
              @click="select('category', category.key)"
            >
              {{ category.label }}
            </button>
            <ul class="flex flex-wrap gap-2">
              <li v-for="team in category.teams" :key="team.key">
                <button
                  type="button"
                  class="slk-filter-pill inline-flex items-center gap-2 rounded-full border"
                  :class="{ 'slk-filter-pill--active': active === `team:${team.key}` }"
                  :aria-pressed="active === `team:${team.key}`"
                  @click="select('team', team.key)"
                >
                  <span
                    class="h-2.5 w-2.5 shrink-0 rounded-full"
                    :style="{ background: team.color }"
                    aria-hidden="true"
                  />
                  {{ team.label }}
                </button>
              </li>
            </ul>
          </div>
        </nav>
      </div>

      <!-- panelStyle pins max-height to the diagram height (tracked by ResizeObserver) so the row height
           never changes while switching Teams: no scrollbar jitter on the page. -->
      <div class="org-detail-panel" :class="diagramHeight > 0 ? 'lg:overflow-y-auto' : ''" :style="panelStyle">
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
import type { TeamMember } from "~/shared/contracts/content";
import type { FlowerCategory } from "~/shared/organisationFlowerLayout";
import {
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
const { $t } = useNuxtApp();

usePageSeo({ title: $t("organisation") });

const COMPLETED_COLOR = "#9d9d9c";
const FALLBACK_COLOR = "#16bae7";

// ── Data ──────────────────────────────────────────────────────────────────────
const { data: members } = await useAsyncData("org-members", () => fetchContent("/api/org-members"));
const { data: cmsTeams } = await useAsyncData("org-teams", () => fetchContent("/api/public/organisation-teams"));

const teams = computed<OrganisationViewTeam[]>(() =>
  (cmsTeams.value ?? []).map((team) => {
    const completed = team.category === "project" && team.status === "completed";
    const color = /^#[0-9a-f]{6}$/i.test(team.color ?? "") ? team.color! : ORGANISATION_CATEGORY_COLORS[team.category];
    return {
      key: team.team_key,
      label: team.label?.trim() || team.team_key,
      color: completed ? COMPLETED_COLOR : color,
      category: team.category,
      completed,
      map: team.category === "local",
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
      if (leader && !result.has(leader.id))
        result.set(leader.id, { ...leader, bio: null, public_email: null, teams: [] });
    }
  }
  return [...result.values()].sort(byLastName);
});
const memberById = computed(() => new Map(allMembers.value.map((member) => [member.id, member])));

/** Ordinary members of a Team, from either side of the membership relation. */
function membersOf(team: OrganisationViewTeam) {
  const leaders = new Set([team.head?.id, team.deputy?.id]);
  const ids = new Set(team.memberIds);
  return allMembers.value.filter(
    (member) => !leaders.has(member.id) && (ids.has(member.id) || member.teams.includes(team.key)),
  );
}

function displayName(member: Pick<TeamMember, "first_name" | "last_name">) {
  return [member.first_name, member.last_name].filter(Boolean).join(" ");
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
        members: [team.head, team.deputy, ...membersOf(team)]
          .filter((member): member is NonNullable<typeof member> => Boolean(member))
          .map((member) => ({ id: member.id, name: displayName(member) })),
      })),
  })),
);

// ── Selection ─────────────────────────────────────────────────────────────────
const active = ref<string | null>(null);

function select(kind: "team" | "category", key: string) {
  const value = `${kind}:${key}`;
  active.value = active.value === value ? null : value;
}

const activeTeam = computed(() =>
  active.value?.startsWith("team:") ? (teamByKey.value.get(active.value.slice(5)) ?? null) : null,
);
const activeCategory = computed<OrganisationPanelCategory | null>(() => {
  const key = active.value?.startsWith("category:") ? active.value.slice(9) : null;
  if (!key || !isOrganisationTeamCategory(key)) return null;
  return {
    key,
    label: $t(ORGANISATION_CATEGORY_LABELS[key]),
    description: $t(ORGANISATION_CATEGORY_DESCRIPTIONS[key]),
    color: ORGANISATION_CATEGORY_COLORS[key],
    teams: teams.value.filter((team) => team.category === key),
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
  const member = memberById.value.get(id);
  return teams.value
    .filter(
      (team) =>
        team.head?.id === id ||
        team.deputy?.id === id ||
        team.memberIds.includes(id) ||
        Boolean(member?.teams.includes(team.key)),
    )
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
    active.value = `team:${resolveTeamKey(decodeURIComponent(hash.slice("#team-".length)))}`;
    void nextTick(() =>
      document.getElementById("team-detail-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  } else if (hash.startsWith("#category-")) {
    active.value = `category:${hash.slice("#category-".length)}`;
  } else if (hash.startsWith("#member-")) {
    const id = hash.slice("#member-".length);
    scrollToMember(id, memberColor(id));
  }
}

watch(() => route.hash, handleHash);

// ── Layout stability: lock panel height to diagram height ────────────────────
// When panel content changes height the row height must not change, otherwise a page scrollbar can
// appear/disappear → viewport width changes → diagram resizes → visible jitter.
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
  if (diagramRef.value) {
    resizeObserver = new ResizeObserver(([entry]) => {
      diagramHeight.value = entry?.contentRect.height ?? 0;
    });
    resizeObserver.observe(diagramRef.value);
  }
  if (route.hash) handleHash(route.hash);
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  mediaQuery?.removeEventListener("change", onMediaChange);
});

const panelStyle = computed(() =>
  isLg.value && diagramHeight.value > 0 ? { maxHeight: `${diagramHeight.value}px` } : {},
);
const placeholderStyle = computed(() =>
  isLg.value && diagramHeight.value > 0 ? { minHeight: `${diagramHeight.value}px` } : { minHeight: "220px" },
);

function scrollToMember(id: string, color: string) {
  const el = document.getElementById(`member-${id}`);
  if (!el) return;
  el.style.setProperty("--highlight-color-strong", `color-mix(in srgb, ${color} 70%, var(--slk-surface))`);
  el.style.setProperty("--highlight-color-soft", `color-mix(in srgb, ${color} 35%, var(--slk-surface))`);
  el.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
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
