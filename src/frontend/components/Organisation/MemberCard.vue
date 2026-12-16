<template>
  <article
    :id="`member-${member.id}`"
    class="org-member-card flex flex-col overflow-hidden rounded-xl bg-(--slk-surface) shadow-md"
    :class="highlightColor ? 'border-2' : 'border border-(--slk-border)'"
    :style="highlightColor ? { borderColor: highlightColor } : undefined"
    data-testid="organisation-member-card"
  >
    <div class="relative aspect-[4/5] shrink-0 overflow-hidden bg-(--slk-surface-subdued)">
      <template v-if="member.avatar">
        <!-- Blurred fill layer keeps the frame full at any aspect ratio -->
        <SmartImg
          :asset-id="member.avatar"
          :is-raster="true"
          :width="360"
          :height="450"
          img-class="absolute inset-0 w-full h-full object-cover scale-110 blur-lg opacity-60"
        />
        <!-- Main image: contain so the face is never cropped -->
        <SmartImg
          :asset-id="member.avatar"
          :is-raster="true"
          :width="360"
          :height="450"
          :alt="fullName"
          img-class="absolute inset-0 w-full h-full object-contain"
        />
      </template>
      <div v-else class="absolute inset-0 flex items-center justify-center" :style="{ background: placeholder }">
        <!-- Darkened towards the text colour so light accents such as yellow stay readable. -->
        <span
          class="text-4xl font-bold"
          :style="{ color: `color-mix(in srgb, ${accent} 45%, var(--slk-text-strong))` }"
          >{{ initials }}</span
        >
      </div>

      <!-- Frosted overlay: room for two name lines on every card; a name that fits one line stays on one
           line, centred vertically, and longer names wrap at spaces only. -->
      <div class="org-member-frost absolute inset-x-0 bottom-0 flex min-h-22 items-center gap-3 px-4 py-3">
        <h3
          class="line-clamp-2 min-w-0 flex-1 font-heading text-[1.75rem] leading-8 font-bold text-(--slk-text-strong)"
          :title="fullName"
        >
          {{ fullName }}
        </h3>
        <a
          v-if="member.public_email"
          :href="`mailto:${member.public_email}`"
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-(--slk-text-strong) bg-(--slk-surface) text-(--slk-text-strong) transition-colors hover:bg-(--slk-surface-subdued) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--slk-text-strong)"
          :title="member.public_email"
          :aria-label="`${$t('organisation.email')}: ${fullName}`"
        >
          <svg
            class="h-5 w-5 text-(--slk-text-strong)"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 6 9 7 9-7" />
          </svg>
        </a>
      </div>
    </div>

    <div class="flex flex-1 flex-col gap-3 p-4">
      <ul v-if="teams.length" class="flex flex-wrap gap-1.5">
        <li v-for="team in teams" :key="team.key" class="slk-badge rounded-sm px-2 py-0.5 text-xs font-bold">
          {{ team.label }}
        </li>
      </ul>
      <div
        v-if="member.bio"
        class="org-member-bio prose prose-sm max-w-none text-sm text-(--slk-text-muted)"
        v-html="sanitizeHtml(member.bio)"
      />
    </div>
  </article>
</template>

<script setup lang="ts">
import type { TeamMember } from "~/shared/contracts/content";
import { sanitizeHtml } from "~/utils/sanitizeHtml";

const props = defineProps<{
  member: TeamMember;
  teams: { key: string; label: string; color: string }[];
  /** Border colour while the member's Team is selected in the diagram. */
  highlightColor?: string | null;
}>();

const fullName = computed(() => [props.member.first_name, props.member.last_name].filter(Boolean).join(" "));
const initials = computed(() =>
  `${props.member.first_name?.[0] ?? ""}${props.member.last_name?.[0] ?? ""}`.toUpperCase(),
);
const accent = computed(() => props.highlightColor ?? props.teams[0]?.color ?? "#16bae7");
const placeholder = computed(
  () =>
    `linear-gradient(135deg, color-mix(in srgb, ${accent.value} 33%, var(--slk-surface)) 0%, color-mix(in srgb, ${accent.value} 13%, var(--slk-surface)) 50%, color-mix(in srgb, ${accent.value} 27%, var(--slk-surface)) 100%)`,
);
</script>

<style>
.org-member-frost {
  background: rgb(255 255 255 / 0.64);
  border-top: 1px solid rgb(255 255 255 / 0.75);
  -webkit-backdrop-filter: blur(14px) saturate(1.4);
  backdrop-filter: blur(14px) saturate(1.4);
}

html[data-theme="staedteChallengeDark"] .org-member-frost {
  background: color-mix(in srgb, var(--slk-surface) 64%, transparent);
  border-top-color: rgb(255 255 255 / 0.12);
}

/* Keep the name legible where the browser cannot blur the photo behind it. */
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .org-member-frost {
    background: rgb(255 255 255 / 0.92);
  }

  html[data-theme="staedteChallengeDark"] .org-member-frost {
    background: color-mix(in srgb, var(--slk-surface) 92%, transparent);
  }
}

/* Editors write the short highlights as a bullet list in the rich-text bio. */
.org-member-bio ul {
  list-style: disc;
  margin: 0;
  padding-left: 1.1rem;
}

.org-member-bio li {
  margin: 0.15rem 0;
}

.org-member-bio li::marker {
  color: var(--slk-text-subtle);
}
</style>
