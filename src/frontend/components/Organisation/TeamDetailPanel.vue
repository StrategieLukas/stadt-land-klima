<template>
  <div
    id="team-detail-panel"
    class="overflow-hidden rounded-lg border border-(--slk-border) bg-(--slk-surface) shadow-md"
    data-testid="organisation-team-panel"
  >
    <!-- Category overview -->
    <template v-if="category">
      <div class="px-5 py-5" :style="headerStyle(category.color)">
        <h2 class="font-heading text-3xl leading-tight font-bold text-(--slk-text-strong)">{{ category.label }}</h2>
        <p class="mt-3 text-base leading-relaxed text-(--slk-text)">{{ category.description }}</p>
        <!-- Lokalteams have no Team panel; their category offers the ways to take part instead. -->
        <div
          v-if="category.key === 'local'"
          class="mt-4 flex flex-wrap gap-2"
          data-testid="organisation-localteam-actions"
        >
          <CanonicalButton
            href="/municipalities?view=map"
            :label="$t('organisation.map_link')"
            icon-slug="icon_map_view"
            color="dark-green"
          />
          <CanonicalButton
            href="/register_localteam"
            :label="$t('localteam.create')"
            icon-slug="mdi:map-marker-plus-outline"
            color="dark-green"
          />
          <CanonicalButton
            href="/register_localteam?mode=join"
            :label="$t('localteam.join')"
            icon-slug="icon_team"
            color="dark-green"
            variant="outline"
          />
          <CanonicalButton
            type="button"
            :label="$t('organisation.localteam_search')"
            icon-slug="mdi:magnify"
            color="dark-green"
            variant="outline"
            :on-click="openSearch"
          />
        </div>
      </div>
      <div v-if="category.teams.length" class="border-t border-(--slk-border) px-5 py-5">
        <h3 class="mb-3 font-heading text-lg font-bold text-(--slk-text-strong)">
          {{ $t("organisation.category_teams") }}
        </h3>
        <ul class="flex flex-wrap gap-2">
          <li v-for="entry in category.teams" :key="entry.key">
            <button type="button" class="slk-filter-pill rounded-full border" @click="emit('selectTeam', entry.key)">
              {{ entry.label }}
              <span v-if="entry.completed" class="sr-only">({{ $t("organisation.status.completed") }})</span>
            </button>
          </li>
        </ul>
      </div>
    </template>

    <!-- Team details -->
    <template v-else-if="team">
      <div class="px-5 py-5" :style="headerStyle(team.color)">
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <span class="slk-badge rounded-sm px-2 py-0.5 text-xs font-bold">{{ categoryLabel }}</span>
          <span
            v-if="team.category === 'project'"
            class="slk-badge rounded-sm px-2 py-0.5 text-xs font-bold"
            :class="team.completed ? '' : 'slk-badge--success'"
          >
            {{ $t(team.completed ? "organisation.status.completed" : "organisation.status.active") }}
          </span>
        </div>
        <h2 class="flex items-center gap-3 font-heading text-3xl leading-tight font-bold text-(--slk-text-strong)">
          <svg
            class="h-8 w-8 shrink-0"
            :viewBox="`0 0 ${ORGANISATION_ICON_VIEWBOX} ${ORGANISATION_ICON_VIEWBOX}`"
            aria-hidden="true"
          >
            <path :d="team.icon" fill="currentColor" />
          </svg>
          <span class="min-w-0">{{ team.label }}</span>
        </h2>
        <CmsHtml
          v-if="descriptionHtml"
          class="prose mt-3 max-w-none text-base leading-relaxed wrap-anywhere text-(--slk-text)"
          :html="descriptionHtml"
        />
        <ul v-if="contacts.length" class="mt-4 flex flex-col gap-2">
          <li v-for="contact in contacts" :key="organisationContactHref(contact)">
            <a
              :href="organisationContactHref(contact)"
              class="inline-flex max-w-full items-center gap-2 rounded-sm text-sm font-semibold text-(--slk-text-strong) underline decoration-(--slk-border) underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              <svg
                class="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                aria-hidden="true"
              >
                <template v-if="contact.type === 'email'">
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 6 9 7 9-7" />
                </template>
                <path
                  v-else
                  d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.91.69 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.69A2 2 0 0 1 22 16.92z"
                />
              </svg>
              <span class="min-w-0 break-words">{{
                contact.label ? `${contact.label}: ${contact.value}` : contact.value
              }}</span>
            </a>
          </li>
        </ul>
      </div>

      <div v-if="team.tasks.length" class="border-t border-(--slk-border) px-5 py-5">
        <ul class="list-outside list-disc space-y-2 pl-5 text-base leading-relaxed text-(--slk-text)">
          <li v-for="task in team.tasks" :key="task">{{ task }}</li>
        </ul>
      </div>

      <div
        v-if="leadership.length"
        class="org-leadership-row flex flex-wrap items-start gap-3 border-t border-(--slk-border) px-5 py-5"
      >
        <OrganisationMemberAvatar
          v-for="leader in leadership"
          :key="leader.role"
          :member="leader.member"
          :color="team.color"
          :role="$t(leader.role)"
          @select="emit('selectMember', $event)"
        />
      </div>

      <div class="border-t border-(--slk-border) px-5 py-5">
        <h3 class="mb-3 font-heading text-lg font-bold text-(--slk-text-strong)">{{ $t("organisation.members") }}</h3>
        <div v-if="members.length" class="flex flex-wrap items-start gap-2">
          <OrganisationMemberAvatar
            v-for="member in members"
            :key="member.id"
            :member="member"
            :color="team.color"
            @select="emit('selectMember', $event)"
          />
        </div>
        <p v-else class="text-sm text-(--slk-text-subtle) italic">{{ $t("organisation.no_members") }}</p>
      </div>

      <div
        v-if="team.acceptsJobs"
        class="border-t border-(--slk-border) px-5 py-5"
        data-testid="organisation-team-jobs"
      >
        <h3 class="mb-3 font-heading text-lg font-bold text-(--slk-text-strong)">{{ $t("organisation.jobs") }}</h3>
        <ul v-if="team.jobs.length" class="flex flex-col divide-y divide-(--slk-border)">
          <li v-for="job in team.jobs" :key="job.slug" class="py-2 first:pt-0 last:pb-0">
            <NuxtLink
              :to="`/jobs/${job.slug}`"
              class="group flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--slk-text-strong)"
            >
              <span class="font-semibold text-(--slk-text-strong) underline-offset-4 group-hover:underline">
                {{ job.role_title }}
              </span>
              <span class="slk-badge rounded-sm px-2 py-0.5 text-xs font-bold">{{ $t(`jobs.type.${job.type}`) }}</span>
            </NuxtLink>
          </li>
        </ul>
        <template v-else>
          <p class="text-sm text-(--slk-text-subtle) italic">{{ $t("organisation.no_jobs") }}</p>
          <NuxtLink
            to="/jobs"
            class="mt-2 inline-block rounded-sm text-sm font-semibold text-(--slk-text-strong) underline decoration-(--slk-border) underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-4"
          >
            {{ $t("organisation.all_jobs") }}
          </NuxtLink>
        </template>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { TeamMember } from "~/shared/contracts/content";
import {
  ORGANISATION_CATEGORY_LABELS,
  type OrganisationPanelCategory,
  type OrganisationViewTeam,
} from "~/shared/organisationTeams";
import { ORGANISATION_ICON_VIEWBOX } from "~/shared/organisationTeamIcons";
import { organisationContacts, organisationContactHref } from "~/utils/organisationContacts";

const { open: openSearchPalette } = useSearchPalette();
const searchBridge = useEmbeddedSearchBridge();

/** Behaves like the header search bar (and Ctrl+K): focus it, else open the standalone palette on phones. */
function openSearch() {
  if (!searchBridge.focusHeaderInput()) openSearchPalette();
}

const props = defineProps<{
  team: OrganisationViewTeam | null;
  category: OrganisationPanelCategory | null;
  /** Public profiles of the Team's ordinary members, without its leaders. */
  members: TeamMember[];
}>();
const emit = defineEmits<{ selectTeam: [key: string]; selectMember: [id: string] }>();
const { $t } = useNuxtApp();
const renderCmsHtml = useCmsHtml();
const renderMarkdown = useCmsMarkdown();
const descriptionHtml = computed(() => {
  const description = props.team?.description?.trim();
  if (!description) return "";
  // Directus wraps visual editor content in HTML. Preserve earlier Markdown and plain-text line breaks.
  return description.startsWith("<") ? renderCmsHtml(description) : renderMarkdown(description);
});

const categoryLabel = computed(() => (props.team ? $t(ORGANISATION_CATEGORY_LABELS[props.team.category]) : ""));
const contacts = computed(() => (props.team ? organisationContacts(props.team.email, props.team.contacts) : []));
const leadership = computed(() => {
  const team = props.team;
  if (!team) return [];
  return [
    ...(team.head ? [{ member: team.head, role: "organisation.head" as const }] : []),
    ...(team.deputy ? [{ member: team.deputy, role: "organisation.deputy" as const }] : []),
  ];
});

function headerStyle(color: string) {
  return {
    background: `color-mix(in srgb, ${color} 13%, var(--slk-surface))`,
    borderBottom: `2px solid ${color}`,
  };
}
</script>
