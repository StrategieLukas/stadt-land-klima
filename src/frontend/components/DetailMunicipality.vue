<template>
  <!-- Content when municipality data is available -->
  <div>
    <MunicipalityDetailHero :name="municipality.name" :preview="!isMunicipalityScoreComplete(municipalityScore)" />
    <div id="assessment" class="scroll-mt-28" />
    <!-- Mobile: Single column layout -->
    <div class="block w-full flex-col justify-center lg:hidden">
      <div class="mb-8">
        <ItemRanking v-model:include-sectors="includeSectors" :municipality-score="municipalityScore" />
      </div>
      <div class="mb-4">
        <CanonicalToggleGroup
          v-model="activeTab"
          :label="$t('generic.view.label')"
          :options="chartOptions"
          roundedness="medium"
          padding="large"
          color="lime"
        />
        <div class="slk-chart-panel mt-4 rounded-box border-base-300 bg-base-100 p-6">
          <MunicipalityPolarChart
            v-if="activeTab === 'polar'"
            :sub-scores="municipalityScore.sector_scores ?? {}"
            :sectors="sectors"
            :name-municipality="municipality.name"
          />
          <MunicipalityTreeMap
            v-if="activeTab === 'treemap'"
            :ratings-by-sector="ratingsBySector"
            :name-municipality="municipality.name"
          />
          <MunicipalityTreemapLegend v-if="activeTab === 'treemap'" />
          <p
            v-if="activeTab === 'treemap'"
            class="mx-auto mt-3 text-center text-xs text-gray-500 italic"
            style="max-width: 50vw"
          >
            {{ $t("municipality.chart.treemap.description") }}
          </p>
        </div>
      </div>
      <p v-if="municipalityScore.assessedAt" class="mt-0 mb-4 text-center text-xs">
        <ClientOnly>
          {{ $t("municipalities.assessed_at") + " " + formatLastUpdated(municipalityScore.assessedAt, $locale) }}
        </ClientOnly>
      </p>

      <div class="mx-auto mb-8 flex justify-center">
        <ImplementationTrafficLight v-if="activeTab === 'polar'" />
      </div>

      <!-- Mobile: Infos zur Kommune -->
      <div class="mb-4">
        <DetailMunicipalityQuickInfoDesktop :municipality="municipality" :municipality-score="municipalityScore" />
      </div>

      <!-- Mobile: Participate Section -->
      <div
        v-if="municipality.public_contact || localGroups?.length"
        class="collapse-plus collapse mb-4 rounded-xs p-2 px-0 shadow-list md:px-2"
      >
        <input type="checkbox" name="sectors-accordion" autocomplete="off" />
        <div class="collapse-title flex items-center gap-4 px-2 md:px-4">
          <img src="~/assets/icons/icon_team.svg" class="h-auto w-12 opacity-50 md:w-14 lg:w-18" />
          <h2 class="font-heading text-h2 leading-none text-green">
            {{ $t("municipality.participate_heading") }}
          </h2>
        </div>
        <div class="collapse-content px-2 md:px-4">
          <div
            v-if="municipality.public_contact"
            class="has-long-links prose"
            v-html="sanitizeHtml(sanitizedPublicContact)"
          ></div>
          <LocalGroupLinks v-if="localGroups?.length" :groups="localGroups" />
        </div>
      </div>

      <MunicipalityDetailActions :municipality="municipality" :score="municipalityScore" class="mb-4" />

      <MunicipalityRatingChanges
        v-if="municipalityScore.changes?.length"
        :changes="municipalityScore.changes"
        :ratings="ratingsBySector"
      />
      <DetailMunicipalitySectorCards :municipality-score="municipalityScore" :ratings-by-sector="ratingsBySector" />

      <!-- Mobile: Associated Projects Link -->
      <div
        v-if="municipalityProjects.length"
        class="mt-4 rounded-xs border border-(--slk-border) bg-(--slk-blue-tint) p-4 shadow-list"
      >
        <CanonicalButton
          :href="municipalityProjectsHref"
          :label="$t('projects.title')"
          icon-slug="icon_approved"
          color="dark"
          class="w-full"
        />
      </div>
    </div>

    <!-- Desktop: Two column layout -->
    <div class="hidden w-full lg:grid lg:grid-cols-3 lg:gap-8">
      <!-- Left Column: Main content (2/3 width) -->
      <div class="lg:col-span-2">
        <div class="mb-8">
          <ItemRanking v-model:include-sectors="includeSectors" :municipality-score="municipalityScore" />
        </div>
        <div class="mb-4">
          <CanonicalToggleGroup
            v-model="activeTab"
            :label="$t('generic.view.label')"
            :options="chartOptions"
            roundedness="medium"
            padding="large"
            color="lime"
          />
          <div class="slk-chart-panel mt-4 rounded-box border-base-300 bg-base-100 p-6">
            <MunicipalityPolarChart
              v-if="activeTab === 'polar'"
              :sub-scores="municipalityScore.sector_scores ?? {}"
              :sectors="sectors"
              :name-municipality="municipality.name"
            />
            <MunicipalityTreeMap
              v-if="activeTab === 'treemap'"
              :ratings-by-sector="ratingsBySector"
              :name-municipality="municipality.name"
            />
            <MunicipalityTreemapLegend v-if="activeTab === 'treemap'" />
            <p
              v-if="activeTab === 'polar'"
              class="mx-auto mt-3 text-center text-xs text-gray-500 italic"
              style="max-width: 50vw"
            >
              {{ $t("municipality.chart.polar.description") }}
            </p>
            <p
              v-else-if="activeTab === 'treemap'"
              class="mx-auto mt-3 text-center text-xs text-gray-500 italic"
              style="max-width: 50vw"
            >
              {{ $t("municipality.chart.treemap.description") }}
            </p>
          </div>
        </div>
        <div class="mx-auto mb-8 flex justify-center">
          <implementation-traffic-light v-if="activeTab === 'polar'" />
        </div>

        <!-- Notice about current developments, if it exists -->
        <div
          v-if="municipality.overall_status_comment"
          class="collapse-plus collapse mb-4 rounded-xs p-2 px-0 shadow-list md:px-2"
        >
          <input type="checkbox" name="sectors-accordion" autocomplete="off" />
          <div class="collapse-title flex items-center gap-4 px-2 md:px-4">
            <img
              src="~/assets/icons/icon_info.svg"
              alt=""
              class="slk-sector-detail-icon slk-theme-icon--light h-auto w-12 opacity-50 md:w-14 lg:w-18"
            />
            <img
              src="~/assets/icons/icon_info-dark.svg"
              alt=""
              class="slk-sector-detail-icon slk-theme-icon--dark h-auto w-12 opacity-50 md:w-14 lg:w-18"
            />
            <h2 class="font-heading text-h2 leading-none text-green">
              {{ $t("municipality.overall_status_heading") }}
            </h2>
          </div>
          <div class="collapse-content px-2 md:px-4">
            <div class="has-long-links prose" v-html="sanitizeHtml(sanitizedOverallStatusComment)"></div>
          </div>
        </div>

        <MunicipalityRatingChanges
          v-if="municipalityScore.changes?.length"
          :changes="municipalityScore.changes"
          :ratings="ratingsBySector"
        />
        <DetailMunicipalitySectorCards :municipality-score="municipalityScore" :ratings-by-sector="ratingsBySector" />
      </div>

      <!-- Right Column: Info and Projects (1/3 width) -->
      <div class="pb-4 lg:col-span-1">
        <div class="sticky top-24 space-y-6">
          <!-- Municipality Quick Info -->
          <DetailMunicipalityQuickInfoDesktop :municipality="municipality" :municipality-score="municipalityScore" />

          <MunicipalityDetailActions :municipality="municipality" :score="municipalityScore" />

          <!-- Participate Section -->
          <div
            v-if="municipality?.public_contact || localGroups?.length"
            class="collapse-plus collapse rounded-xs p-2 shadow-list md:px-2"
          >
            <input type="checkbox" name="contact-accordion" autocomplete="off" />
            <div class="collapse-title flex items-center gap-3 px-2 md:px-4">
              <img src="~/assets/icons/icon_team.svg" class="h-6 w-6 opacity-60" />
              <h3 class="font-heading text-h3 text-green">
                {{ $t("municipality.participate_heading") }}
              </h3>
            </div>
            <div class="collapse-content px-2 md:px-4">
              <div
                v-if="municipality.public_contact"
                class="has-long-links prose prose-sm max-w-none"
                v-html="sanitizeHtml(sanitizedPublicContact)"
              ></div>
              <LocalGroupLinks v-if="localGroups?.length" :groups="localGroups" />
            </div>
          </div>

          <MunicipalityProjects :projects="municipalityProjects" :municipality-name="municipality.name" />

          <!-- Last Update Info -->
          <div v-if="municipalityScore.assessedAt" class="rounded-xs p-2 shadow-list md:px-4">
            <div class="flex items-center gap-2 text-sm text-gray-600">
              <img
                src="~/assets/icons/icon_info.svg"
                alt=""
                class="slk-sector-detail-icon slk-theme-icon--light h-4 w-4 opacity-60"
              />
              <img
                src="~/assets/icons/icon_info-dark.svg"
                alt=""
                class="slk-sector-detail-icon slk-theme-icon--dark h-4 w-4 opacity-60"
              />
              <ClientOnly>
                <span>{{
                  $t("municipalities.assessed_at") + " " + formatLastUpdated(municipalityScore.assessedAt, $locale)
                }}</span>
              </ClientOnly>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { LocalGroup } from "~/shared/contracts/localGroups";
import { isMunicipalityScoreComplete } from "~/shared/municipality-score-publishing";

import type { MeasureSector } from "~/shared/contracts/sectors";
import type { MunicipalityScore, RatingsBySector } from "~/types/components/municipality";

import type { PropType } from "vue";

import { ref, computed } from "vue";
import MarkdownIt from "markdown-it";
import { sanitizeHtml } from "~/utils/sanitizeHtml";

import { formatLastUpdated } from "~/shared/utils";

const md = new MarkdownIt({
  html: false, // XSS safety
  linkify: true, // Linkify the text
  breaks: true,
});

const { $t, $locale } = useNuxtApp();

const props = defineProps({
  sectors: { type: Array as PropType<MeasureSector[]>, required: true },
  localGroups: { type: Array as PropType<LocalGroup[]>, required: false },
  municipalityScore: {
    type: Object as PropType<MunicipalityScore>,
    required: true,
  },
  ratingsBySector: {
    type: Object as PropType<RatingsBySector>,
    required: true,
  },
});

const municipalityScore = props.municipalityScore;
const municipality = municipalityScore.municipality;
const municipalityProjectsHref = `/projects?${new URLSearchParams({ municipality: municipality.name })}`;

const sanitizedPublicContact = computed(() => sanitizeHtml(md.render(municipality.public_contact ?? "")));
const sanitizedOverallStatusComment = computed(() =>
  sanitizeHtml(md.render(municipality.overall_status_comment ?? "")),
);

// Both responsive layouts share the same chart and PDF options.
const includeSectors = ref(false);
const activeTab = ref<"polar" | "treemap">("polar");
const chartOptions = computed(() => [
  { value: "polar" as const, label: $t("municipality.chart.polar"), icon: "mdi:chart-donut" },
  { value: "treemap" as const, label: $t("generic.view.treemap"), icon: "mdi:view-dashboard" },
]);

const municipalityProjects = useMunicipalityProjects(municipality.name);
</script>
