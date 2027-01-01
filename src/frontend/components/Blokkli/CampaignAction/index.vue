<template>
  <div :id="'block-' + uuid" class="max-w-full">
    <span
      v-if="editing"
      v-blokkli-editable:label
      class="inline-block min-h-8 min-w-32 font-bold"
      v-text="props.label"
    />
    <CanonicalButton
      v-else
      :label="props.label || $t('campaign.action')"
      :color="color"
      :icon-slug="options.icon"
      :href="resolveBlokkliInternalLink(options.link)"
      :variant="options.variant === 'outline' ? 'outline' : 'filled'"
    />
  </div>
</template>
<script setup lang="ts">
import { campaignColor } from "~/utils/campaign";
import { resolveBlokkliInternalLink } from "~/utils/blokkliLinks";
const props = defineProps<{ label?: string }>();
const color = inject(campaignColor, ref("dark"));
const editing = import.meta.blokkliEditing;
const { uuid, options } = defineBlokkli({
  bundle: "campaign_action",
  propsFieldMapping: { label: { name: "label", type: "editable" } },
  options: {
    link: { type: "text", label: "Link", default: "#" },
    icon: { type: "text", label: "Icon", default: "mdi:arrow-right" },
    variant: { type: "radios", label: "Stil", default: "filled", options: { filled: "Gefüllt", outline: "Kontur" } },
  },
  editor: {
    addBehaviour: "editable:label",
    editTitle: (el) => el.textContent?.trim(),
    mockProps: () => {
      return { label: "" };
    },
  },
});
</script>
