<template>
  <div class="py-8">
    <header class="mb-8">
      <h1 class="mb-4 font-heading text-4xl font-black text-orange sm:text-6xl">{{ $t("jobs.title") }}</h1>
      <p class="max-w-3xl text-lg leading-relaxed text-gray">{{ $t("jobs.description") }}</p>
    </header>

    <nav :aria-label="$t('jobs.title')">
      <ul class="grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <li
          v-for="destination in destinations"
          :key="destination.url"
          class="flex min-w-0 flex-col items-start gap-3 border border-(--slk-border) bg-(--slk-surface) p-6"
        >
          <CanonicalButton
            :href="destination.url"
            :label="$t(destination.titleKey)"
            :icon-slug="destination.iconSlug"
            color="orange"
            text-color="white"
            class="w-full sm:w-auto"
          />
          <p class="text-sm leading-relaxed text-(--slk-text-muted)">{{ $t(destination.descriptionKey) }}</p>
        </li>
      </ul>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { JOB_LISTINGS } from "~/shared/jobListings";

const { $t } = useNuxtApp();
const destinations = [
  ...Object.values(JOB_LISTINGS),
  {
    url: "/abschlussarbeiten",
    titleKey: "theses.title",
    descriptionKey: "jobs.landing.theses.description",
    iconSlug: "mdi:school-outline",
  },
] as const;

usePageSeo({ title: $t("jobs.title"), description: $t("jobs.description") });
</script>
