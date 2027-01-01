<template>
  <section
    v-if="editing || layout !== 'voices' || visible.length"
    :id="getBlokkliBlockId(options.anchor, uuid)"
    class="campaign-chapter"
    tabindex="-1"
    :data-layout="layout"
    :data-scene="options.scene"
  >
    <div
      v-if="editing || props.imageId || options.scene !== 'none'"
      v-blokkli-droppable:imageId
      class="chapter-art"
      :class="{ 'custom-art': props.imageId }"
    >
      <SmartImg v-if="props.imageId" :asset-id="props.imageId" alt="" :width="960" fit="contain" img-class="w-full" />
      <CampaignPoster v-else-if="options.scene !== 'none'" :region="region" :scene="options.scene" />
    </div>
    <div class="min-w-0">
      <component
        :is="layout === 'hero' ? 'h1' : layout === 'step' ? 'h3' : 'h2'"
        v-if="props.title || editing"
        class="mb-4 font-heading"
        :class="layout === 'hero' ? 'text-4xl font-black sm:text-6xl' : 'text-3xl font-bold'"
        ><span v-blokkli-editable:title v-text="props.title"
      /></component>
      <div class="chapter-body">
        <BlokkliField name="blocks" :list="visible" :class="editing ? 'w-full' : 'contents'" />
      </div>
    </div>
  </section>
</template>
<script setup lang="ts">
import type { FieldListItem } from "#blokkli/types";
import { campaignRegion } from "~/utils/campaign";
import { getBlokkliBlockId } from "~/utils/blokkliLinks";
const props = defineProps<{ title?: string; imageId?: string; blocks?: FieldListItem[] }>();
const editing = import.meta.blokkliEditing;
const region = inject(campaignRegion, ref("05"));
const { uuid, options } = defineBlokkli({
  bundle: "campaign_chapter",
  globalOptions: ["anchor"],
  propsFieldMapping: {
    title: { name: "title", type: "editable" },
    imageId: { name: "imageId", type: "droppable" },
    blocks: { name: "blocks", type: "field" },
  },
  options: {
    layout: {
      type: "radios",
      label: "Layout",
      default: "reading",
      options: {
        hero: "Auftakt",
        reading: "Lesetext",
        wide: "Breit",
        step: "Schritt",
        split: "Bild und Text",
        figures: "Kennzahlen",
        data: "Karte und Diagramme",
        voices: "Stimmen",
        credit: "Förderung",
      },
    },
    scene: {
      type: "radios",
      label: "Motiv",
      default: "none",
      options: {
        none: "Ohne",
        poster: "Plakat",
        check: "Klimacheck",
        strategy: "Kampagne",
        council: "Rathaus",
        bike: "Fahrrad",
        network: "Vernetzung",
      },
    },
  },
  editor: {
    addBehaviour: "editable:title",
    editTitle: (el) => el.textContent?.trim().slice(0, 60),
    mockProps: () => {
      return { title: "", imageId: "", blocks: [] };
    },
  },
});
const layout = computed(() => options.value.layout);
const visible = computed(() =>
  (props.blocks ?? []).filter(
    (block) =>
      editing ||
      layout.value !== "voices" ||
      block.bundle !== "citation" ||
      (String(block.props?.quote ?? "").trim() && String(block.props?.attribution ?? "").trim()),
  ),
);
</script>
<style scoped>
.campaign-chapter {
  min-width: 0;
  padding-block: clamp(2rem, 5vw, 5rem);
  scroll-margin-top: 8rem;
}
.campaign-chapter :is(h1, h2, h3) {
  color: var(--campaign-ink);
  text-wrap: balance;
}
.chapter-art {
  max-width: 36rem;
  margin-inline: auto;
  width: 100%;
}
.chapter-art:empty {
  min-height: 2rem;
}
.chapter-body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1rem;
}
.chapter-body :deep(.blokkli-block-text) {
  max-width: 48rem;
}
.chapter-body :deep(.blokkli-block-text),
.chapter-body :deep(.campaign-story),
.chapter-body :deep(.blokkli-block-form) {
  width: 100%;
}
[data-layout="reading"],
[data-layout="credit"],
[data-layout="voices"] {
  max-width: 48rem;
  margin: auto;
}
[data-layout="hero"] {
  padding-top: 1rem;
}

.chapter-body :deep(.blokkli-block-text p:first-child) {
  margin-top: 0;
}
.chapter-body :deep(.blokkli-block-text p:last-child) {
  margin-bottom: 0;
}
.chapter-body :deep(.blokkli-block-text) {
  margin-block: 0;
}
.chapter-body :deep(.blokkli-block-text p) {
  line-height: 1.75;
}
[data-layout="hero"] .chapter-body {
  row-gap: 1.6rem;
}
[data-layout="split"] .chapter-art {
  max-width: 29rem;
}
[data-layout="wide"] .chapter-body :deep(.campaign-scroll) {
  margin-top: 2rem;
}

[data-layout="voices"] .chapter-body :deep(.blokkli-block-citation) {
  width: 100%;
}
[data-layout="credit"] .chapter-body :deep(.blokkli-block-text) {
  text-align: center;
}
[data-layout="reading"] .chapter-body :deep(.blokkli-block-form) {
  margin-top: 1.5rem;
}
[data-layout="figures"],
[data-layout="data"] {
  background: var(--slk-surface-subdued);
  padding-inline: clamp(1rem, 4vw, 4rem);
}
[data-layout="figures"] {
  border-block: 0.5rem solid var(--slk-accent-green);
  text-align: center;
}
[data-layout="figures"] .chapter-body {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
  font-family: RobotoCondensed, sans-serif;
}
[data-layout="figures"] .chapter-body :deep(.blokkli-block-stat .flex) {
  justify-content: center;
}
[data-layout="figures"] .chapter-body :deep(.blokkli-block-stat p) {
  font-size: 1.125rem;
  line-height: 1.5;
}
[data-layout="data"] .chapter-body {
  display: grid;
  gap: 2rem;
  align-items: start;
}
[data-layout="credit"] {
  text-align: center;
  border-top: 1px solid var(--slk-border);
}
[data-layout="credit"] :deep(img) {
  margin-inline: auto;
  background: white;
  padding: 1rem;
  aspect-ratio: 645/139;
  object-fit: contain;
  box-sizing: content-box;
  width: calc(100% - 2rem);
  max-width: min(645px, 100% - 2rem);
}
[data-layout="step"] {
  counter-increment: chapter;
}
[data-layout="step"] h3:before {
  display: block;
  content: counter(chapter, decimal-leading-zero);
  font-size: 4.5rem;
  line-height: 1;
  color: var(--slk-accent-green);
  margin-bottom: 1rem;
}
@media (min-width: 64rem) {
  [data-layout="hero"],
  [data-layout="split"] {
    display: grid;
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
    gap: 4%;
    align-items: center;
  }
  [data-layout="hero"] .chapter-art {
    grid-column: 2;
    grid-row: 1;
  }
  [data-layout="data"] .chapter-body {
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    column-gap: 6%;
  }
  [data-layout="data"] .chapter-body :deep(.campaign-map) {
    grid-row: span 3;
  }
}
@media (max-width: 63.99rem) {
  [data-layout="hero"] {
    display: flex;
    flex-direction: column;
  }
  [data-layout="hero"] > .min-w-0 {
    display: contents;
  }
  [data-layout="hero"] h1 {
    order: -1;
  }
  [data-layout="hero"] .chapter-art {
    max-width: min(80%, 19rem);
    margin-bottom: 1rem;
  }
  [data-layout="hero"] .chapter-body {
    gap: 0.75rem;
  }
  .chapter-art {
    max-width: 24rem;
  }
}
</style>
