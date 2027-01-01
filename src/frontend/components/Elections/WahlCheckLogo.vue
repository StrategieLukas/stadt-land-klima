<template>
  <img v-if="customLogoUrl" :src="customLogoUrl" :alt="alt" :class="resolvedLogoClass" />
  <template v-else-if="fallback === 'full'">
    <img src="~/assets/images/Stadt-Land-Klima-Logo.svg" :alt="alt" :class="[fallbackClass, 'dark:hidden']" />
    <img
      src="~/assets/images/Stadt-Land-Klima-Logo-dark.svg"
      :alt="alt"
      :class="[fallbackClass, 'hidden dark:block']"
    />
  </template>
  <img
    v-else-if="fallback === 'flower'"
    src="~/assets/images/Stadt-Land-Klima-Blume.svg"
    :alt="alt"
    :class="fallbackClass"
  />
  <img
    v-else-if="fallback === 'wahlcheck'"
    :src="isDark && !isLocalzero ? wahlcheckLogoDark : wahlcheckLogo"
    :alt="alt"
    :class="fallbackClass"
  />
</template>

<script setup lang="ts">
import { cmsImageUrl } from "~/shared/webImage";
import { computed } from "vue";
import wahlcheckLogo from "~/assets/images/Klima-Wahlcheck-Logo.svg";
import wahlcheckLogoDark from "~/assets/images/Klima-Wahlcheck-Logo-dark.svg";

const { isDark } = useTheme();
const { isLocalzero } = useWahlcheckTheme();

const props = withDefaults(
  defineProps<{
    logo?: string | { id?: string | null | undefined } | null | undefined;
    fallback?: "full" | "flower" | "wahlcheck" | "none" | undefined;
    alt?: string | undefined;
    logoClass?: string | undefined;
    fallbackClass?: string | undefined;
  }>(),
  {
    logo: null,
    fallback: "none",
    alt: "",
    logoClass: "",
    fallbackClass: "",
  },
);

const config = useRuntimeConfig();

const logoId = computed(() => {
  if (!props.logo) return null;
  if (typeof props.logo === "string") return props.logo;
  return props.logo.id || null;
});

const customLogoUrl = computed(() => {
  if (!logoId.value) return null;
  const directusUrl = config.public.clientDirectusUrl || "http://127.0.0.1:8081";
  return cmsImageUrl(directusUrl, logoId.value, 960);
});

const resolvedLogoClass = computed(() => props.logoClass || props.fallbackClass);
</script>
