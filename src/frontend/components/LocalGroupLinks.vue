<template>
  <section v-if="groups.length" class="mt-4">
    <h3 class="font-heading text-lg font-bold">{{ $t("local_groups.heading") }}</h3>
    <p v-if="invite" class="mt-1 text-sm">{{ $t("local_groups.help_rating") }}</p>
    <ul class="mt-2 flex flex-wrap gap-2">
      <li v-for="group in groups" :key="group.id" class="max-w-full">
        <a
          :href="group.url"
          class="flex h-full max-w-52 flex-col items-center justify-center gap-1 rounded-xs border border-(--slk-border) bg-(--slk-surface) px-3 py-2 text-center text-sm break-words hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <OrganisationLogo
            v-if="group.logo"
            :logo="group.logo.id"
            asset-base-url="/api/public/local-group-logos"
            :size="44"
          />
          <span>{{ group.name }} <span aria-hidden="true">↗</span></span>
        </a>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import type { LocalGroup } from "~/shared/contracts/localGroups";

defineProps<{ groups: LocalGroup[]; invite?: boolean }>();
</script>
