<template>
  <p v-if="home && !page" class="mx-auto prose w-full max-w-4xl self-center py-8">
    {{ $t("page_not_found") }}
  </p>
  <slot v-if="placement.showCoded && placement.codedFirst" />
  <article v-if="page && markdown && placement.showCms" class="cms-page-shell pb-6">
    <CmsHtml class="mx-auto prose max-w-3xl" :html="markdownHtml" />
  </article>
  <div v-else-if="draftRequested && !canEdit" class="cms-page-shell mx-auto max-w-3xl py-8">
    <template v-if="sessionReady">
      <p class="mb-4">{{ $t("auth.draft_login") }}</p>
      <CanonicalButton
        :label="$t('auth.internal_login')"
        icon-slug="icon_login_arrow"
        color="dark"
        @click="showLogin = true"
      />
      <AuthLoginModal :is-open="showLogin" @close="showLogin = false" />
    </template>
  </div>
  <BlokkliPageProvider
    v-else-if="page && !markdown && (placement.showCms || (canEdit && mode !== 'standard' && !blockError))"
    entity-type="pages"
    entity-bundle="page"
    :entity-uuid="page.id"
    :can-edit="canEdit && !blockError"
    :entity="page"
    class="w-full"
  >
    <template #default="{ isEditing }">
      <article v-if="placement.showCms || isEditing" class="min-w-0" :class="shell">
        <BlokkliField v-slot="{ items }" name="content" :list="pageBlocks">
          <p v-if="route.query.blokkliPreview === page.id && !items.length" role="status" class="py-8">
            {{ $t("auth.draft_empty") }}
          </p>
        </BlokkliField>
        <div
          v-if="!isEditing && route.query.blokkliPreview !== page.id && !pageBlocks.length && page.contents"
          class="prose"
          :class="home ? '' : 'mx-auto max-w-3xl'"
        >
          <template v-for="(block, index) in processedPageContent" :key="index">
            <CmsHtml v-if="block.type === 'html'" :html="block.html" />
            <OnboardingBox v-else name="Otto" :avatar-src="onboardingAvatarUrl" />
          </template>
        </div>
        <p v-if="!isEditing && showClimateCheckLink" class="mx-auto prose mt-6 max-w-3xl">
          <a href="/ki" hreflang="de">{{ seoText("seo.climate_check.profile_link") }}</a>
        </p>
      </article>
    </template>
  </BlokkliPageProvider>
  <slot v-if="placement.showCoded && !placement.codedFirst" />
</template>

<script setup lang="ts">
import { clientFailure } from "~/shared/securityLog";
import { contentDescription } from "~/shared/seo";
import { getBlokkliDataKey, mapBlokkliBlocks } from "~/shared/blokkliPersistence";
import { pagePlacement } from "~/shared/pageRouting";
import { useAuth } from "~/composables/useAuth";
import OnboardingBox from "~/components/OnboardingBox.vue";

const { slug, coded } = defineProps<{ slug: string; coded?: boolean }>();
const home = slug === "index";
const fetchContent = useContentFetch();
const renderCmsHtml = useCmsHtml();
const renderMarkdown = useCmsMarkdown();
const { $t } = useNuxtApp();
const seoText = useSeoText();
const config = useRuntimeConfig();
const { isAuthenticated, initialize } = useAuth();
const mounted = ref(false);
const canEdit = computed(() => mounted.value && isAuthenticated.value);
useBlockHashNavigation();
const showClimateCheckLink = slug === "presse" || slug === "ueber-uns";
const { data: result, error: detailError } = await useAsyncData(`page-${slug}`, () =>
  fetchContent(`/api/public/pages/${encodeURIComponent(slug)}`),
);
const page = result.value?.page;
if (!coded) {
  throwContentPageFetchError(detailError.value);
  if (!page && !home)
    throw createError({ statusCode: 404, statusMessage: "Page not found", fatal: import.meta.client });
}
if (coded && detailError.value) clientFailure("app.components.CmsPage.override.failed", detailError.value);
const mode = page?.render_mode ?? "standard";
const markdown = page?.content_source === "markdown";
const markdownHtml = computed(() => renderMarkdown(page?.markdown));
const loadBlocks = page && !markdown && (!coded || mode !== "standard");
const sessionReady = ref(false);
const showLogin = ref(false);
onMounted(async () => {
  mounted.value = true;
  if (loadBlocks) await initialize();
  sessionReady.value = true;
});
const blockResult =
  loadBlocks && page
    ? await useAsyncData(getBlokkliDataKey("pages", page.id), async () => {
        const result = await fetchContent("/api/public/blocks", {
          query: { entityUuid: page.id, entityType: "pages", fieldName: "content" },
        });
        return mapBlokkliBlocks(result.blocks);
      })
    : null;
const blockError = Boolean(blockResult?.error.value);
if (blockError) {
  clientFailure("app.components.CmsPage.blocks.failed", blockResult?.error.value);
  if (!coded) throwContentPageFetchError(blockResult?.error.value);
}
const pageBlocks = computed(() => blockResult?.data.value ?? []);
const hasContent = computed(() =>
  markdown
    ? Boolean(page?.markdown?.trim())
    : !blockError && (pageBlocks.value.some((block) => block.isVisible !== false) || Boolean(page?.contents?.trim())),
);
const route = useRoute();
const draftRequested = computed(
  () => loadBlocks && page && (route.query.blokkliEditing === page.id || route.query.blokkliPreview === page.id),
);
const editingEmptyPage = computed(
  () => canEdit.value && !markdown && !blockError && Boolean(route.query.blokkliEditing || route.query.blokkliPreview),
);
const placement = computed(() => pagePlacement(slug, mode, hasContent.value || editingEmptyPage.value));
const donation = computed(() => pageBlocks.value.find((block) => block.bundle === "donation_page"));
const shell = computed(() =>
  home ? "cms-page-shell w-full pb-8" : donation.value && pageBlocks.value.length === 1 ? "" : "cms-page-shell pb-6",
);
const onboardingAvatarUrl = computed(() => {
  const directusUrl = config.public.clientDirectusUrl || "http://127.0.0.1:8081";
  return `${directusUrl.replace(/\/+$/, "")}/assets/56a814bb-fac4-4b80-88d7-a6fc8bd71580?width=96&height=96`;
});

// Dynamically render component for [[[ONBOARDING_BOX]]] block
// Split content into blocks and inject Vue component(s)
const processedPageContent = computed(() => {
  if (!page?.contents) return [];

  const parts = page.contents.split("[[[ONBOARDING_BOX]]]");
  const blocks: ({ type: "html"; html: string } | { type: "component" })[] = [];

  parts.forEach((html, idx) => {
    if (html) blocks.push({ type: "html", html: renderCmsHtml(html) });
    if (idx < parts.length - 1) {
      blocks.push({
        type: "component",
      });
    }
  });

  return blocks;
});

if (home) usePageSeo({ title: () => seoText("seo.title") });
else if (page && !placement.value.showCoded) {
  usePageSeo({
    title: () => (donation.value ? donation.value.props.title || $t("donate.page.title") : page.name),
    description: () =>
      donation.value
        ? donation.value.props.description || $t("donate.page.description")
        : contentDescription(
            markdown ? markdownHtml.value : pageBlocks.value.length ? null : page.contents,
            pageBlocks.value,
          ),
  });
}
</script>
