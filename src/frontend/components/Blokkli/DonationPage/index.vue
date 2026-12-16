<template>
  <section :id="'block-' + uuid" class="blokkli-block-donation-page w-full py-10 sm:py-14 lg:py-16">
    <div
      class="mx-auto grid max-w-(--breakpoint-lg) items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]"
    >
      <div class="max-w-2xl">
        <p
          v-blokkli-editable:eyebrow
          class="mb-3 text-sm font-bold text-orange uppercase"
          v-text="props.eyebrow || $t('donate.page.eyebrow')"
        />
        <h1
          v-blokkli-editable:title
          class="font-heading text-3xl leading-tight font-bold text-gray sm:text-4xl dark:text-(--slk-text-strong)"
          v-text="props.title || $t('donate.page.title')"
        />
        <p
          v-blokkli-editable:description
          class="mt-5 text-lg leading-8 text-gray-600 dark:text-(--slk-text)"
          v-text="props.description || $t('donate.page.description')"
        />
        <div class="mt-7">
          <CanonicalButton
            :label="$t('donate.page.open_betterplace')"
            :href="BETTERPLACE_PROJECT_URL"
            icon-slug="icon_hand_holding_heart"
            color="orange"
            :external="true"
          />
        </div>
      </div>

      <BetterplaceDonationWidget />
    </div>
  </section>
</template>

<script setup lang="ts">
import { BETTERPLACE_PROJECT_URL } from "~/shared/donation";

const { $t } = useNuxtApp();

const { uuid } = defineBlokkli({
  bundle: "donation_page",
  propsFieldMapping: {
    eyebrow: { name: "eyebrow", type: "editable" },
    title: { name: "title", type: "editable" },
    description: { name: "description", type: "editable" },
  },
  editor: {
    editTitle: (el) => el.textContent?.trim(),
    mockProps: () => {
      return { eyebrow: "", title: "", description: "" };
    },
  },
});
const props = defineProps<{ eyebrow?: string; title?: string; description?: string }>();
</script>
