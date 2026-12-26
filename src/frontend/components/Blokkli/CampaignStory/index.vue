<template>
  <div
    :id="'block-' + uuid"
    ref="root"
    class="campaign-story"
    :class="{ 'campaign-scroll': scrolling }"
    :data-color="options.color"
  >
    <div v-if="scrolling" class="campaign-stage" :data-scene="scene" aria-hidden="true">
      <CampaignPoster :scene="scene" :region="options.region" />
    </div>
    <BlokkliField name="chapters" :list="props.chapters || []" tag="div" class="min-w-0" />
  </div>
</template>
<script setup lang="ts">
import type { FieldListItem } from "#blokkli/types";
import { campaignTown, campaignRegion, campaignColor } from "~/utils/campaign";
const props = defineProps<{ chapters?: FieldListItem[] }>();
const { uuid, options } = defineBlokkli({
  bundle: "campaign_story",
  propsFieldMapping: { chapters: { name: "chapters", type: "field" } },
  options: {
    region: { type: "text", label: "Bundesland (ARS, 01–16)", default: "05" },
    sticky: { type: "checkbox", label: "Illustrationen beim Scrollen wechseln", default: false },
    color: {
      type: "radios",
      label: "Farbe",
      default: "dark",
      options: { dark: "Dunkelblau", "dark-green": "Grün", orange: "Orange" },
    },
  },
  editor: {
    addBehaviour: "no-form",
    editTitle: (el) => el.textContent?.trim().slice(0, 60),
    mockProps: () => {
      return { chapters: [] };
    },
  },
});
provide(campaignTown, inject(campaignTown, ref("")));
provide(
  campaignColor,
  computed(() => options.value.color),
);
provide(
  campaignRegion,
  computed(() => options.value.region),
);
const scrolling = computed(() => options.value.sticky && !import.meta.blokkliEditing);
const root = ref<HTMLElement>();
const scene = ref("poster");
// The editor may mount or replace chapter fragments after the story has mounted.
let frame = 0;
function updateScene() {
  frame = 0;
  const stage = root.value?.querySelector<HTMLElement>(".campaign-stage");
  if (!stage?.offsetHeight) return;
  const center = window.innerHeight / 2;
  let nearest = Infinity;
  let selected = "poster";
  for (const step of root.value?.querySelectorAll<HTMLElement>('[data-layout="step"]') ?? []) {
    const box = step.getBoundingClientRect();
    const distance = Math.max(box.top - center, center - box.bottom, 0);
    if (distance < nearest) {
      nearest = distance;
      selected = step.dataset.scene || "poster";
    }
  }
  scene.value = selected;
}
function queueUpdate() {
  if (!frame) frame = requestAnimationFrame(updateScene);
}
onMounted(() => {
  if (!scrolling.value) return;
  queueUpdate();
  window.addEventListener("scroll", queueUpdate, { passive: true });
  window.addEventListener("resize", queueUpdate);
});
onBeforeUnmount(() => {
  window.removeEventListener("scroll", queueUpdate);
  window.removeEventListener("resize", queueUpdate);
  cancelAnimationFrame(frame);
});
</script>
<style scoped>
.campaign-story {
  counter-reset: chapter;
  --campaign-ink: var(--slk-blue);
}
.campaign-story[data-color="dark-green"] {
  --campaign-ink: var(--slk-green);
}
.campaign-story[data-color="orange"] {
  --campaign-ink: var(--slk-orange);
}
/* Keep the editor's unpublished indicator without multiplying opacity down every nested level. */
.campaign-story[data-bk-is-muted="true"] {
  opacity: 0.85;
}
.campaign-story[data-bk-is-muted="true"] :deep([data-bk-is-muted="true"]) {
  opacity: 1;
}
.campaign-stage {
  display: none;
}
@media screen and (min-width: 64rem) and (min-height: 32rem) and (prefers-reduced-motion: no-preference) {
  .campaign-scroll {
    --step-height: clamp(18rem, 42vh, 27rem);
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 5%;
  }
  .campaign-stage {
    display: block;
    position: sticky;
    align-self: start;
    top: max(7rem, calc(50vh - var(--step-height) / 2));
  }
  .campaign-stage :deep(svg) {
    height: var(--step-height);
  }
  .campaign-scroll :deep([data-layout="step"]) {
    min-height: var(--step-height);
    padding-block: 2rem;
    display: flex;
    justify-content: center;
    flex-direction: column;
  }
  .campaign-scroll :deep([data-layout="step"] > .chapter-art:not(.custom-art)) {
    display: none;
  }
}
@media print {
  .campaign-scroll :deep([data-layout="step"]) {
    display: grid;
    grid-template-columns: 30% 1fr;
    align-items: center;
    gap: 1.5rem;
    padding-block: 1rem;
    break-inside: avoid;
  }
}
</style>
