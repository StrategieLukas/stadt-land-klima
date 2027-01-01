<template>
  <div :id="'block-' + uuid" class="blokkli-block-video">
    <figure>
      <div class="relative" :class="aspectClass">
        <!-- YouTube / Vimeo embed -->
        <iframe
          v-if="embedUrl && activeEmbed === embedUrl"
          :src="embedUrl"
          :title="$t('media.external.title')"
          referrerpolicy="no-referrer"
          loading="lazy"
          class="absolute inset-0 h-full w-full rounded-sm"
          frameborder="0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowfullscreen
        />
        <div
          v-else-if="embedUrl"
          class="absolute inset-0 grid place-content-center gap-2 rounded-sm bg-(--slk-surface-subdued) p-4 text-center"
        >
          <CanonicalButton
            type="button"
            :label="$t('media.external.play')"
            icon-slug="mdi:play"
            variant="outline"
            color="dark"
            @click="activeEmbed = embedUrl"
          />
          <p class="text-sm text-(--slk-text-muted)">{{ $t("media.external.notice") }}</p>
        </div>
        <!-- Direct video file (MP4, WebM, Directus asset) -->
        <video
          v-else-if="isDirectVideo"
          :src="videoSrc"
          class="absolute inset-0 h-full w-full rounded-sm object-cover"
          :controls="options.controls !== false"
          :muted="options.muted"
          preload="none"
          playsinline
        />
        <!-- Placeholder when no valid URL -->
        <div
          v-else
          class="absolute inset-0 flex items-center justify-center rounded-sm border-2 border-dashed border-gray-300 bg-gray-100 text-gray-400"
        >
          <span class="px-4 text-center text-sm">
            {{ options.videoUrl ? "Ungültige oder nicht unterstützte URL" : "Video-URL in den Optionen eingeben" }}
          </span>
        </div>
      </div>
      <figcaption
        v-if="props.caption || isEditing"
        v-blokkli-editable:caption
        class="mt-2 text-center text-sm text-gray italic"
        v-text="props.caption"
      />
    </figure>
  </div>
</template>

<script setup lang="ts">
const isEditing = import.meta.blokkliEditing;
const activeEmbed = ref("");

const { options, uuid } = defineBlokkli({
  bundle: "video",
  propsFieldMapping: {
    caption: { name: "caption", type: "editable" },
  },
  options: {
    videoUrl: {
      type: "text",
      label: "Video-URL (YouTube, Vimeo, MP4)",
      default: "",
      inputType: "text",
    },
    aspect: {
      type: "radios",
      label: "Seitenverhältnis",
      default: "16-9",
      options: {
        "16-9": "16:9",
        "4-3": "4:3",
        "1-1": "1:1",
        "9-16": "9:16 (Hochformat)",
      },
    },
    controls: {
      type: "checkbox",
      label: "Steuerung anzeigen",
      default: true,
    },
    muted: {
      type: "checkbox",
      label: "Stumm starten",
      default: false,
    },
  },
  editor: {
    addBehaviour: "no-form",
    editTitle: () => "Video",
    mockProps: () => {
      return { caption: "" };
    },
  },
});

const props = defineProps<{
  caption?: string | undefined;
}>();

function getYouTubeId(url: string): string | null {
  const patterns = [
    /youtube\.com\/watch\?v=([^&]+)/,
    /youtu\.be\/([^?/]+)/,
    /youtube\.com\/embed\/([^?/]+)/,
    /youtube\.com\/shorts\/([^?/]+)/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m?.[1] && /^[a-zA-Z0-9_-]{11}$/.test(m[1])) return m[1];
  }
  return null;
}

function getVimeoId(url: string): string | null {
  const m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m?.[1] ?? null;
}

const embedUrl = computed(() => {
  const url = options.value.videoUrl || "";
  if (!url) return "";

  const ytId = getYouTubeId(url);
  if (ytId) {
    const params = new URLSearchParams({ rel: "0", modestbranding: "1" });
    if (options.value.controls === false) params.set("controls", "0");
    if (options.value.muted) params.set("mute", "1");
    return `https://www.youtube-nocookie.com/embed/${ytId}?${params}`;
  }

  const vimeoId = getVimeoId(url);
  if (vimeoId) {
    const params = new URLSearchParams();
    params.set("dnt", "1");
    if (options.value.controls === false) params.set("controls", "0");
    if (options.value.muted) params.set("muted", "1");
    const qs = params.toString();
    return `https://player.vimeo.com/video/${vimeoId}${qs ? "?" + qs : ""}`;
  }

  return "";
});

const isDirectVideo = computed(() => {
  const url = options.value.videoUrl || "";
  if (!url || embedUrl.value) return false;
  return /\.(mp4|webm|ogg|mov)(\?|$)/i.test(url) || url.includes("/assets/");
});

const videoSrc = computed(() => options.value.videoUrl || "");

const aspectClass = computed(() => {
  const map: Record<string, string> = {
    "16-9": "pb-[56.25%]",
    "4-3": "pb-[75%]",
    "1-1": "pb-[100%]",
    "9-16": "pb-[177.78%]",
  };
  return map[options.value.aspect] || "pb-[56.25%]";
});
</script>

<style scoped>
.blokkli-block-video {
  width: 100%;
  margin: 1rem 0;
}
</style>
