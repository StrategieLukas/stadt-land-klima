<template>
  <section
    data-testid="municipality-locked-assessment"
    class="flex flex-col items-center gap-5 border border-(--slk-border) bg-(--slk-surface-subdued) p-5 text-center sm:flex-row sm:gap-8 sm:p-8 sm:text-left"
  >
    <!-- A static polar grid. None of its geometry depends on the assessment or catalogue. -->
    <svg viewBox="0 0 200 200" aria-hidden="true" class="w-32 shrink-0 text-(--slk-text-muted) sm:w-48 xl:w-56">
      <circle cx="100" cy="100" r="96" fill="currentColor" opacity=".09" />
      <g fill="none" stroke="currentColor" opacity=".38">
        <circle v-for="radius in [48, 64, 80, 96]" :key="radius" cx="100" cy="100" :r="radius" />
        <path v-for="angle in [0, 60, 120]" :key="angle" d="M100 4V196" :transform="`rotate(${angle} 100 100)`" />
      </g>
      <circle cx="100" cy="100" r="38" fill="var(--slk-surface)" stroke="var(--slk-border)" />
      <g class="text-(--slk-text-strong)">
        <path d="M89 96V88a11 11 0 0 1 22 0v8" fill="none" stroke="currentColor" stroke-width="5" />
        <rect x="81" y="93" width="38" height="29" rx="5" fill="currentColor" />
        <path d="M100 105v6" stroke="var(--slk-surface)" stroke-width="5" stroke-linecap="round" />
      </g>
    </svg>
    <div class="min-w-0">
      <h2 class="mb-2 font-heading text-h2 font-bold text-(--slk-text-strong)">
        {{ $t("rating.no_published_score") }}
      </h2>
      <p class="leading-relaxed text-(--slk-text)">
        {{ $t("municipalities.preview_locked", { ":version": catalogVersion }) }}
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-3 sm:justify-start">
        <CanonicalButton
          v-if="currentHref"
          :href="currentHref"
          :label="$t('municipality.older.current')"
          icon-slug="mdi:chart-box-outline"
          color="dark-green"
        />
        <CanonicalButton
          :href="`/measures?v=${encodeURIComponent(catalogVersion)}`"
          :label="$t('measure_catalog.view', { ':version': catalogVersion })"
          icon-slug="mdi:book-open-page-variant-outline"
          color="gray"
        />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
defineProps<{ catalogVersion: string; currentHref?: string | undefined }>();
</script>
