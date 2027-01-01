<template>
  <!-- Invisible div just to carry the ref needed for the observer -->
  <div v-if="showExamples" ref="measureDetailsSection"></div>

  <p v-if="isUnrated(measure_rating)" class="slk-badge slk-badge--info my-3">
    {{ $t("administrative_areas.not_rated_yet") }}
  </p>
  <StaticMeasureDetails :measure="measure_rating.measure" />

  <div v-if="measure_rating.applicable" class="mb-4 border-gray-300">
    <div v-if="measure_rating.current_progress" class="mb-4 border-t-4 p-4">
      <h3 class="mb-3 text-h3 font-bold text-black">
        {{ $t("ratings_measure.achievement_heading") }}
      </h3>

      <div
        class="has-long-links prose whitespace-pre-line"
        v-html="sanitizeHtml(saneLinkifyStr(measure_rating.current_progress))"
      />
    </div>
    <div v-if="measure_rating.source" class="mb-4 border-t-4 p-4">
      <h3 class="mb-3 text-h3 font-bold text-black">
        {{ $t("ratings_measure.source_heading") }}
      </h3>

      <div
        class="has-long-links prose whitespace-pre-line"
        v-html="sanitizeHtml(saneLinkifyStr(measure_rating.source))"
      />
    </div>
    <dl v-if="measure_rating.date_updated" class="mt-2 flex flex-row gap-2 px-4 text-sm">
      <dt class="font-bold">{{ $t("ratings_measure.last_updated") }}:</dt>
      <ClientOnly>
        <dd>{{ formatLastUpdated(measure_rating.date_updated, $locale) }}</dd>
      </ClientOnly>
    </dl>
  </div>

  <div v-if="measure_rating.applicable === false" class="mb-4 border-t-4 border-gray-300 p-4">
    <div v-if="measure_rating.why_not_applicable">
      <h3 class="mb-3 text-h3 font-bold text-black">
        {{ $t("ratings_measure.why_not_applicable_heading") }}
      </h3>

      <div
        class="has-long-links prose whitespace-pre-line"
        v-html="sanitizeHtml(saneLinkifyStr(measure_rating.why_not_applicable))"
      />
    </div>
  </div>

  <div class="mb-4 border-t-4 border-gray-300 p-4">
    <NuxtLink
      :to="`/measures/${measure_rating.measure.slug}?v=${municipalityScore.catalog_version.name}`"
      class="text-black underline"
      target="measure"
    >
      {{ $t("municipality_rating.link_to_measure") }} ({{ measure_rating.measure.measure_id }})↗
    </NuxtLink>
    <NuxtLink
      :to="`/contact?title=${encodeURIComponent(measure_rating.measure.measure_id + ': ' + measure_rating.measure.name)}&type=suggestion&content=${encodeURIComponent('Maßnahme: ' + measure_rating.measure.measure_id + '\nKommune: ' + municipality.name + '\nLink: /municipalities/' + municipality.slug + '?v=' + municipalityScore.catalog_version.name + '#measure-' + measure_rating.measure.measure_id + '\n\nMein Hinweis:\n')}`"
      class="ml-4 text-black underline"
      target="feedback"
    >
      <div class="mt-2 flex flex-row gap-2">
        <img
          src="~/assets/icons/icon_hint.svg"
          alt=""
          class="slk-sector-detail-icon slk-theme-icon--light h-auto w-5 opacity-50"
        />
        <img
          src="~/assets/icons/icon_hint-dark.svg"
          alt=""
          class="slk-sector-detail-icon slk-theme-icon--dark h-auto w-5 opacity-50"
        />
        {{ $t("feedback.link.feedback_on_rating") }} ↗
      </div>
    </NuxtLink>
  </div>

  <!-- Examples of other Municipalities, that have implemented this measure better (if not best rating) -->
  <div v-if="showExamples" class="mt-4 border-t-4 border-gray-300 p-4">
    <h3 class="mb-3 text-h3 font-bold text-black">{{ $t("measure_rating.better_examples.title") }}:</h3>

    <p v-if="examplesStatus === 'loading'" role="status">{{ $t("generic.loading") }}</p>
    <p v-else-if="examplesStatus === 'error'" role="alert">
      {{ $t("generic.error_try_again") }}
      <button type="button" class="underline" @click="retry++">{{ $t("data.dashboard.retry") }}</button>
    </p>

    <ul v-else-if="similarExamples.length > 0" class="mt-4 space-y-2">
      <li v-for="example in similarExamples" :key="example.municipality.id" class="flex items-center space-x-2">
        <img :src="ratingIcons[ratingIndex(example.rating) ?? 'null']" alt="rating icon" class="h-4 w-4" />
        <NuxtLink
          :href="`/municipalities/${example.municipality.slug}?v=${municipalityScore.catalog_version.name}#measure-${measure_rating.measure.measure_id}`"
          class="text-black underline"
          target="_blank"
        >
          {{ example.municipality.name }} ↗
        </NuxtLink>
      </li>
    </ul>

    <p v-else class="text-sm text-gray-500 italic">{{ $t("measure_rating.better_examples.not_found") }}.</p>
  </div>
</template>
<script setup lang="ts">
import type { MeasureRating, MunicipalityScore } from "~/types/components/municipality";
import { computed, ref, shallowRef, watch, type PropType } from "vue";
import { formatLastUpdated, saneLinkifyStr } from "~/shared/utils";
import { sanitizeHtml } from "~/utils/sanitizeHtml";
import { betterMeasureExamples } from "~/shared/measureExamples";
import ratingIcons, { ratingIndex, isUnrated } from "~/shared/ratingIcons";

const { $t, $locale } = useNuxtApp();
const props = defineProps({
  measure_rating: {
    type: Object as PropType<MeasureRating>,
    required: true,
  },
  municipalityScore: {
    type: Object as PropType<MunicipalityScore>,
    required: true,
  },
});

const municipality = computed(() => props.municipalityScore.municipality);
const showExamples = computed(() => Number(props.measure_rating.rating) < 1);
const measureDetailsSection = ref<HTMLElement | null>(null);
const seen = ref(false);
const retry = ref(0);
const examplesStatus = ref<"loading" | "error" | "ready">("loading");
const similarExamples = shallowRef<ReturnType<typeof betterMeasureExamples>>([]);
const visibleMeasure = computed(() => (seen.value && showExamples.value ? props.measure_rating.measure.id : null));

// Desktop and mobile both mount a card on a deep link. Fetch only for the
// visible one, then let KeepAlive preserve the result across accordion toggles.
watch(measureDetailsSection, (section, _previous, onCleanup) => {
  if (!section || seen.value) return;
  if (typeof IntersectionObserver === "undefined") {
    seen.value = true;
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        seen.value = true;
      }
    },
    { threshold: 0.01 },
  );
  observer.observe(section);
  onCleanup(() => {
    observer.disconnect();
  });
});

watch(
  [
    visibleMeasure,
    () => props.measure_rating.rating,
    () => props.municipalityScore.catalog_version.id,
    () => props.municipalityScore.municipality.id,
    retry,
  ],
  async ([measureId, rating], _previous, onCleanup) => {
    if (!measureId) return;
    const controller = new AbortController();
    const { signal } = controller;
    onCleanup(() => {
      controller.abort();
    });
    examplesStatus.value = "loading";
    try {
      const { ratings } = await $fetch("/api/public/measure-ratings", {
        query: { measureId },
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
        retry: 0,
      });
      if (signal.aborted) return;
      similarExamples.value = betterMeasureExamples(ratings, rating, props.municipalityScore);
      examplesStatus.value = "ready";
    } catch {
      if (!signal.aborted) examplesStatus.value = "error";
    }
  },
);
</script>
