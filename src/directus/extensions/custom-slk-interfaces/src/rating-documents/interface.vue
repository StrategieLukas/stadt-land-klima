<template>
  <div v-if="rating" class="documents" data-testid="rating-documents">
    <p>{{ $t("measure_rating.documents.privacy") }}</p>
    <p v-if="errorKey" role="alert">{{ $t(errorKey) }}</p>
    <p v-if="messageKey" role="status">{{ $t(messageKey) }}</p>
    <ul v-if="documents.length">
      <li v-for="row in documents" :key="row.id">
        <strong>{{ citationText(row) }}</strong>
        <span>{{ $t("measure_rating.documents.uploaded") }} {{ row.created_at.slice(0, 10) }}</span>
        <div class="actions">
          <button type="button" :disabled="busy" @click="download(row)">
            {{ $t("measure_rating.documents.download") }}
          </button>
          <button type="button" :disabled="busy || hasCitation(row)" @click="cite(row)">
            {{ $t("measure_rating.documents.cite") }}
          </button>
          <button type="button" :disabled="busy" @click="removeDocument(row)">
            {{ $t("measure_rating.documents.remove") }}
          </button>
        </div>
      </li>
    </ul>
    <button v-if="!ready" type="button" :disabled="busy" @click="load">{{ $t("generic.try_again") }}</button>
    <template v-else-if="documents.length < MAX_DOCUMENTS">
      <label
        >{{ $t("measure_rating.documents.choose") }}
        <input ref="picker" type="file" accept="application/pdf,.pdf" :disabled="busy" @change="selectFile" />
      </label>
      <template v-if="file">
        <label
          >{{ $t("measure_rating.documents.title") }}
          <input v-model="title" type="text" maxlength="160" :disabled="busy" />
        </label>
        <div class="metadata">
          <label
            >{{ $t("measure_rating.documents.date") }}
            <input v-model="date" type="date" :disabled="busy" />
          </label>
          <label
            >{{ $t("measure_rating.documents.locator") }}
            <input v-model="locator" type="text" maxlength="160" :disabled="busy" />
          </label>
        </div>
        <button type="button" class="upload" :disabled="busy || !title.trim()" @click="upload">
          {{ $t("measure_rating.documents.save") }}
        </button>
      </template>
    </template>
    <p v-else>{{ $t("measure_rating.documents.limit") }}</p>
  </div>
</template>

<script setup lang="ts">
import { useApi } from "@directus/extensions-sdk";
import { computed, getCurrentInstance, inject, ref, unref, watch, type Ref } from "vue";
import { MAX_DOCUMENT_BYTES, MAX_DOCUMENTS, citationText, type DocumentInfo } from "./document";

const props = defineProps<{ primaryKey?: string | number | null }>();
const emit = defineEmits<{ setFieldValue: [change: { field: string; value: string }] }>();
const values = inject<Ref<Record<string, unknown>> | Record<string, unknown>>("values", ref({}));
const api = useApi();
const instance = getCurrentInstance();
const rating = computed(() =>
  typeof props.primaryKey === "string" && props.primaryKey !== "+" ? props.primaryKey : "",
);
const source = computed(() => String(unref(values).source ?? ""));
const documents = ref<DocumentInfo[]>([]);
const busy = ref(false);
const ready = ref(false);
const errorKey = ref("");
const messageKey = ref("");
const file = ref<File | null>(null);
const picker = ref<HTMLInputElement>();
const title = ref("");
const date = ref("");
const locator = ref("");
const headers = { "X-SLK-Documents": "1" };
let generation = 0;
function reset() {
  if (picker.value) picker.value.value = "";
  file.value = null;
  title.value = date.value = locator.value = "";
}

async function run(action: (url: string) => Promise<() => void>) {
  const key = ++generation;
  busy.value = true;
  messageKey.value = errorKey.value = "";
  try {
    const apply = await action("/rating-documents/" + encodeURIComponent(rating.value));
    if (generation === key) apply();
  } catch (error) {
    if (generation === key) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      errorKey.value = status === 429 ? "measure_rating.documents.wait" : "measure_rating.documents.error";
    }
  } finally {
    if (generation === key) busy.value = false;
  }
}

function load() {
  return run(async (url) => {
    const { data } = await api.get<{ data: DocumentInfo[] }>(url, { headers });
    return () => {
      documents.value = data.data;
      ready.value = true;
    };
  });
}
watch(
  rating,
  () => {
    generation++;
    reset();
    documents.value = [];
    ready.value = false;
    if (rating.value) void load();
  },
  { immediate: true },
);

function selectFile(event: Event) {
  const selected = (event.target as HTMLInputElement).files?.[0];
  file.value = null;
  title.value = date.value = locator.value = "";
  messageKey.value = errorKey.value = "";
  if (!selected) return;
  if (!/\.pdf$/i.test(selected.name) || selected.size > MAX_DOCUMENT_BYTES || !selected.size) {
    reset();
    errorKey.value = "measure_rating.documents.invalid";
    return;
  }
  file.value = selected;
}
async function upload() {
  const selected = file.value;
  if (!selected || !title.value.trim()) return;
  const citation = {
    title: title.value.trim(),
    document_date: date.value || null,
    locator: locator.value.trim() || null,
  };
  await run(async (url) => {
    const { data } = await api.post<{ data: DocumentInfo }>(url, selected, {
      headers: {
        ...headers,
        "Content-Type": "application/pdf",
        "X-SLK-Citation": encodeURIComponent(JSON.stringify(citation)),
      },
    });
    return () => {
      documents.value.push(data.data);
      reset();
      messageKey.value = "measure_rating.documents.saved";
    };
  });
}
function hasCitation(row: DocumentInfo) {
  return source.value.split("\n").includes(citationText(row));
}
function cite(row: DocumentInfo) {
  if (hasCitation(row)) return;
  emit("setFieldValue", {
    field: "source",
    value: [source.value.trimEnd(), citationText(row)].filter(Boolean).join("\n"),
  });
  messageKey.value = "measure_rating.documents.cited";
}
async function download(row: DocumentInfo) {
  await run(async (url) => {
    const { data } = await api.get<Blob>(url + "/" + row.id, { headers, responseType: "blob" });
    return () => {
      const href = URL.createObjectURL(data);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = "source-" + row.id + ".pdf";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
    };
  });
}
async function removeDocument(row: DocumentInfo) {
  const confirmText = instance?.proxy?.$t("measure_rating.documents.confirm");
  if (!confirmText || !window.confirm(confirmText)) return;
  await run(async (url) => {
    await api.delete(url + "/" + row.id, { headers });
    return () => {
      documents.value = documents.value.filter((item) => item.id !== row.id);
    };
  });
}
</script>

<style scoped>
.documents,
label,
li,
ul {
  display: grid;
  min-width: 0;
  gap: 8px;
}
.documents {
  gap: 14px;
  color: var(--theme--foreground);
  font-family: var(--theme--fonts--sans--font-family);
}
ul {
  padding: 0;
  margin: 0;
}
p,
li span {
  color: var(--theme--foreground-subdued);
  line-height: 1.5;
}
li {
  padding: 12px;
  background: var(--theme--background-subdued);
  border-radius: var(--theme--border-radius);
  overflow-wrap: anywhere;
}
.metadata {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr));
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
input,
button {
  border: 1px solid var(--theme--border-color);
  border-radius: var(--theme--border-radius);
  padding: 9px 12px;
  color: inherit;
  background: var(--theme--background);
  font: inherit;
}
input {
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
}
button {
  justify-self: start;
  cursor: pointer;
}
button:hover:not(:disabled),
button.upload {
  background: var(--theme--primary-background);
  border-color: var(--theme--primary);
}
button:disabled {
  opacity: 0.55;
  cursor: default;
}
input:focus-visible,
button:focus-visible {
  outline: 2px solid var(--theme--primary);
  outline-offset: 2px;
}
[role="alert"] {
  color: var(--theme--danger);
}
</style>
