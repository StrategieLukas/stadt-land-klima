<template>
  <CmsPage v-if="override" :key="slug" :slug="slug" coded>
    <slot />
  </CmsPage>
  <slot v-else />
</template>
<script setup lang="ts">
import type { SiteLayoutSchema } from "~/shared/contracts/navigation";
import type { z } from "zod";

const props = defineProps<{ path: string }>();
const slug = computed(() => props.path.slice(1).replace(/\/$/, ""));
// The default layout has already loaded this published catalogue on SSR and navigation.
const { data: layout } = useNuxtData<z.output<typeof SiteLayoutSchema>>("site-layout");
const override = computed(() =>
  layout.value?.pages.some((page) => page.slug === slug.value && page.render_mode !== "standard"),
);
</script>
