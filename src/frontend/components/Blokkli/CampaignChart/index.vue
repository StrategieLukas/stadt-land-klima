<template>
  <div :id="'block-' + uuid" class="min-w-0" :aria-busy="status === 'pending'">
    <h3 v-blokkli-editable:title class="mb-4 font-heading text-2xl font-bold" v-text="props.title" />
    <p v-if="status === 'error'">{{ $t("campaign.unavailable") }}</p>
    <p v-else-if="status === 'success' && !bars.length">{{ $t("campaign.empty") }}</p>
    <ul class="space-y-3" :class="{ 'min-h-28': status === 'pending' }">
      <li v-for="bar in bars" :key="bar.key" class="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-3 gap-y-1">
        <span class="wrap-break-word" :class="{ 'font-bold underline': town === bar.label }">{{ bar.label }}</span>
        <strong class="tabular-nums"
          >{{ bar.value }}<span v-if="scores" class="sr-only"> {{ $t("campaign.points") }}</span></strong
        >
        <div class="col-span-2 h-3 overflow-hidden bg-solid-black-10 dark:bg-(--slk-surface-muted)">
          <div class="h-full" :class="bar.color" :style="{ width: bar.width + '%' }" />
        </div>
      </li>
    </ul>
    <p v-if="catalog && bars.length" class="mt-3 text-xs">
      {{ $t("campaign.catalog") }} {{ catalog }} ·
      {{ scores ? $t("campaign.points") : $t("campaign.all") + " " + rows.length }}
    </p>
  </div>
</template>
<script setup lang="ts">
import { campaignTown, publishedScores } from "~/utils/campaign";
import { getScorePercentageColor } from "~/shared/utils";
const props = defineProps<{ title?: string }>();
const { $t, $locale } = useNuxtApp();
const { uuid, options } = defineBlokkli({
  bundle: "campaign_chart",
  propsFieldMapping: { title: { name: "title", type: "editable" } },
  options: {
    region: { type: "text", label: "Bundesland (ARS, 01–16)", default: "05" },
    metric: {
      type: "radios",
      label: "Messwert",
      default: "progress",
      options: { progress: "Fortschritt", score: "Punkte" },
    },
  },
  editor: {
    editTitle: (el) => el.textContent?.trim(),
    mockProps: () => {
      return { title: "" };
    },
  },
});
const town = inject(campaignTown, ref(""));
const { rows, status, catalog } = useCampaignData(() => options.value.region);
const scores = computed(() => options.value.metric === "score");
const bars = computed(() => {
  if (!rows.value.length) return [];
  if (scores.value)
    return publishedScores(rows.value).map((row) => ({
      key: row.slug,
      label: row.name,
      value: row.score.toLocaleString($locale, { maximumFractionDigits: 1 }),
      width: row.score,
      color: `bg-${getScorePercentageColor(row.score)}`,
    }));
  return [true, false].map((complete) => {
    const count = rows.value.filter((row) => row.published === complete).length;
    return {
      key: String(complete),
      label: complete ? $t("campaign.complete") : $t("campaign.progress"),
      value: count,
      width: (count / rows.value.length) * 100,
      color: complete ? "bg-light-green" : "bg-stats-dark",
    };
  });
});
</script>
