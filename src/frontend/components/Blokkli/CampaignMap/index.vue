<template>
  <div :id="'block-' + uuid" class="campaign-map min-w-0">
    <svg v-if="shape" viewBox="0 0 500 500" class="mx-auto w-full max-w-lg" :aria-label="shape.name" role="img">
      <path :d="shape.path" fill="currentColor" class="text-stats-dark" fill-rule="evenodd" />
      <g
        v-for="point in markers"
        :key="point.slug"
        :transform="'translate(' + point.x + ',' + point.y + ')'"
        class="cursor-pointer"
        @click="town = point.name"
      >
        <title>{{ point.name }} · {{ point.complete ? $t("campaign.complete") : $t("campaign.progress") }}</title>
        <circle r="13" fill="transparent" />
        <circle v-if="town === point.name" r="13" stroke="white" fill="none" stroke-width="3" />
        <circle
          :r="point.complete ? 8 : 6"
          :fill="point.complete ? '#AFCA0B' : '#006e94'"
          stroke="white"
          stroke-width="2.5"
        />
      </g>
    </svg>
    <div v-if="rows.length" class="mb-3 flex flex-wrap gap-4 text-sm">
      <span class="flex items-center gap-2"
        ><span class="size-3 rounded-full bg-light-green"></span>{{ $t("campaign.complete") }}</span
      >
      <span class="flex items-center gap-2"
        ><span class="size-3 rounded-full border-2 border-stats-dark"></span>{{ $t("campaign.progress") }}</span
      >
    </div>
    <p
      v-if="props.caption || editing"
      v-blokkli-editable:caption
      class="mb-4 text-sm leading-relaxed"
      v-text="props.caption"
    />
    <label class="block font-bold"
      >{{ $t("campaign.choose") }}
      <select v-model="town" class="select mt-2 w-full font-normal" :disabled="editing || !rows.length">
        <option value="">{{ $t("campaign.choose") }}</option>
        <option v-for="row in rows" :key="row.municipality.slug" :value="row.municipality.name">
          {{ row.municipality.name }} · {{ row.published ? $t("campaign.complete") : $t("campaign.progress") }}
        </option>
      </select>
    </label>
    <p v-if="catalog" class="mt-2 text-sm">{{ $t("campaign.catalog") }} {{ catalog }}</p>
    <p v-if="status === 'error'" role="status">{{ $t("campaign.unavailable") }}</p>
    <p v-else-if="status === 'success' && !rows.length">{{ $t("campaign.empty") }}</p>
  </div>
</template>
<script setup lang="ts">
import { campaignTown } from "~/utils/campaign";
import { campaignGeometry } from "~/utils/campaignGeometry";
const props = defineProps<{ caption?: string }>();
const editing = import.meta.blokkliEditing;
const { uuid, options } = defineBlokkli({
  bundle: "campaign_map",
  propsFieldMapping: { caption: { name: "caption", type: "editable" } },
  options: { region: { type: "text", label: "Bundesland (ARS, 01–16)", default: "05" } },
  editor: {
    editTitle: (el) => el.textContent?.trim(),
    mockProps: () => {
      return { caption: "" };
    },
  },
});
const town = inject(campaignTown, ref(""));
const shape = computed(() => campaignGeometry(options.value.region));
const { rows, catalog, status } = useCampaignData(() => options.value.region);
const markers = computed(() =>
  rows.value
    .flatMap((row) => {
      const coords = row.municipality.geolocation?.coordinates;
      if (!coords || !shape.value) return [];
      const point = shape.value.project(coords);
      if (point.x < 0 || point.x > 500 || point.y < 0 || point.y > 500) return [];
      return [{ ...point, slug: row.municipality.slug, name: row.municipality.name, complete: row.published }];
    })
    .sort((a, b) => Number(a.name === town.value) - Number(b.name === town.value)),
);
</script>
