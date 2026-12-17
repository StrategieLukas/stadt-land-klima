<template>
  <span
    class="block aspect-[345.9/121.6] max-w-full"
    :class="{ 'sm:aspect-square lg:aspect-[345.9/121.6]': responsive }"
  >
    <picture class="block h-full dark:hidden">
      <source v-if="responsive && !light" media="(640px <= width < 1024px)" :srcset="squareLogo" />
      <img
        :src="light ?? defaultLogo"
        :alt="$t('logo.alt')"
        class="h-full w-full object-contain"
        @error="failedLight = settings?.logo"
      />
    </picture>
    <picture class="hidden h-full dark:block" :class="{ 'dark:bg-white': light && !dark }">
      <source v-if="responsive && !dark && !light" media="(640px <= width < 1024px)" :srcset="squareLogoDark" />
      <img
        :src="dark ?? light ?? defaultLogoDark"
        :alt="$t('logo.alt')"
        class="h-full w-full object-contain"
        @error="onDarkError"
      />
    </picture>
  </span>
</template>

<script setup lang="ts">
import { cmsImageUrl } from "~/shared/webImage";
import { useWebsiteSettings } from "~/composables/useWebsiteSettings";
import defaultLogo from "~/assets/images/Stadt-Land-Klima-Logo.svg";
import defaultLogoDark from "~/assets/images/Stadt-Land-Klima-Logo-dark.svg";
import squareLogo from "~/assets/images/Stadt-Land-Kima-Logo_quad.png";
import squareLogoDark from "~/assets/images/Stadt-Land-Kima-Logo_quad-dark.png";

defineProps<{ responsive?: boolean }>();
const settings = useWebsiteSettings();
const { clientDirectusUrl } = useRuntimeConfig().public;
const failedLight = ref<string | null>();
const failedDark = ref<string | null>();
function source(id: string | null | undefined, failed: string | null | undefined) {
  return id && id !== failed ? cmsImageUrl(clientDirectusUrl, id, 480) : null;
}
const light = computed(() => source(settings?.value?.logo, failedLight.value));
const dark = computed(() => source(settings?.value?.logo_dark, failedDark.value));

function onDarkError() {
  if (dark.value) failedDark.value = settings?.value?.logo_dark;
  else if (light.value) failedLight.value = settings?.value?.logo;
}
</script>
