<template>
  <div class="area-picker">
    <v-input
      :model-value="value ?? ''"
      :disabled="disabled"
      :placeholder="$t('local_groups.cms_ars')"
      @update:model-value="emit('input', ($event ?? '').trim())"
    />
    <template v-if="!disabled">
      <v-input v-model="search" :placeholder="$t('local_groups.cms_search_area')" />
      <p v-if="error" role="alert">{{ $t("local_groups.cms_area_error") }}</p>
      <ul v-if="results.length">
        <li v-for="area in results" :key="area.ars">
          <v-button small secondary @click="select(area.ars)">
            {{ area.prefix }} {{ area.name }} ({{ area.ars }})
          </v-button>
        </li>
      </ul>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useApi } from "@directus/extensions-sdk";
import { ref, watch } from "vue";

defineProps<{ value?: string | null; disabled?: boolean }>();
const emit = defineEmits<{ input: [value: string] }>();
const api = useApi();

type Area = { ars: string; name: string; prefix: string };
const search = ref("");
const results = ref<Area[]>([]);
const error = ref(false);

watch(search, (term, _, onCleanup) => {
  results.value = [];
  error.value = false;
  const query = term.trim();
  if (query.length < 2 || query.length > 100) return;
  const controller = new AbortController();
  const timer = setTimeout(async () => {
    try {
      const response = await api.get<Area[]>("/local-group-areas", {
        params: { term: query },
        signal: controller.signal,
      });
      if (!controller.signal.aborted) results.value = response.data;
    } catch {
      if (!controller.signal.aborted) error.value = true;
    }
  }, 250);
  onCleanup(() => {
    clearTimeout(timer);
    controller.abort();
  });
});

function select(ars: string) {
  emit("input", ars);
  search.value = "";
}
</script>

<style scoped>
.area-picker,
ul {
  display: grid;
  gap: 8px;
}
</style>
