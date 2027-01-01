<template>
  <img
    v-if="image"
    :src="image.src"
    :srcset="image.srcset"
    :sizes="image.srcset ? sizes : undefined"
    :alt="alt || ''"
    :loading="priority ? 'eager' : 'lazy'"
    :fetchpriority="priority ? 'high' : undefined"
    :class="imgClass"
    :width="width || undefined"
    :height="height || undefined"
  />
</template>

<script setup lang="ts">
import type { PropType } from "vue";

import { computed, inject } from "vue";
import { webImageUrl } from "~/shared/webImage";
import { TOUR_REPORT_MEDIA } from "~/shared/successProjectTour";

const props = defineProps({
  priority: { type: Boolean, default: false },
  assetId: { type: String as PropType<string | null | undefined>, required: false, default: null },
  isRaster: { type: Boolean as PropType<boolean | undefined>, required: false, default: true },
  alt: { type: String as PropType<string | undefined>, default: "" },
  imgClass: { type: String as PropType<string | undefined>, default: "" },
  assetBaseUrl: { type: String as PropType<string | null | undefined>, default: null },
  editorPreview: { type: Boolean as PropType<boolean | undefined>, default: false },

  // Transform options
  width: { type: Number as PropType<number | null | undefined>, default: null },
  height: { type: Number as PropType<number | null | undefined>, default: null },
  quality: { type: Number, default: 80 },
  fit: { type: String, default: "cover" },
  sizes: { type: String, default: "100vw" },
});

const directusUrl = useRuntimeConfig().public.clientDirectusUrl;
const reportMedia = inject(TOUR_REPORT_MEDIA, null);

const image = computed(() => {
  if (!props.assetId) return null;
  const report = reportMedia?.value;
  const owned = report?.fileIds.has(props.assetId);
  const editor = props.editorPreview || (owned && report?.editorPreview);
  const base = editor
    ? "/api/editor/cms/assets"
    : props.assetBaseUrl || (owned ? "/api/tour-media" : `${directusUrl}/assets`);
  const asset = `${base}/${encodeURIComponent(props.assetId)}`;
  if (!props.isRaster || base === "/api/public/local-group-logos") return { src: asset };

  const width = props.width ?? (props.height ? null : 1200);
  const src = webImageUrl(asset, width, props);
  // Fixed crops must keep their aspect ratio and focal point at every viewport.
  if (!width || props.height || width <= 480) return { src };
  const widths = [480, 768, 960, 1440].filter((candidate) => candidate < width);
  const srcset = [...widths, width].map((w) => `${webImageUrl(asset, w, props)} ${w}w`).join(", ");
  return { src, srcset };
});
</script>
