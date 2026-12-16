<template>
  <CmsPage :key="slug" :slug="slug" />
</template>
<script setup lang="ts">
import { isPageSlug } from "~/shared/pageRouting";
const route = useRoute();
const slug = route.path.slice(1).replace(/\/$/, "");
if (!isPageSlug(slug))
  throw createError({ statusCode: 404, statusMessage: "Page not found", fatal: import.meta.client });
</script>
