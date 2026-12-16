<template>
  <div class="bk-main-canvas">
    <NuxtLayout>
      <NuxtPage v-slot="{ Component, route }">
        <PageComposition v-if="isCodedPage(route.path.slice(1).replace(/\/$/, ''))" :path="route.path">
          <component :is="Component" />
        </PageComposition>
        <component :is="Component" v-else />
      </NuxtPage>
    </NuxtLayout>
  </div>
</template>

<script setup lang="ts">
import { isCodedPage } from "~/shared/pageRouting";
useSiteSeo();
</script>
