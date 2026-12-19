<template>
  <div data-testid="municipality-facts" class="rounded-xs shadow-list">
    <!-- Header with collapse toggle -->
    <div :class="municipality?.description ? 'collapse-plus collapse rounded-xs' : 'rounded-xs'">
      <input
        v-if="municipality?.description"
        type="checkbox"
        name="municipality-description"
        :aria-label="$t('municipality.municipality_info')"
        autocomplete="off"
        :checked="true"
      />
      <div class="collapse-title flex items-center justify-between px-6 py-4">
        <div class="flex items-center gap-2">
          <img
            src="~/assets/icons/icon_info.svg"
            alt=""
            class="slk-sector-detail-icon slk-theme-icon--light h-6 w-6 opacity-60"
          />
          <img
            src="~/assets/icons/icon_info-dark.svg"
            alt=""
            class="slk-sector-detail-icon slk-theme-icon--dark h-6 w-6 opacity-60"
          />
          <h3 class="font-heading text-h3 leading-none text-green">{{ $t("municipality.municipality_info") }}</h3>
        </div>
        <GermanyMapIndicator
          v-if="municipality.geolocation"
          :lat="municipality.geolocation.coordinates[1]"
          :lon="municipality.geolocation.coordinates[0]"
          :size="90"
          fill-color="#dcfce7"
          stroke-color="#86efac"
          marker-color="#339737"
          dark-fill-color="var(--slk-green-tint)"
          dark-stroke-color="var(--slk-green)"
          dark-marker-color="var(--slk-green)"
        />
      </div>

      <!-- Collapsible description only -->
      <div v-if="municipality?.description" class="collapse-content px-6 pb-4">
        <div
          class="has-long-links prose prose-sm max-w-none"
          v-html="
            sanitizeHtml(renderMarkdown(municipality.description), { allowedAttributes: markdownAllowedAttributes })
          "
        ></div>
      </div>
    </div>

    <figure v-if="teaser" class="municipality-teaser relative mx-6 mb-4 overflow-hidden rounded-xs">
      <img
        :key="teaser"
        :src="teaser"
        alt=""
        loading="lazy"
        class="aspect-video w-full object-cover"
        @error="failedTeaser = ($event.target as HTMLImageElement).getAttribute('src')"
      />
      <figcaption
        v-if="credits.length"
        :tabindex="credits.some((part) => part.href) ? undefined : 0"
        class="absolute inset-x-0 bottom-0 max-h-full overflow-y-auto bg-black/80 px-2 py-1 text-xs wrap-anywhere text-white focus-visible:outline-2 focus-visible:-outline-offset-2 motion-safe:transition-opacity"
      >
        <template v-for="(part, index) in credits" :key="index">
          <template v-if="index"> · </template>
          <a
            v-if="part.href"
            :href="part.href"
            target="_blank"
            rel="noopener noreferrer"
            class="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1"
            >{{ part.label }}</a
          >
          <template v-else>{{ part.label }}</template>
        </template>
      </figcaption>
    </figure>

    <!-- Info grid (always visible, outside collapse) -->
    <!-- Berlin and Hamburg are the only states which have one municipality (Bremen has Bremen and Bremerhaven) -->
    <div class="space-y-3 px-6 pb-6">
      <div
        v-if="municipality?.state && municipality.state !== 'Berlin' && municipality.state !== 'Hamburg'"
        class="flex items-center justify-between"
      >
        <div class="flex items-center gap-2">
          <img src="~/assets/icons/icon_location.svg" class="h-5 w-5 opacity-60" />
          <span class="text-sm text-gray-700">{{ $t("state") }}</span>
        </div>
        <span class="text-sm font-bold text-gray-900">{{ municipality.state }}</span>
      </div>

      <div v-if="municipality?.population" class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <img src="~/assets/icons/icon_team.svg" class="h-5 w-5 opacity-60" />
          <span class="text-sm text-gray-700">{{ $t("municipality.population") }}</span>
        </div>
        <span data-testid="municipality-population" class="text-right text-sm font-bold text-gray-900">{{
          Number(municipality.population).toLocaleString($locale)
        }}</span>
      </div>

      <div v-if="municipality.size_class" class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-2">
          <span
            aria-hidden="true"
            class="h-5 w-5 shrink-0 bg-current mask-[url(/icons/municipalities-mask.svg)] mask-contain mask-no-repeat opacity-60"
          />
          <span class="text-sm text-gray-700">{{ $t("municipality.size_class") }}</span>
        </div>
        <span data-testid="municipality-size" class="text-right text-sm font-bold text-gray-900">{{
          $t(`municipality.municipality_type.${municipality.size_class}`)
        }}</span>
      </div>

      <div v-if="municipality?.mayor" class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <img
            src="~/assets/icons/icon_politics.svg"
            alt=""
            class="slk-sector-detail-icon slk-theme-icon--light h-5 w-5 opacity-60"
          />
          <img
            src="~/assets/icons/icon_politics-dark.svg"
            alt=""
            class="slk-sector-detail-icon slk-theme-icon--dark h-5 w-5 opacity-60"
          />
          <span class="text-sm text-gray-700">{{ $t("municipality.mayor") }}</span>
        </div>
        <span v-if="municipality.party_mayor" class="text-right text-sm font-bold text-gray-900">
          {{ municipality.mayor }} ({{ municipality.party_mayor }})
        </span>
        <span v-else class="text-right text-sm font-bold text-gray-900">{{ municipality.party_mayor }}</span>
      </div>

      <div
        v-if="municipalityTypeLabel || (!municipality.size_class && municipality.municipality_type)"
        class="flex items-center justify-between"
      >
        <div class="flex items-center gap-2">
          <!-- eslint-disable vue/no-v-html -- SVG is imported from checked-in assets. -->
          <div class="h-5 w-5 opacity-60" v-html="MunicipalitySvg" />
          <!-- eslint-enable vue/no-v-html -->
          <span class="text-sm text-gray-700">{{ $t("municipality.municipality_type") }}</span>
        </div>
        <span class="text-right text-sm font-bold text-gray-900">
          {{
            municipalityTypeLabel ||
            (municipality.municipality_type === "big_city"
              ? $t("municipality.municipality_type.major_city")
              : $t("municipality.municipality_type.minor_city"))
          }}
        </span>
      </div>

      <div v-if="municipality.climate_region_type" class="flex items-start justify-between gap-4">
        <div class="flex shrink-0 items-center gap-2">
          <img src="~/assets/icons/icon_klimachecker.svg" alt="" class="h-5 w-5 opacity-60" />
          <span class="text-sm text-gray-700">{{ $t("municipality.climate_region_type") }}</span>
        </div>
        <span class="min-w-0 text-right text-sm font-bold wrap-anywhere text-gray-900">
          {{ municipality.climate_region_type }}
        </span>
      </div>

      <div v-if="municipality?.localteam_id?.date_created" class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <img src="~/assets/icons/icon_team.svg" class="h-5 w-5 opacity-60" />
          <span class="text-sm text-gray-700">{{ $t("municipality.localteam_founded") }}</span>
        </div>
        <span class="text-right text-sm font-bold text-gray-900">
          {{
            new Date(municipality.localteam_id.date_created).toLocaleDateString($locale, {
              timeZone: "Europe/Berlin",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            })
          }}
        </span>
      </div>

      <div v-if="municipalityScore?.score_total">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <img
              src="~/assets/icons/icon_evaluation_criteria.svg"
              alt=""
              class="slk-sector-detail-icon slk-theme-icon--light h-5 w-5 opacity-60"
            />
            <img
              src="~/assets/icons/icon_evaluation_criteria-dark.svg"
              alt=""
              class="slk-sector-detail-icon slk-theme-icon--dark h-5 w-5 opacity-60"
            />
            <span class="text-right text-sm font-medium text-gray-700">{{ $t("municipality.overall_score") }}</span>
          </div>
          <span class="text-sm font-bold" :class="`text-${getScorePercentageColor(municipalityScore.score_total)}`">
            {{ Math.round(Number(municipalityScore.score_total) * 10) / 10 }}%
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Municipality, MunicipalityScore } from "~/types/components/municipality";

import { cmsImageUrl } from "~/shared/webImage";
import { imageCreditParts } from "~/utils/dataAttribution";
import majorCity from "~/assets/images/major-city-dark.svg?raw";
import minorCity from "~/assets/images/minor-city-dark.svg?raw";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import { getScorePercentageColor } from "~/shared/utils";
import { overwriteSvgStyles } from "~/shared/svg-logic";
const { $t, $locale } = useNuxtApp();

const MunicipalitySvg = ref("");

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});
md.linkify.set({ fuzzyLink: false });

const defaultLinkOpenRenderer =
  md.renderer.rules.link_open || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx]?.attrSet("target", "_blank");
  tokens[idx]?.attrSet("rel", "noopener noreferrer");
  return defaultLinkOpenRenderer(tokens, idx, options, env, self);
};

const markdownAllowedAttributes = {
  ...sanitizeHtml.defaults.allowedAttributes,
  a: [...(sanitizeHtml.defaults.allowedAttributes.a || []), "target", "rel"],
};

function renderMarkdown(value: string | null | undefined) {
  return md.render((value || "").replace(/<br\s*\/?>/gi, "\n"));
}

const props = defineProps<{
  municipality: Municipality;
  municipalityScore?: MunicipalityScore;
  municipalityTypeLabel?: string;
}>();

const municipality = computed(() => props.municipality);
const credits = computed(() => imageCreditParts(municipality.value.image_credits));
const { clientDirectusUrl } = useRuntimeConfig().public;
const failedTeaser = ref<string | null>(null);
const teaser = computed(() => {
  const id = municipality.value.image;
  if (!id) return null;
  const url = cmsImageUrl(clientDirectusUrl, id, 800);
  return url === failedTeaser.value ? null : url;
});

onMounted(async () => {
  MunicipalitySvg.value = await overwriteSvgStyles(
    props.municipality.municipality_type === "big_city" ? majorCity : minorCity,
    {
      st0: "fill-white",
      st1: "fill-black",
    },
  );
});
</script>

<style scoped>
@media (hover: hover) {
  .municipality-teaser:not(:hover):not(:focus-within) figcaption {
    opacity: 0;
    pointer-events: none;
  }
}
</style>
