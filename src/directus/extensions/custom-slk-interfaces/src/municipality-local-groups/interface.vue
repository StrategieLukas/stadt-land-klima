<template>
  <div v-if="!disabled" class="local-groups">
    <p v-if="error" role="alert">{{ $t("local_groups.cms_error") }}</p>
    <p v-else-if="!ars && !busy">{{ $t("local_groups.cms_save_area") }}</p>
    <template v-if="ars">
      <ul>
        <li v-for="assignment in assignments" :key="assignment.id">
          <span>{{ assignment.group_id.name }}</span>
          <v-button small secondary :disabled="busy" @click="remove(assignment.id)">
            {{ $t("local_groups.cms_remove") }}
          </v-button>
        </li>
      </ul>
      <label>
        {{ $t("local_groups.cms_search") }}
        <input v-model="search" type="search" />
      </label>
      <ul v-if="search.trim().length >= 2">
        <li v-for="group in results" :key="group.id">
          <span>{{ group.name }}</span>
          <v-button small secondary :disabled="busy" @click="add(group.id)">
            {{ $t("local_groups.cms_add") }}
          </v-button>
        </li>
      </ul>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useApi } from "@directus/extensions-sdk";
import { ref, watch } from "vue";

const props = defineProps<{ primaryKey?: string | number; disabled?: boolean }>();
const api = useApi();

type Group = { id: string; name: string };
type Assignment = { id: string; group_id: Group };
const ars = ref("");
const assignments = ref<Assignment[]>([]);
const search = ref("");
const results = ref<Group[]>([]);
const busy = ref(false);
const error = ref(false);

async function loadAssignments(area: string) {
  const response = await api.get<{ data: Assignment[] }>("/items/local_group_areas", {
    params: {
      filter: { ars: { _eq: area } },
      fields: "id,group_id.id,group_id.name",
      sort: "group_id.name",
      limit: -1,
    },
  });
  return response.data.data;
}

watch(
  () => [props.primaryKey, props.disabled] as const,
  async ([key, disabled], _, onCleanup) => {
    let active = true;
    onCleanup(() => {
      active = false;
    });
    ars.value = "";
    search.value = "";
    results.value = [];
    assignments.value = [];
    error.value = false;
    busy.value = false;
    if (!key || key === "+" || disabled) return;
    busy.value = true;
    try {
      const response = await api.get<{ data: { ars: string | null } }>(
        `/items/municipalities/${encodeURIComponent(key)}`,
        { params: { fields: "ars" } },
      );
      const area = response.data.data.ars;
      if (!active || !area) return;
      const rows = await loadAssignments(area);
      if (!active) return;
      assignments.value = rows;
      ars.value = area;
    } catch {
      // The presentation alias can also be loaded by users without group permissions.
      if (active) error.value = true;
    } finally {
      if (active) busy.value = false;
    }
  },
  { immediate: true },
);

watch([search, ars, assignments], ([term, area, selected], _, onCleanup) => {
  const query = term.trim();
  results.value = [];
  if (!area || query.length < 2) return;
  const controller = new AbortController();
  const timer = setTimeout(async () => {
    try {
      const response = await api.get<{ data: Group[] }>("/items/local_groups", {
        signal: controller.signal,
        params: { search: query, fields: "id,name", sort: "name", limit: 15 },
      });
      const assigned = new Set(selected.map(({ group_id }) => group_id.id));
      if (!controller.signal.aborted) results.value = response.data.data.filter(({ id }) => !assigned.has(id));
    } catch {
      if (!controller.signal.aborted) error.value = true;
    }
  }, 250);
  onCleanup(() => {
    clearTimeout(timer);
    controller.abort();
  });
});

async function change(request: () => Promise<unknown>) {
  const area = ars.value;
  if (!area || busy.value) return;
  busy.value = true;
  error.value = false;
  try {
    await request();
    const rows = await loadAssignments(area);
    if (ars.value === area) assignments.value = rows;
  } catch {
    if (ars.value === area) error.value = true;
  } finally {
    if (ars.value === area) busy.value = false;
  }
}

function add(group_id: string) {
  return change(() => api.post("/items/local_group_areas", { group_id, ars: ars.value }));
}

function remove(id: string) {
  return change(() => api.delete(`/items/local_group_areas/${encodeURIComponent(id)}`));
}
</script>

<style scoped>
.local-groups {
  display: grid;
  gap: 12px;
}
label {
  display: grid;
  gap: 4px;
}
input {
  min-height: 36px;
  padding-inline: 8px;
  border: 1px solid var(--theme--border-color);
  border-radius: var(--theme--border-radius);
  background: var(--theme--background);
  color: var(--theme--foreground);
}
li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-block: 4px;
}
</style>
