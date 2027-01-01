<template>
  <div :id="'block-' + uuid" class="blokkli-block-newsletter-signup">
    <div :class="wrapperClass">
      <div class="mx-auto max-w-2xl text-center">
        <!-- Heading (editable) -->
        <div class="mb-6">
          <h2
            v-blokkli-editable:title
            class="mb-2 font-heading text-2xl font-bold"
            :class="headingClass"
            v-text="props.title"
          />
          <p
            v-if="props.description || isEditing"
            v-blokkli-editable:description
            class="text-base"
            :class="subtextClass"
            v-text="props.description"
          />
        </div>

        <!-- List selection checkboxes (only shown if multiple lists are available) -->
        <div v-if="filteredLists.length > 1" class="mb-5 flex flex-wrap justify-center gap-x-6 gap-y-2">
          <label v-for="list in filteredLists" :key="list.id" class="flex cursor-pointer items-center gap-2 text-left">
            <input
              v-model="selectedIds"
              type="checkbox"
              :value="list.id"
              class="rounded-sm border-gray-300 text-green focus:ring-green"
            />
            <span class="text-sm">{{ list.name }}</span>
          </label>
        </div>

        <div class="mx-auto max-w-md">
          <NewsletterSignupForm
            variant="block"
            :list-ids="filteredLists.length ? selectedIds : undefined"
            :olive="bg === 'olive'"
            :editing="isEditing"
          />
        </div>
        <p class="mt-2 text-xs" :class="hintClass">{{ $t("newsletter.no_spam_hint") }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
interface NewsletterList {
  id: number;
  name: string;
  description: string;
}

const props = defineProps<{
  title: string;
  description?: string | undefined;
}>();

const { $t } = useNuxtApp();

const isEditing = import.meta.blokkliEditing;

const { options, uuid } = defineBlokkli({
  bundle: "newsletter_signup",
  propsFieldMapping: {
    title: { name: "title", type: "editable" },
    description: { name: "description", type: "editable" },
  },
  options: {
    listIds: {
      type: "text",
      label: "Listen-IDs (kommagetrennt, leer = alle)",
      default: "",
    },
    background: {
      type: "radios",
      label: "Hintergrund",
      default: "light",
      options: {
        white: "Weiß",
        light: "Hellblau",
        green: "Grün",
        olive: "Dunkelgrün",
      },
    },
  },
  editor: {
    addBehaviour: "no-form",
    editTitle: (el) => {
      return el.textContent?.trim();
    },
    mockProps: () => {
      return {
        title: "Newsletter abonnieren",
        description: "Bleib auf dem Laufenden mit Neuigkeiten und Tipps zu kommunalem Klimaschutz.",
      };
    },
  },
});

// Fetch all public lists from the server once per page load
const { data: listsData } = await useAsyncData("newsletter-lists", () =>
  $fetch("/api/newsletter-lists").catch(() => ({ lists: [] })),
);

const allLists = computed<NewsletterList[]>(() => listsData.value?.lists ?? []);

// Parse configured list IDs from the editor option
const configuredIds = computed<number[]>(() => {
  const raw = options.value.listIds ?? "";
  if (!raw.trim()) return [];
  return raw
    .split(",")
    .map((s: string) => parseInt(s.trim(), 10))
    .filter((n: number) => Number.isInteger(n) && n > 0);
});

const filteredLists = computed<NewsletterList[]>(() => {
  if (configuredIds.value.length === 0) return allLists.value;
  return allLists.value.filter((l) => configuredIds.value.includes(l.id));
});

// Pre-select all visible lists when the list changes
const selectedIds = ref<number[]>([]);
watch(
  filteredLists,
  (lists) => {
    selectedIds.value = lists.map((l) => l.id);
  },
  { immediate: true },
);

// Dynamic style classes based on background option
const bg = computed(() => options.value.background ?? "light");

const wrapperClass = computed(() => {
  const map: Record<string, string> = {
    white: "bg-white py-12 px-6",
    light: "bg-very-light-blue py-12 px-6",
    green: "bg-rating-4-very-light py-12 px-6",
    olive: "bg-olive-green text-white py-12 px-6",
  };
  return map[bg.value] ?? map.light;
});

const headingClass = computed(() => (bg.value === "olive" ? "text-white" : "text-gray-900"));

const subtextClass = computed(() => (bg.value === "olive" ? "text-white" : "text-gray-500"));

const hintClass = computed(() => (bg.value === "olive" ? "text-white" : "text-gray-400"));
</script>
