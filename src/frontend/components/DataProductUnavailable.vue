<template>
  <div class="missing-product flex flex-wrap items-center justify-between gap-4 rounded-lg border px-4 py-3">
    <div class="min-w-0 flex-1 basis-72">
      <h2 class="font-heading text-lg leading-tight font-bold">{{ title }}</h2>
      <p v-if="description" class="mt-1 line-clamp-2 text-sm leading-snug">{{ description }}</p>
      <p role="status" class="mt-1 text-sm font-semibold">
        {{ $t("data.missing.unavailable", { ":area": area }) }}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <p class="max-w-56 text-sm leading-snug">{{ $t("data.missing.prompt") }}</p>
      <CanonicalButton
        :href="contactHref"
        :label="$t('data.missing.report')"
        icon-slug="mdi:message-alert-outline"
        color="dark"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useSlzLocale } from "~/composables/useSlzLocale";
import type { Collection } from "~/types/slz-api";

const props = defineProps<{
  collection?: Collection | null | undefined;
  collectionId: string;
  ars: string;
  areaName?: string | undefined;
  section?: boolean;
}>();
const route = useRoute();
const { $t } = useNuxtApp();
const { t } = useSlzLocale();
const title = computed(() => t(props.collection?.title) || props.collectionId);
const description = computed(() => t(props.collection?.description));
const area = computed(() => props.areaName || props.ars);
const contactHref = computed(() => {
  const values = {
    ":measure": title.value,
    ":area": area.value,
    ":ars": props.ars,
    ":url": props.section ? `${route.path}#${encodeURIComponent(props.collectionId)}` : route.path,
  };
  const query = new URLSearchParams({
    type: "suggestion",
    title: $t("data.missing.subject", values).slice(0, 200),
    content: $t("data.missing.content", values),
  });
  return `/contact?${query.toString()}`;
});
</script>

<style scoped>
.missing-product {
  color: var(--slk-text, #505050);
  background: var(--slk-blue-tint, #e6f1f5);
  border-color: var(--slk-border, #d9dfd3);
  overflow-wrap: anywhere;
}
.missing-product h2 {
  color: var(--slk-blue, #006e94);
}
</style>
