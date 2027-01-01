<template>
  <section class="mb-8 border border-(--slk-border) bg-(--slk-surface) p-4 sm:p-6" data-testid="practice">
    <p v-if="pending" role="status">{{ $t("generic.loading") }}</p>
    <p v-else-if="!measure" role="status">{{ $t("practice.unavailable") }}</p>
    <div v-else class="mx-auto max-w-3xl wrap-anywhere">
      <span v-if="complete" class="slk-badge slk-badge--success inline-flex items-center gap-1">
        <Icon icon="mdi:medal-outline" :ariaHidden="true" class="h-5 w-5" />
        {{ $t("practice.badge") }}
      </span>
      <span v-else class="slk-badge slk-badge--info">{{ $t("practice.example") }}</span>
      <h2 ref="heading" tabindex="-1" class="mt-2 mb-3 scroll-mt-24 font-heading text-3xl font-bold text-green">
        <template v-if="complete">{{ $t("practice.success") }}</template>
        <NuxtLink
          v-else
          :to="`/measures/${measure.slug}?v=${practiceTree.catalogue}`"
          class="underline underline-offset-4"
          >{{ measure.measure_id }} · {{ $locale === "de-DE" ? measure.name : $t("practice.energy_advice") }} ({{
            practiceTree.catalogue
          }})</NuxtLink
        >
      </h2>
      <template v-if="!complete">
        <p>{{ $t("practice.goal") }}</p>
        <div class="practice-details">
          <StaticMeasureDetails :measure="measure" hide-about />
        </div>
        <div v-if="measure.description_verification" class="border-t border-(--slk-border) pt-4">
          <h3 class="font-bold">{{ $t("measure.description_verification_heading") }}</h3>
          <div class="has-long-links prose" v-html="sanitizeHtml(measure.description_verification)" />
        </div>
        <blockquote class="my-4 border-l-4 border-light-green bg-(--slk-surface-subdued) p-4">
          <p>{{ $t("practice.evidence") }}</p>
          <footer class="mt-2 text-sm text-(--slk-text-muted)">{{ $t("practice.source") }}</footer>
        </blockquote>
        <fieldset v-for="step in result.steps" :key="step" class="mb-4" :data-question="step">
          <legend class="mb-2 font-bold">{{ $translateDynamic(practiceTree.questions[step].label) }}</legend>
          <div class="flex flex-wrap gap-2">
            <label
              v-for="option in [true, false]"
              :key="String(option)"
              class="flex cursor-pointer items-center gap-2 rounded-xs border border-(--slk-border) px-4 py-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-green has-checked:bg-(--slk-surface-subdued)"
            >
              <input
                type="radio"
                :name="`practice-${step}`"
                :checked="answers[step] === option"
                @change="answer(step, option)"
              />
              {{ $t(option ? "measure_rating.dialogue.yes" : "measure_rating.dialogue.no") }}
            </label>
          </div>
        </fieldset>
        <ul class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <li
            v-for="level in practiceLevels"
            :key="level.id"
            :aria-current="result.rating === level.id ? 'true' : undefined"
            class="flex min-w-0 items-center gap-2 p-2 aria-current:bg-(--slk-surface-subdued) aria-current:font-bold aria-current:outline-2 aria-current:outline-green"
          >
            <img :src="ratingIcons[level.id]" class="w-5 shrink-0" alt="" />
            <span
              >{{ $t(level.label) }} <span class="block whitespace-nowrap">{{ level.id * 25 }} %</span></span
            >
          </li>
        </ul>
        <p role="status" class="my-3 font-medium">
          <template v-if="hint">{{ $t(hint) }}</template>
          <template v-else-if="selected">{{ $t(selected.label) }} · {{ selected.id * 25 }} %</template>
        </p>
      </template>
      <template v-else>
        <div class="my-4 flex items-center gap-4">
          <img :src="ratingIcons[3]" class="w-8 shrink-0" alt="" />
          <p>{{ $t("practice.explanation") }}</p>
        </div>
        <p class="mb-4">{{ $t("practice.transfer") }}</p>
      </template>
      <div class="flex flex-wrap gap-3">
        <CanonicalButton
          v-if="!complete"
          :label="$t('practice.check')"
          color="dark-green"
          icon-slug="mdi:check"
          :disabled="result.rating === null"
          @click="check"
        />
        <CanonicalButton
          v-else
          :label="$t('practice.join')"
          color="dark-green"
          href="/register_localteam"
          icon-slug="mdi:account-group-outline"
        />
        <CanonicalButton
          v-if="answers[practiceTree.start] !== undefined"
          :label="$t('practice.repeat')"
          color="dark"
          variant="outline"
          icon-slug="mdi:replay"
          @click="reset"
        />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Icon } from "@iconify/vue";
import ratingIcons from "~/shared/ratingIcons";
import {
  practiceLevels,
  practiceTree,
  practicePalette,
  practicePath,
  type PracticeAnswers,
  type PracticeQuestion,
} from "~/shared/ratingPractice";
import type { Measure } from "~/types/components/municipality";
import { sanitizeHtml } from "~/utils/sanitizeHtml";

type Catalogue = {
  catalogVersion: { name: string };
  measures: (Measure & { choices_rating?: string | null | undefined })[];
};
const props = defineProps<{ catalogue: Catalogue | null | undefined }>();
const { $t, $translateDynamic, $locale } = useNuxtApp();
const fetchContent = useContentFetch();
const source = shallowRef<Measure>();
// Like the questions, these translations belong to the EN_03 v1.0 exercise.
// Keep the original editorial wording in German and all live indicators.
const measure = computed(() => {
  const row = source.value;
  if (!row || $locale === "de-DE") return row;
  return {
    ...row,
    description_evaluation_criteria: $t("practice.energy_criteria"),
    description_verification: $t("practice.energy_verification"),
  };
});
const pending = ref(true);
onMounted(async () => {
  // A different catalogue may reuse this code with different criteria.
  try {
    const data =
      props.catalogue?.catalogVersion.name === practiceTree.catalogue
        ? props.catalogue
        : await fetchContent("/api/public/measures", { query: { v: practiceTree.catalogue } });
    if (data.catalogVersion.name === practiceTree.catalogue) {
      source.value = data.measures.find(
        (row) =>
          row.measure_id === practiceTree.measure &&
          row.choices_rating === practicePalette &&
          row.description_evaluation_criteria,
      );
    }
  } catch {
    source.value = undefined;
  } finally {
    pending.value = false;
  }
});

const answers = ref<PracticeAnswers>({});
const result = computed(() => practicePath(answers.value));
const selected = computed(() => practiceLevels.find((level) => level.id === result.value.rating));
const hint = ref<"practice.low" | "practice.high" | null>(null);
const complete = ref(false);
const heading = ref<HTMLElement>();

function answer(step: PracticeQuestion, value: boolean) {
  // A changed answer invalidates every subsequent decision, even on a shared branch.
  const path = result.value.steps;
  for (const later of path.slice(path.indexOf(step) + 1)) delete answers.value[later];
  answers.value[step] = value;
  hint.value = null;
}

async function check() {
  const { rating } = result.value;
  if (rating === null) return;
  if (rating !== 3) {
    hint.value = rating === 4 ? "practice.high" : "practice.low";
    return;
  }
  complete.value = true;
  await nextTick();
  heading.value?.focus();
}
async function reset() {
  answers.value = {};
  hint.value = null;
  complete.value = false;
  await nextTick();
  heading.value?.focus();
}
</script>

<style scoped>
@media (max-width: 32rem) {
  .practice-details :deep(#section-criteria figure) {
    display: none;
  }
}
</style>
