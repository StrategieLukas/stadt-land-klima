<!--
  BreadcrumbItem — a breadcrumb link with an optional sibling-area dropdown.

  Props:
    label        display text
    href         link target (when isCurrent=false, this is where clicking the label goes)
    compactLabel short label below 640px, retaining the full accessible name
    isCurrent    current area with a sibling picker when available
    siblingLevel administrative level of siblings to fetch (2 = Bundesländer, 4 = Kreise)
    arsPrefix    first N chars of ARS to scope sibling search (empty = fetch all at that level)
    currentArs   ARS of the currently-active area (highlighted in dropdown)
-->
<template>
  <div ref="container" class="flex min-w-0 items-center leading-tight sm:relative" @keydown.esc="closePicker">
    <NuxtLink
      v-if="!isCurrent && href"
      :to="href"
      :aria-label="label"
      :title="label"
      class="min-w-6 py-1 text-center wrap-anywhere text-gray-500 transition-colors hover:text-[#006e94] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--slk-text-strong) motion-reduce:transition-none"
      @click="startDataRouteFeedback()"
    >
      <span class="sm:hidden">{{ compactLabel }}</span>
      <span class="hidden sm:inline">{{ label }}</span>
    </NuxtLink>
    <button
      v-if="siblingLevel"
      ref="trigger"
      type="button"
      class="flex min-h-6 min-w-6 items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--slk-text-strong)"
      :class="isCurrent ? 'font-semibold text-gray-800' : 'text-gray-500 hover:text-[#006e94]'"
      :aria-current="isCurrent ? 'page' : undefined"
      :aria-label="isCurrent ? label : $t('data.breadcrumb.switch', { ':name': label })"
      :aria-expanded="open"
      :title="label"
      @click="toggle"
    >
      <template v-if="isCurrent">
        <span class="wrap-anywhere sm:hidden">{{ compactLabel }}</span>
        <span class="hidden wrap-anywhere sm:inline">{{ label }}</span>
      </template>
      <svg
        aria-hidden="true"
        class="mx-0.5 h-2.5 w-2.5 shrink-0 opacity-60 transition-transform duration-150 motion-reduce:transition-none"
        :class="open ? 'rotate-180' : ''"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
    <span v-else-if="isCurrent" aria-current="page" class="font-semibold text-gray-800">{{ label }}</span>

    <!-- Dropdown -->
    <div
      v-if="open"
      class="absolute top-full left-0 z-500 mt-1.5 max-h-[60vh] w-full overflow-hidden overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-2xl sm:w-max sm:max-w-xs sm:min-w-[180px]"
    >
      <div v-if="loading" class="animate-pulse px-4 py-3 text-xs text-gray-400 motion-reduce:animate-none">
        {{ $t("generic.loading") }}
      </div>
      <template v-else>
        <NuxtLink
          v-for="sibling in siblings"
          :key="sibling.ars"
          :to="dataAreaHref(sibling)"
          class="flex items-baseline gap-2 px-3 py-2 text-xs transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--slk-text-strong) motion-reduce:transition-none"
          :class="sibling.ars === currentArs ? 'bg-[#006e94]/5 font-semibold text-[#006e94]' : 'text-gray-700'"
          @click="selectSibling"
        >
          <span class="shrink-0 text-[10px] text-gray-400">{{ sibling.prefix }}</span>
          <span class="wrap-anywhere">{{ sibling.name }}</span>
        </NuxtLink>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { AreaSchema } from "~/shared/contracts/search";
import { z } from "zod";
import type { Area } from "~/shared/contracts/search";

import type { PropType } from "vue";

import { ref, onMounted, onBeforeUnmount } from "vue";
import { dataAreaHref } from "~/composables/useAreaBySlug";

const props = defineProps({
  label: { type: String, required: true },
  compactLabel: { type: String, required: true },
  href: { type: String as PropType<string | null | undefined>, default: null },
  isCurrent: { type: Boolean as PropType<boolean | undefined>, default: false },
  siblingLevel: { type: Number as PropType<number | null | undefined>, default: null },
  arsPrefix: { type: String as PropType<string | undefined>, default: "" },
  currentArs: { type: String as PropType<string | null | undefined>, default: null },
});

const trigger = ref<HTMLButtonElement | null>(null);
const { start: startDataRouteFeedback } = useDataRouteFeedback();

const container = ref<HTMLElement | null>(null);
const open = ref(false);
const loading = ref(false);
const siblings = ref<Area[]>([]);

async function fetchSiblings() {
  if (siblings.value.length || !props.siblingLevel) return;
  loading.value = true;
  try {
    const params = new URLSearchParams({ level: String(props.siblingLevel) });
    if (props.arsPrefix) params.set("arsPrefix", props.arsPrefix);
    const data = await $fetch(`/api/area-children?${params}`);
    siblings.value = z.array(AreaSchema).parse(data ?? []);
  } catch {
    siblings.value = [];
  } finally {
    loading.value = false;
  }
}

async function toggle() {
  if (!props.siblingLevel) return;
  if (!open.value) {
    open.value = true;
    await fetchSiblings();
  } else {
    open.value = false;
  }
}

function closePicker() {
  if (!open.value) return;
  open.value = false;
  trigger.value?.focus();
}

function selectSibling() {
  open.value = false;
  startDataRouteFeedback();
}

// Close on outside click
function onOutside(e: MouseEvent) {
  if (!(e.target instanceof Node)) return;
  if (container.value && !container.value.contains(e.target)) {
    open.value = false;
  }
}
onMounted(() => {
  document.addEventListener("click", onOutside, { passive: true });
});
onBeforeUnmount(() => {
  document.removeEventListener("click", onOutside);
});
</script>
