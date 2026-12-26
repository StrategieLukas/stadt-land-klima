<template>
  <section
    v-if="items.length"
    class="mb-6 rounded-xs border border-(--slk-border) bg-(--slk-surface) p-4"
    data-testid="rating-changes"
  >
    <h2 class="mb-2 font-heading text-h2 text-green">{{ $t("municipalities.changes.title") }}</h2>
    <ol class="divide-y divide-(--slk-border)">
      <li
        v-for="{ change, measure } in items.slice(0, expanded ? items.length : 3)"
        :key="change.at + change.measure"
        class="py-3"
      >
        <div class="mb-1 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span class="slk-badge" :class="change.after > change.before ? 'slk-badge--success' : 'slk-badge--warning'">
            {{ $t(change.after > change.before ? "municipalities.changes.up" : "municipalities.changes.down") }}
          </span>
          <time :datetime="change.at">{{ date.format(new Date(change.at)) }}</time>
        </div>
        <a :href="'#measure-' + measure.measure_id" class="font-bold underline underline-offset-2">{{
          measure.name
        }}</a>
        <div class="mt-1 flex flex-wrap items-center gap-2 text-sm">
          <span v-for="(value, i) in [change.before, change.after]" :key="i" class="inline-flex items-center gap-1">
            <span v-if="i" aria-hidden="true" class="mr-1">→</span>
            <span class="sr-only">{{ $t(i ? "municipalities.changes.after" : "municipalities.changes.before") }}</span>
            <img class="h-5 w-3" :src="ratingIcons[ratingIndex(value) ?? 0]" alt="" />
            {{ $t(`measure_rating.${ratingIndex(value) ?? 0}_caption`) }}
          </span>
        </div>
      </li>
    </ol>
    <button
      v-if="items.length > 3"
      type="button"
      class="mt-2 text-sm font-bold underline"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      {{ $t(expanded ? "municipalities.changes.less" : "municipalities.changes.more") }}
    </button>
  </section>
</template>

<script setup lang="ts">
import type { RatingChange } from "~/shared/contracts/municipality";
import type { RatingsBySector } from "~/types/components/municipality";
import ratingIcons, { ratingIndex } from "~/shared/ratingIcons";
const props = defineProps<{ changes: RatingChange[]; ratings: RatingsBySector }>();
const { $t, $locale } = useNuxtApp();
const date = new Intl.DateTimeFormat($locale, { dateStyle: "medium", timeZone: "Europe/Berlin" });
const expanded = ref(false);
const items = computed(() => {
  const measures = new Map(
    Object.values(props.ratings)
      .flatMap((rows) => rows ?? [])
      .map((row) => [row.measure.id, row.measure]),
  );
  return props.changes.flatMap((change) => {
    const measure = measures.get(change.measure);
    return measure ? [{ measure, change }] : [];
  });
});
</script>
