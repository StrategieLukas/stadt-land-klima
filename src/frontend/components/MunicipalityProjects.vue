<template>
  <div v-if="projects.length" class="rounded-xs p-2 shadow-list">
    <div class="mb-4 flex items-center gap-3 p-3">
      <img
        src="~/assets/icons/icon_invest.svg"
        alt=""
        class="slk-sector-detail-icon slk-theme-icon--light h-6 w-6 opacity-60"
      />
      <img
        src="~/assets/icons/icon_invest-dark.svg"
        alt=""
        class="slk-sector-detail-icon slk-theme-icon--dark h-6 w-6 opacity-60"
      />
      <h2 class="font-heading text-h3 text-green">
        <NuxtLink
          :to="{ path: '/projects', query: { municipality: municipalityName } }"
          class="underline-offset-4 hover:underline focus-visible:outline-2"
        >
          {{ $t("projects.title") }} <span aria-hidden="true">→</span>
        </NuxtLink>
      </h2>
    </div>
    <div class="grid gap-4" :class="{ 'sm:grid-cols-2': grid && projects.length > 1 }">
      <ProjectCard
        v-for="project in projects"
        :key="project.id"
        :horizontal="grid && projects.length === 1"
        :slug="project.slug"
        :title="project.title"
        :municipality_name="project.municipality_name ?? undefined"
        :state="project.state ?? undefined"
        :abstract="project.abstract ?? undefined"
        :author="project.author ?? undefined"
        :date="project.date"
        :image_id="project.image_id ?? undefined"
        :image_is_raster="project.image_is_raster ?? undefined"
        :organisation="project.organisation"
        :image_credits="project.image_credits"
      />
    </div>
  </div>
</template>
<script setup lang="ts">
import type { Project } from "~/types/components/content";
defineProps<{ municipalityName: string; projects: Project[]; grid?: boolean }>();
</script>
