<template>
  <div class="wrap-anywhere whitespace-pre-line">
    <a v-if="link" :href="link">{{ notice }}</a>
    <template v-else>{{ notice }}</template>
  </div>
</template>

<script setup lang="ts">
import { useWebsiteSettings } from "~/composables/useWebsiteSettings";

const settings = useWebsiteSettings();
const { $t } = useNuxtApp();
const notice = computed(() => settings?.value?.footer_copyright ?? $t("footer.copyright"));
const link = computed(() =>
  settings?.value?.footer_copyright
    ? settings.value.footer_copyright_url
    : "https://creativecommons.org/licenses/by-nc-sa/4.0/deed",
);
</script>
