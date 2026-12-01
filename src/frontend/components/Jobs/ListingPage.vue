<template>
  <div class="py-8">
    <header class="mb-8">
      <h1 class="mb-4 font-heading text-4xl font-black text-orange sm:text-6xl">{{ $t(listing.titleKey) }}</h1>
      <p class="max-w-3xl text-lg leading-relaxed text-gray">{{ $t(listing.descriptionKey) }}</p>
      <div class="mt-6 flex flex-wrap gap-3">
        <CanonicalButton
          :label="$t('stats.participate')"
          href="/mitmachen"
          icon-slug="mdi:account-group-outline"
          color="orange"
          text-color="white"
        />
        <CanonicalButton
          :label="$t('organisation.title')"
          href="/organisation"
          icon-slug="mdi:information-outline"
          color="orange"
          text-color="white"
        />
        <CanonicalButton
          :label="$t('theses.title')"
          href="/abschlussarbeiten"
          icon-slug="mdi:school-outline"
          color="orange"
          text-color="white"
        />
      </div>
    </header>

    <nav :aria-label="$t('jobs.title')" class="tabs tabs-border mb-6 flex-wrap border-b border-(--slk-border)">
      <NuxtLink
        v-for="categoryListing in JOB_LISTINGS"
        :key="categoryListing.url"
        :to="categoryListing.url"
        exact-active-class="tab-active"
        class="tab font-semibold text-(--slk-text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--slk-text-strong) focus-visible:outline-solid"
      >
        {{ $t(categoryListing.titleKey) }}
      </NuxtLink>
    </nav>

    <div v-if="jobs.length" class="grid gap-6 md:grid-cols-2">
      <JobOfferCard
        v-for="job in jobs"
        :key="job.id"
        :job="job"
        :type-label="typeLabel"
        :flexible-date-label="$t('jobs.date.flexible')"
      />
    </div>
    <div v-else class="border border-(--slk-border) bg-(--slk-surface) p-6 text-(--slk-text-muted)">
      {{ $t("jobs.listing.empty") }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { JobType } from "~/shared/contracts/jobs";
import { JOB_LISTINGS, type JobListingCategory } from "~/shared/jobListings";

const { category } = defineProps<{ category: JobListingCategory }>();
const { $t } = useNuxtApp();
const fetchContent = useContentFetch();
const listing = JOB_LISTINGS[category];

usePageSeo({ title: $t(listing.titleKey), description: $t(listing.descriptionKey) });

const { data } = await useAsyncData(`jobs-list-${category}`, () =>
  fetchContent("/api/public/jobs", { query: { category } }),
);
const jobs = computed(() => data.value?.jobs ?? []);

function typeLabel(type: JobType) {
  return $t(`jobs.type.${type}`) || type || "";
}
</script>
