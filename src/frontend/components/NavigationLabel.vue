<template>
  <span
    class="navigation-label"
    :style="{ '--nav-color': item.text_color ?? undefined, '--nav-color-dark': item.text_color_dark ?? undefined }"
  >
    <span v-if="item.icon && !hideIcon" class="mr-1.5 inline-block size-4 align-text-bottom" aria-hidden="true">
      <Icon :icon="item.icon" class="size-full" />
    </span>
    <img v-else-if="image" :src="image" class="mr-2 inline-block h-4 w-auto align-text-bottom" alt="" />
    {{ translatedNavigationLabel(item, $translateDynamic) }}
  </span>
</template>

<script setup lang="ts">
import { Icon } from "@iconify/vue";
import translatedNavigationLabel from "~/shared/translatedNavigationLabel";
import type { NavigationItem } from "~/types/components/navigation";

defineProps<{ item: NavigationItem; image?: string | undefined; hideIcon?: boolean }>();
const { $translateDynamic } = useNuxtApp();
</script>

<style scoped>
.navigation-label {
  color: var(--nav-color, inherit);
}
html[data-theme="staedteChallengeDark"] .navigation-label {
  color: var(--nav-color-dark, var(--nav-color, inherit));
}
</style>
