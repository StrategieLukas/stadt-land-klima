<template>
  <div v-if="pageView === PV.LOCKED && lockedMunicipality">
    <NuxtLink :to="backHref" class="font-heading text-h4 text-light-blue"> ← {{ backLabel }} </NuxtLink>
    <article class="mt-5 mb-8">
      <MunicipalityDetailHero
        :name="lockedMunicipality.name"
        :introduction="$t('municipality.hero.locked_introduction')"
      />
      <div class="grid w-full gap-6 lg:grid-cols-3 lg:gap-8">
        <MunicipalityLockedAssessment :catalog-version="selectedCatalogVersion.name" class="lg:col-span-2" />
        <div class="min-w-0 lg:col-start-3 lg:row-span-3 lg:row-start-1">
          <div class="space-y-6 lg:sticky lg:top-24">
            <DetailMunicipalityQuickInfoDesktop
              :municipality="lockedMunicipality"
              :municipality-type-label="slzArea?.prefix ?? ''"
            />
            <MunicipalityDetailActions :municipality="lockedMunicipality" />
          </div>
        </div>
        <MunicipalityProjects
          v-if="lockedProjects.length"
          :projects="lockedProjects"
          :municipality-name="lockedMunicipality.name"
          grid
          class="min-w-0 lg:col-span-2"
        />
        <div class="min-w-0 lg:col-span-2">
          <MunicipalityActionBox
            :title="$t('localteam.support')"
            :description="$t('municipality.callout.support_body', { ':name': lockedMunicipality.name })"
            icon="mdi:account-group-outline"
            tone="orange"
          >
            <CanonicalButton
              :href="localteamContactHref(lockedMunicipality.name)"
              :label="$t('localteam.contact_action')"
              icon-slug="mdi:email-outline"
              color="orange"
            />
            <CanonicalButton
              :label="copiedState.public ? $t('generic.link_copied') : $t('generic.copy_link')"
              :icon-slug="copiedState.public ? 'mdi:check' : 'mdi:content-copy'"
              color="orange"
              @click="copyShareLink('public')"
            />
          </MunicipalityActionBox>
          <LocalGroupLinks :groups="localGroups" invite />
        </div>
      </div>
    </article>
    <NearbyMunicipalitiesCarousel
      v-if="lockedMunicipality.ars"
      :ars="lockedMunicipality.ars"
      :catalog-version-id="selectedCatalogVersion.id"
      :catalog-version-name="selectedCatalogVersion.name"
      class="my-8"
    />
    <NuxtLink :to="backHref" class="font-heading text-h4 text-light-blue"> ← {{ backLabel }} </NuxtLink>
  </div>

  <!-- RATED_*: all states that render <detail-municipality> -->
  <div v-else-if="isRatedView && directusData.municipalityScore">
    <!-- RATED_DRAFT: unlocked draft preview — share banner with copy button -->
    <div
      v-if="pageView === PV.RATED_DRAFT"
      class="mb-6 flex items-start gap-3 border border-(--slk-border) bg-(--slk-orange-tint) p-4"
    >
      <Icon icon="mdi:eye-outline" class="mt-0.5 h-6 w-6 shrink-0 text-(--slk-orange)" :ariaHidden="true" />
      <div class="min-w-0 flex-1">
        <p class="mb-1 font-heading text-base leading-snug font-bold text-gray">
          Vorschau: „{{ directusData.municipalityScore.municipality.name }}“
        </p>
        <p class="mb-3 text-sm leading-snug text-mid-gray">
          {{ $t("municipalities.preview_text") }}
        </p>
        <CanonicalButton
          :label="copiedState.draft ? $t('generic.link_copied') : $t('municipality.preview.share')"
          :icon-slug="copiedState.draft ? 'mdi:check' : 'mdi:share-variant-outline'"
          color="orange"
          @click="copyShareLink('draft')"
        />
      </div>
    </div>
    <!-- Outdated catalog notice -->
    <div
      v-else-if="pageView === PV.RATED_OUTDATED"
      data-testid="older-assessment"
      class="mt-2 mb-6 flex items-start gap-3 border border-(--slk-border) bg-(--slk-blue-tint) p-4"
    >
      <Icon icon="mdi:information-outline" class="mt-0.5 h-6 w-6 shrink-0 text-(--slk-blue)" :ariaHidden="true" />
      <div class="min-w-0 flex-1">
        <p class="mb-1 font-heading text-base leading-snug font-bold text-gray">
          {{ $t("municipality.older.title", { ":version": selectedCatalogVersion.name }) }}
        </p>
        <p class="mb-3 text-sm leading-snug text-mid-gray">
          {{ $t(hasCurrentAssessment ? "municipality.older.body" : "municipality.older.pending") }}
        </p>
        <div class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <NuxtLink
            v-if="hasCurrentAssessment"
            :to="`/municipalities/${slug}`"
            class="text-gray underline underline-offset-4 hover:no-underline"
            >{{ $t("municipality.older.current") }} →</NuxtLink
          >
          <NuxtLink
            :to="{
              path: '/contact',
              query: {
                type: 'localteam',
                title: $t('municipality.older.subject', { ':name': directusData.municipalityScore.municipality.name }),
                content: $t('municipality.older.message', {
                  ':name': directusData.municipalityScore.municipality.name,
                }),
              },
            }"
            class="text-gray underline underline-offset-4 hover:no-underline"
            >{{ $t("localteam.contact_action") }} →</NuxtLink
          >
        </div>
      </div>
    </div>
    <NuxtLink :to="backHref" class="font-heading text-h4 text-light-blue"> ← {{ backLabel }} </NuxtLink>
    <article class="mt-5 mb-8">
      <detail-municipality
        :key="directusData.municipalityScore.id"
        :municipality-score="directusData.municipalityScore"
        :ratings-by-sector="directusData.ratingsBySector ?? {}"
        :sectors="directusData.sectors ?? []"
        :local-groups="localGroups"
      ></detail-municipality>
    </article>

    <!-- CTA block based on rating completeness -->
    <div class="mb-8">
      <!-- RATED_COMPLETE (all measures rated): contact / feedback -->
      <MunicipalityActionBox
        v-if="pageView === PV.RATED_COMPLETE"
        :title="$t('localteam.join')"
        :description="
          $t('municipality.callout.join_body', { ':name': directusData.municipalityScore.municipality.name })
        "
        icon="mdi:account-group-outline"
        tone="green"
      >
        <CanonicalButton
          :href="
            localteamRegistrationHref(
              directusData.municipalityScore.municipality.ars,
              directusData.municipalityScore.municipality.name,
              'join',
            )
          "
          :label="$t('localteam.join')"
          icon-slug="icon_team"
          color="dark-green"
        />
        <CanonicalButton
          :href="`/contact?title=${encodeURIComponent('Feedback zu ' + directusData.municipalityScore.municipality.name)}&type=suggestion&content=${encodeURIComponent('Kommune: ' + directusData.municipalityScore.municipality.name + '\nLink: /municipalities/' + route.params.slug + '\n\nMein Feedback:\n')}`"
          :label="$t('feedback.give')"
          icon-slug="mdi:message-outline"
          color="dark-green"
        />
      </MunicipalityActionBox>

      <!-- RATED_DRAFT: help the team complete the rating -->
      <MunicipalityActionBox
        v-else-if="pageView === PV.RATED_DRAFT"
        :title="$t('localteam.support')"
        :description="
          $t('municipality.callout.support_body', { ':name': directusData.municipalityScore.municipality.name })
        "
        icon="mdi:account-group-outline"
        tone="orange"
      >
        <CanonicalButton
          :href="
            localteamRegistrationHref(
              directusData.municipalityScore.municipality.ars,
              directusData.municipalityScore.municipality.name,
            )
          "
          :label="$t('localteam.support')"
          icon-slug="icon_team"
          color="orange"
        />
      </MunicipalityActionBox>

      <!-- RATED_OUTDATED: encourage update to current catalog -->
      <MunicipalityActionBox
        v-else-if="pageView === PV.RATED_OUTDATED && !hasCurrentAssessment"
        :title="$t('search.rating.update')"
        :description="
          $t('municipality.callout.update_body', {
            ':name': directusData.municipalityScore.municipality.name,
            ':catalog': selectedCatalogVersion.name,
          })
        "
        icon="mdi:history"
        tone="orange"
      >
        <CanonicalButton
          :href="`/contact?title=${encodeURIComponent('Bewertung aktualisieren: ' + directusData.municipalityScore.municipality.name)}&type=localteam&content=${encodeURIComponent('Ich möchte das Lokalteam in ' + directusData.municipalityScore.municipality.name + ' dabei unterstützen, die Bewertung auf den aktuellen Maßnahmenkatalog zu aktualisieren.\n\nMeine Kontaktdaten:\n')}`"
          :label="$t('localteam.contact_action')"
          icon-slug="mdi:email-outline"
          color="orange"
        />
      </MunicipalityActionBox>
    </div>

    <NearbyMunicipalitiesCarousel
      v-if="directusData.municipalityScore.municipality.ars"
      :ars="directusData.municipalityScore.municipality.ars ?? undefined"
      :catalog-version-id="selectedCatalogVersion.id"
      :catalog-version-name="selectedCatalogVersion.name"
      class="my-8"
    />
    <NuxtLink :to="backHref" class="font-heading text-h4 text-light-blue"> ← {{ backLabel }} </NuxtLink>
  </div>

  <!-- LOADING: waiting for Stadt-Land-Zahl look-up -->
  <div v-else-if="pageView === PV.LOADING" class="mt-10 animate-pulse">
    <div class="mb-8 h-5 w-40 rounded-sm bg-gray-200"></div>
    <div class="relative mb-3 flex items-stretch gap-4 bg-rating-0/10 py-5 pr-4 pl-10">
      <div class="mt-6 h-8 w-8 shrink-0 rounded-sm bg-gray-300"></div>
      <div class="grow space-y-2 pt-2">
        <div class="h-8 w-64 rounded-sm bg-gray-300"></div>
        <div class="h-4 w-32 rounded-sm bg-gray-200"></div>
      </div>
    </div>
    <div class="mb-6 h-12 w-full rounded-sm bg-gray-200"></div>
    <div class="mt-6 space-y-4">
      <div class="h-36 w-full rounded-sm bg-gray-100 shadow-list"></div>
      <div class="h-16 w-full rounded-sm bg-gray-100 shadow-list"></div>
      <div class="h-16 w-full rounded-sm bg-gray-100 shadow-list"></div>
    </div>
  </div>

  <!-- SLZ_FOUND: no score, area found in Stadt-Land-Zahl (ARS-based page) -->
  <div v-else-if="pageView === PV.SLZ_FOUND && slzArea && unratedMunicipality">
    <NuxtLink :to="backHref" class="font-heading text-h4 text-light-blue"> ← {{ backLabel }} </NuxtLink>
    <article class="mt-5 mb-8">
      <MunicipalityDetailHero :name="slzArea.name" :introduction="$t('municipality.hero.unrated_introduction')" />
      <div class="grid w-full gap-6 lg:grid-cols-3 lg:gap-8">
        <div class="lg:col-span-2">
          <MunicipalityActionBox
            v-if="hasLocalteam"
            :title="$t('localteam.support')"
            :description="$t('municipality.callout.support_body', { ':name': slzArea.name })"
            icon="mdi:account-group-outline"
            tone="orange"
          >
            <CanonicalButton
              :href="localteamRegistrationHref(slzArea.ars, slzArea.name)"
              :label="$t('localteam.support')"
              icon-slug="icon_team"
              color="orange"
            />
          </MunicipalityActionBox>
          <MunicipalityActionBox
            v-else
            :title="$t('localteam.create')"
            :description="$t('municipality.callout.found_body', { ':name': slzArea.name })"
            icon="mdi:map-marker-plus-outline"
            tone="green"
          >
            <CanonicalButton
              :href="`/register_localteam?ars=${slzArea.ars}&name=${encodeURIComponent(slzArea.name)}`"
              :label="$t('localteam.create_now')"
              icon-slug="icon_location_green_marker"
              color="dark-green"
            />
          </MunicipalityActionBox>
          <LocalGroupLinks :groups="localGroups" invite />
        </div>
        <div class="pb-4 lg:col-span-1">
          <div class="space-y-6 lg:sticky lg:top-24">
            <DetailMunicipalityQuickInfoDesktop
              :municipality="unratedMunicipality"
              :municipality-type-label="slzArea.prefix"
            />
            <div class="rounded-xs border border-(--slk-border) bg-(--slk-blue-tint) p-4 shadow-list">
              <CanonicalButton
                :href="`/data/${slzArea.ars}`"
                :label="$t('stats.title')"
                icon-slug="icon_evaluation_criteria"
                color="dark"
                class="w-full"
              />
            </div>
          </div>
        </div>
      </div>
    </article>
    <NearbyMunicipalitiesCarousel
      v-if="slzArea.ars"
      :ars="slzArea.ars"
      :catalog-version-id="selectedCatalogVersion.id"
      :catalog-version-name="selectedCatalogVersion.name"
      class="my-8"
    />
    <NuxtLink :to="backHref" class="font-heading text-h4 text-light-blue"> ← {{ backLabel }} </NuxtLink>
  </div>

  <!-- Municipality lookup failed, but the curated area has local groups. -->
  <div v-else-if="missing && groupData?.area && localGroups.length" class="my-8">
    <NuxtLink :to="backHref" class="font-heading text-h4 text-light-blue"> ← {{ backLabel }} </NuxtLink>
    <MunicipalityDetailHero :name="groupData.area.name" :introduction="$t('municipality.hero.unrated_introduction')" />
    <LocalGroupLinks :groups="localGroups" invite />
  </div>

  <!-- Case 3: Not found anywhere -->
  <div v-else>
    <NuxtLink :to="backHref" class="font-heading text-h4 text-light-blue"> ← {{ backLabel }} </NuxtLink>
    <waving-banner>
      {{ $t("municipality_missing") }}
    </waving-banner>
  </div>
</template>

<script setup lang="ts">
import { previewPercent } from "~/shared/socialPreview";
import type { Municipality } from "~/types/components/municipality";
import { Icon } from "@iconify/vue";
import { useMunicipalityPageState } from "~/composables/useMunicipalityPageState";
import { useReferrer } from "~/composables/useReferrer";
import { LocalGroupsResponseSchema, MunicipalityArsSchema } from "~/shared/contracts/localGroups";
import { getStateFromArs } from "~/shared/utils";
import { municipalitySize } from "~/shared/municipalityClassification";
import { MunicipalityPageSchema } from "~/shared/contracts/municipality";
import { parseGeoCenter } from "~/shared/contracts/geometry";
import { routeSlug, singleRouteValue } from "~/shared/routeValues";
import { localteamContactHref, localteamRegistrationHref } from "~/utils/localteamContact";
const fetchContent = useContentFetch();

const { $t } = useNuxtApp();
const router = useRouter();
const route = useRoute();
const slug = routeSlug(route.params.slug);
if (!slug) throw createError({ statusCode: 404, statusMessage: "Municipality not found" });

// Guard against browser devtools / extension source-map requests like "installHook.js.map"
// Municipality slugs are always lowercase alphanumeric + hyphens and never contain dots.
if (typeof route.params.slug === "string" && route.params.slug.includes(".")) {
  throw createError({ statusCode: 404, statusMessage: "Not Found" });
}

// Remount for catalog/preview changes so children that capture initial props
// update too. This uses the caller's own URL, never a stored Directus credential.
definePageMeta({ key: (route) => route.fullPath });
const suppliedPreview = route.query.preview === "true" ? route.query.preview_token : route.query.preview;
const previewToken = typeof suppliedPreview === "string" ? suppliedPreview : "";
const municipalityPath = encodeURIComponent(slug);
// useId is SSR/hydration-stable and changes with each page instance. Never use
// the raw token as an async-data key or reuse a previous authorized navigation.
const pageDataKey = `municipality-page-${useId()}`;
const loadPage = async (preview: boolean) =>
  MunicipalityPageSchema.parse(
    await fetchContent(
      preview ? `/api/previews/municipality/${municipalityPath}` : `/api/public/municipalities/${municipalityPath}`,
      {
        query: { v: singleRouteValue(route.query.v) },
        ...(preview ? { headers: { "x-preview-token": previewToken } } : {}),
      },
    ),
  );
const { data: pageData, error: pageDataError } = await useAsyncData(pageDataKey, () => loadPage(!!previewToken), {
  getCachedData: (key, app) => {
    if (!app.isHydrating) return undefined;
    const result = MunicipalityPageSchema.safeParse(app.payload.data[key]);
    return result.success ? result.data : undefined;
  },
});
onUnmounted(() => {
  clearNuxtData(pageDataKey);
});
// Invalid preview credentials show only the public page, while the API
// itself rejects them. Upstream failures must not silently become public data.
if (pageDataError.value?.status === 404 && previewToken) {
  pageData.value = await loadPage(false);
} else if (pageDataError.value) {
  const statusCode = pageDataError.value.status === 503 ? 503 : 502;
  throw createError({ statusCode, statusMessage: "Municipality data unavailable" });
}
if (!pageData.value) throw createError({ statusCode: 502, statusMessage: "Municipality data unavailable" });
const selectedCatalogVersion = pageData.value.selectedCatalogVersion;
const hasCurrentAssessment = pageData.value.hasCurrentAssessment;
const directusData = pageData.value.directusData;
const previewAuthorized = pageData.value.previewAuthorized;
const directusMuniBySlug = ref(pageData.value.municipality);
const directusMuniByArs = ref(pageData.value.municipality?.localteam_id ? pageData.value.municipality : null);
const { backHref, backLabel } = useReferrer(
  computed(() => `/municipalities?v=${selectedCatalogVersion.name}`),
  computed(() => $t("municipality.back_label")),
);

// Change the URL to match the catalog version, if it didn't to begin with
if (import.meta.client && route.query.v != selectedCatalogVersion.name) {
  onMounted(() => {
    if (missing) return;
    void router.replace({ query: { ...route.query, v: selectedCatalogVersion.name }, hash: route.hash });
  });
}

// Prefer the official area code over a potentially ambiguous municipality name.
const municipalityArs = MunicipalityArsSchema.safeParse(directusMuniBySlug.value?.ars);
const slzAreaLookup = useAsyncData(`slz-area-${slug}`, async () => {
  const identity = directusMuniBySlug.value;
  if (
    directusData.municipalityScore ||
    (municipalityArs.success && identity?.state && identity.population && identity.geolocation)
  )
    return null;
  try {
    const data = await $fetch("/api/area-by-slug", {
      query: { slug: municipalityArs.data ?? slug },
    });
    if (data?.name && (!municipalityArs.success || data.ars === municipalityArs.data)) {
      const stateArea = data.contained_by?.find((area) => area.level === 2);
      return {
        name: data.name,
        prefix: data.prefix ?? "",
        state: stateArea?.name ?? data.state ?? null,
        ars: data.ars ?? slug!,
        population: data.data_products?.population_data?.population ?? data.population ?? null,
        isMunicipality: data.is_reasonable_for_municipal_rating ?? data.isReasonableForMunicipalRating ?? false,
        geo_center: parseGeoCenter(data.geo_center ?? data.geoCenter),
      };
    }
    return null;
  } catch {
    return null;
  }
});

const { data: slzArea, pending: slzPending } = await slzAreaLookup;

// Reuse the rated municipality facts card without inventing a score.
const unratedMunicipality = computed<Municipality | null>(() => {
  const area = slzArea.value;
  if (!area) return null;
  const municipality = directusMuniBySlug.value;
  return {
    ...municipality,
    id: municipality?.id ?? area.ars,
    name: area.name,
    slug,
    ars: area.ars,
    state: area.state,
    population: area.population,
    size_class: area.isMunicipality ? municipalitySize(area.population) : null,
    geolocation: area.geo_center ? { type: "Point", coordinates: [area.geo_center.lon, area.geo_center.lat] } : null,
  };
});

const {
  pageView,
  isRatedView,
  hasLocalteam,
  PAGE_VIEWS: PV,
} = useMunicipalityPageState({
  directusData,
  selectedCatalogVersion,
  directusMuniBySlug,
  slzArea,
  slzPending,
  directusMuniByArs,
  previewAuthorized,
});

const ars = MunicipalityArsSchema.safeParse(municipalityArs.data ?? slzArea.value?.ars);
const lockedMunicipality = computed<Municipality | null>(() => {
  const identity = directusMuniBySlug.value;
  if (pageView.value !== PV.LOCKED || !identity) return null;
  const area = unratedMunicipality.value;
  const population = identity.population ?? area?.population;
  return {
    ...identity,
    ars: ars.data,
    state: identity.state ?? area?.state ?? getStateFromArs(ars.data),
    population,
    size_class: identity.population != null ? municipalitySize(identity.population) : area?.size_class,
    geolocation: identity.geolocation ?? area?.geolocation,
  };
});
const lockedProjects = useMunicipalityProjects(lockedMunicipality.value?.name);

// Only use a curated alias when the route would otherwise return 404.
const missing = pageView.value === PV.NOT_FOUND && !directusMuniBySlug.value;
const groupSelector = ars.success ? ars.data : missing ? slug : null;
const { data: groupData } = await useAsyncData(`municipality-local-groups-${groupSelector}`, async () => {
  if (!groupSelector) return { area: null, groups: [] };
  try {
    return LocalGroupsResponseSchema.parse(
      await $fetch(`/api/public/local-groups/${encodeURIComponent(groupSelector)}`, { timeout: 2000 }),
    );
  } catch {
    return { area: null, groups: [] };
  }
});
const localGroups = computed(() => groupData.value?.groups ?? []);
const noindexPath = useState<string | null>("slk-noindex-path", () => null);
if (!missing && noindexPath.value === route.path) noindexPath.value = null;
if (missing) {
  if (!groupData.value?.area || !groupData.value.groups.length) {
    throw createError({ statusCode: 404, statusMessage: "Municipality not found", fatal: true });
  }
  noindexPath.value = route.path;
  if (import.meta.server) {
    const event = useRequestEvent();
    if (event) setResponseStatus(event, 404);
    useResponseHeader("X-Robots-Tag").value = "noindex, nofollow, noarchive";
  }
}

// Copy-to-clipboard state for share buttons
const copiedState = reactive({ public: false, draft: false });
function copyShareLink(key: "public" | "draft") {
  if (import.meta.client) {
    const url = new URL(window.location.href);
    if (key === "public") url.search = new URLSearchParams({ v: selectedCatalogVersion.name }).toString();
    void navigator.clipboard.writeText(url.href).then(() => {
      copiedState[key] = true;
      setTimeout(() => {
        copiedState[key] = false;
      }, 2000);
    });
  }
}

// MetaTags
const pageTitle =
  directusData?.municipalityScore?.municipality?.name ??
  lockedMunicipality.value?.name ??
  slzArea.value?.name ??
  groupData.value?.area?.name ??
  slug;
const title = ref(pageTitle);
const seoText = useSeoText();
const { $locale } = useNuxtApp();
usePageSeo({
  title,
  description: () =>
    lockedMunicipality.value
      ? $t("municipalities.preview_locked")
      : seoText("seo.municipality.description", { ":name": title.value }),
  imageAlt: () => {
    const score = directusData?.municipalityScore;
    if (!score?.published || Number(score.percentage_rated) < 100 || score.municipality.status !== "published")
      return title.value;
    return seoText("seo.preview.score_alt", {
      ":name": title.value,
      ":score": previewPercent(score.score_total ?? 0, $locale),
    });
  },
  socialImagePath: () => {
    const score = directusData?.municipalityScore;
    return score?.published === true &&
      Number(score.percentage_rated) >= 100 &&
      score.municipality.status === "published"
      ? `/api/public/municipalities/${score.municipality.slug}/social-image?${new URLSearchParams({ v: score.catalog_version.name, lang: $locale })}`
      : undefined;
  },
});
</script>
