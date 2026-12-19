<template>
  <section class="mb-8 border border-(--slk-border) bg-(--slk-surface) p-4 sm:p-6" data-testid="practice">
    <div class="mx-auto max-w-3xl">
      <span v-if="complete" class="slk-badge slk-badge--success inline-flex items-center gap-1">
        <Icon icon="mdi:medal-outline" :ariaHidden="true" class="h-5 w-5" />
        {{ $t("practice.badge") }}
      </span>
      <span v-else class="slk-badge slk-badge--info">{{ $t("practice.example") }}</span>
      <h2 ref="heading" tabindex="-1" class="mt-2 mb-3 scroll-mt-24 font-heading text-3xl font-bold text-green">
        {{ $t(complete ? "practice.success" : "practice.title") }}
      </h2>
      <template v-if="!complete">
        <p>{{ $t("practice.goal") }}</p>
        <blockquote class="my-4 border-l-4 border-light-green bg-(--slk-surface-subdued) p-4">
          <p>{{ $t("practice.evidence") }}</p>
          <footer class="mt-2 text-sm text-(--slk-text-muted)">{{ $t("practice.source") }}</footer>
        </blockquote>
        <fieldset>
          <legend class="mb-3 font-bold">{{ $t("practice.question") }}</legend>
          <div class="grid gap-2 sm:grid-cols-3">
            <label
              v-for="level in levels"
              :key="level.id"
              class="flex cursor-pointer items-center gap-2 rounded-xs border border-(--slk-border) p-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-green has-checked:bg-(--slk-surface-subdued)"
            >
              <input v-model="choice" type="radio" name="practice-level" :value="level.id" @change="hint = null" />
              <img :src="ratingIcons[level.id]" class="w-5" alt="" />
              <span>{{ $t(level.caption) }}</span>
            </label>
          </div>
        </fieldset>
        <p role="status" class="my-3 font-medium">{{ hint ? $t(hint) : "" }}</p>
        <CanonicalButton
          :label="$t('practice.check')"
          color="dark-green"
          icon-slug="mdi:check"
          :disabled="choice === null"
          @click="check"
        />
      </template>
      <template v-else>
        <div class="my-4 flex items-center gap-4">
          <img :src="ratingIcons[2]" class="w-8 shrink-0" alt="" />
          <p>{{ $t("practice.explanation") }}</p>
        </div>
        <p class="mb-4">{{ $t("practice.transfer") }}</p>
        <div class="flex flex-wrap gap-3">
          <CanonicalButton
            :label="$t('practice.join')"
            color="dark-green"
            href="/register_localteam"
            icon-slug="mdi:account-group-outline"
          />
          <CanonicalButton
            :label="$t('practice.repeat')"
            color="dark"
            variant="outline"
            icon-slug="mdi:replay"
            @click="reset"
          />
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Icon } from "@iconify/vue";
import ratingIcons from "~/shared/ratingIcons";
const { $t } = useNuxtApp();
const levels = [
  { id: 0, caption: "practice.none" },
  { id: 2, caption: "practice.half" },
  { id: 4, caption: "practice.all" },
] as const;
const choice = ref<0 | 2 | 4 | null>(null);
const hint = ref<"practice.low" | "practice.high" | null>(null);
const complete = ref(false);
const heading = ref<HTMLElement>();

async function check() {
  if (choice.value === null) return;
  if (choice.value !== 2) {
    hint.value = choice.value === 0 ? "practice.low" : "practice.high";
    return;
  }
  complete.value = true;
  await nextTick();
  heading.value?.focus();
}
async function reset() {
  choice.value = null;
  hint.value = null;
  complete.value = false;
  await nextTick();
  heading.value?.focus();
}
</script>
