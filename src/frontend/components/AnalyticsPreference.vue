<template>
  <label v-if="available" class="mt-2 inline-flex items-center gap-2">
    <input v-model="enabled" type="checkbox" class="checkbox border-current checkbox-xs" />
    <span>{{ $t("privacy.analytics.optional") }}</span>
  </label>
</template>

<script setup lang="ts">
const config = useRuntimeConfig();
const available = Boolean(config.public.plausibleAnalyticsUrl && config.public.plausibleAnalyticsDomain);
const preference = useAnalyticsPreference();
const enabled = computed({
  get: () => preference.value === "1",
  set: (value) => {
    window.dispatchEvent(new Event("slk:analytics-choice"));
    preference.value = value ? "1" : null;
  },
});
</script>
