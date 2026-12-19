<template>
  <section class="dialogue" data-testid="rating-dialogue" @focusout="flushText">
    <div class="split">
      <strong>{{ $t("assessment.title") }}</strong>
      <span v-if="!editable">{{ $t("assessment.readonly") }}</span>
      <span v-else role="status" class="save-state">
        <v-icon :name="saveState === 'failed' ? 'error' : saveState === 'saving' ? 'sync' : 'cloud_done'" small />
        {{ $t("assessment." + saveState) }}
        <button v-if="saveState === 'failed'" type="button" @click="writer.flush">{{ $t("generic.try_again") }}</button>
      </span>
    </div>
    <p v-if="conflict" role="alert">{{ $t("assessment.conflict") }}</p>
    <div v-if="access === 'excluded' && tree?.exclude" class="notice">
      <strong>{{ $t("rating.not_applicable") }}</strong>
      <p>{{ $t(tree.exclude.reason) }}</p>
      <a :href="tree.exclude.url" target="_blank" rel="noopener noreferrer"
        >{{ $t(tree.exclude.law) }} <v-icon name="open_in_new" small
      /></a>
    </div>
    <p v-else-if="access === 'unknown'" class="notice">{{ $t("packaging_tax.unknown") }}</p>
    <template v-else-if="editable">
      <label class="inline">
        <input type="checkbox" :checked="form.applicable" @change="setApplicable(!form.applicable)" />
        {{ $t("assessment.applies") }}
      </label>
      <template v-if="form.applicable">
        <template v-if="result">
          <div class="split">
            <span>{{ $t("assessment.questions") }}</span>
            <button type="button" v-if="result.path.length > 1" @click="reset">
              <v-icon name="restart_alt" small />{{ $t("packaging_tax.reset") }}
            </button>
          </div>
          <div v-for="(step, index) in result.path" :key="step.id" class="step" :data-question="step.id">
            <span class="number">{{ index + 1 }}</span>
            <span :id="uid + step.id"
              >{{ $t(step.label) }} <b v-if="step.points" class="weight">+{{ step.points }}</b></span
            >
            <div class="options" role="radiogroup" :aria-labelledby="uid + step.id">
              <label v-for="choice in [true, false]" :key="String(choice)">
                <input
                  type="radio"
                  :name="uid + step.id"
                  :value="choice"
                  :checked="result.answers[step.id] === choice"
                  @change="answer(step.id, choice)"
                />
                <span>{{ $t(choice ? "packaging_tax.yes" : "packaging_tax.no") }}</span>
              </label>
            </div>
          </div>
          <div v-if="result.path.some((step) => step.points)" class="points">
            <span>{{ result.points }} / {{ maxPoints }} {{ $t("packaging_tax.points") }}</span>
            <progress :max="maxPoints" :value="result.points" :aria-label="$t('packaging_tax.points')"></progress>
            <small>{{ $t("packaging_tax.scale") }}</small>
          </div>
        </template>
        <div v-else class="palette" role="radiogroup" :aria-label="$t('assessment.title')">
          <label v-for="rating in [...palette, null]" :key="String(rating)">
            <input type="radio" :name="uid" :checked="form.rating === rating" @change="setRating(rating)" />
            <span class="swatch" :data-level="rating"></span>
            {{ label(rating) }}
          </label>
        </div>
      </template>
    </template>
    <div class="notice" role="status" v-if="access !== 'unknown' && (access !== 'excluded' || editable)">
      <strong v-if="form.applicable && form.rating !== null" class="inline">
        <span class="swatch" :data-level="form.rating"></span>
        {{ label(form.rating) }} · {{ Number(form.rating) * 100 }} %
      </strong>
      <strong v-else-if="!form.applicable && access !== 'excluded'">{{ $t("rating.not_applicable") }}</strong>
      <p v-if="editable">
        {{
          $t(
            !form.applicable
              ? "assessment.justify"
              : (result?.review ?? (form.rating !== null ? "assessment.evidence" : "assessment.continue")),
          )
        }}
      </p>
      <p v-else-if="form.applicable && !form.rating">{{ $t("measure_rating.choices.not_rated") }}</p>
    </div>
    <details v-if="editable">
      <summary>{{ $t("assessment.options") }} · {{ $t(form.status) }}</summary>
      <div class="settings">
        <label class="inline"
          >{{ $t("assessment.status") }}
          <select
            :value="form.status"
            :disabled="form.applicable && form.rating === null"
            @change="set('status', ($event.target as HTMLSelectElement).value)"
          >
            <option value="draft">{{ $t("draft") }}</option>
            <option value="published">{{ $t("published") }}</option>
          </select>
        </label>
        <label class="inline"
          ><input type="checkbox" :checked="form.is_correction" @change="set('is_correction', !form.is_correction)" />{{
            $t("assessment.correction")
          }}</label
        >
        <label v-if="form.applicable"
          >{{ $t("assessment.internal") }}
          <textarea
            rows="2"
            :value="form.internal_note ?? ''"
            @input="set('internal_note', ($event.target as HTMLTextAreaElement).value)"
          ></textarea>
        </label>
      </div>
    </details>
    <small v-if="editable">{{ $t("assessment.save_hint") }}</small>
  </section>
</template>

<script setup lang="ts">
import {
  computed,
  getCurrentInstance,
  inject,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
  unref,
  useId,
  watch,
  type Ref,
} from "vue";
import { useApi } from "@directus/extensions-sdk";
import {
  assessment,
  draftWriter,
  readDraft,
  sameFields,
  type Change,
  type Fields,
  type Draft,
} from "./assessmentDraft";
import { choicesFor, colours, evaluate, jurisdiction, type Answers, type Rating, type Tree } from "./decisionTree";

const props = defineProps<{ id: string; measure: string; state: string | null; tree?: Tree }>();
const emit = defineEmits<{ setFieldValue: [change: Change] }>();
const uid = useId();
const api = useApi();
const t = getCurrentInstance()!.appContext.config.globalProperties.$t;
const values = inject<Ref<Record<string, unknown>> | Record<string, unknown>>("values", ref({}));
const pending = reactive<Partial<Fields>>({});
const form = computed(() => ({ ...assessment(unref(values)), ...pending }));
const palette = choicesFor(unref(values).choices);
const access = jurisdiction(props.tree, props.state);
const scope = {
  record: props.id,
  measure: props.measure,
  tree: props.tree?.measure ?? null,
  catalogue: props.tree?.catalogue ?? null,
  treeVersion: props.tree?.version ?? null,
  state: props.state,
  choices: String(unref(values).choices),
};
const base = form.value;
const initial = unref(values).assessment_draft;
const restored = readDraft(initial, scope, base);
const answers = ref<Answers>({});
const result = computed(() => (props.tree ? evaluate(props.tree, answers.value) : null));
const maxPoints = Object.values(props.tree?.questions ?? {}).reduce((sum, q) => sum + (q.points ?? 0), 0);
const conflict = ref(false);
// Only rating editors and administrators can read the working copy. Reviewers see the saved rating.
const editable = computed(() => initial !== undefined && !conflict.value);
const saveState = ref<"ready" | "saved" | "saving" | "failed" | "resumed">(restored ? "resumed" : "ready");
const url = "/items/ratings_measures/" + encodeURIComponent(props.id);
let last = JSON.stringify(initial);
const writer = draftWriter(
  async (draft) => {
    const response = await api.get(url, { params: { fields: "assessment_draft" } });
    if (JSON.stringify(response.data.data.assessment_draft) !== last) {
      conflict.value = true;
      throw new Error("Assessment draft changed");
    }
    await api.patch(url, { assessment_draft: draft }, { params: { fields: "id" } });
    last = JSON.stringify(draft);
  },
  (state) => {
    saveState.value = state;
  },
);

function label(rating: Rating | null) {
  return t(
    rating === "1" && props.tree
      ? "packaging_tax.dark_green"
      : "measure_rating.choices." + (rating === null ? "not_rated" : colours[rating]),
  );
}
// Studio rebuilds the form model on each field event. Two events in the same
// render tick would both use the old model and lose the first edit.
let syncing = false;
let mounted = true;
async function syncFields() {
  if (syncing) return;
  syncing = true;
  await nextTick();
  while (mounted) {
    const field = Object.keys(pending)[0] as keyof Fields | undefined;
    if (!field) break;
    const value = pending[field];
    if (value === undefined) break;
    emit("setFieldValue", { field, value });
    await nextTick();
    if (pending[field] === value) delete pending[field];
  }
  syncing = false;
}
function set(field: keyof Fields, value: Change["value"]) {
  if (!editable.value || form.value[field] === value) return;
  Object.assign(pending, { [field]: value });
  void syncFields();
}
function setRating(value: Rating | null) {
  set("rating", value);
  set("status", value === null ? "draft" : "published");
}
function setApplicable(value: boolean) {
  set("applicable", value);
  answers.value = {};
  set("rating", null);
  set("status", value ? "draft" : "published");
}
function answer(id: string, choice: boolean) {
  if (!props.tree) return;
  const next = evaluate(props.tree, { ...answers.value, [id]: choice });
  answers.value = next.answers;
  setRating(next.rating);
}
function reset() {
  answers.value = {};
  setRating(null);
}

if (editable.value) {
  if (restored) {
    const saved = restored.fields;
    for (const key of ["current_progress", "source", "why_not_applicable", "internal_note", "is_correction"] as const)
      set(key, saved[key]);
    if (access === "allowed") {
      set("applicable", saved.applicable);
      if (props.tree && saved.applicable) answers.value = evaluate(props.tree, restored.answers).answers;
      const rating = props.tree && Object.keys(answers.value).length ? (result.value?.rating ?? null) : saved.rating;
      set("rating", saved.applicable ? rating : null);
      set("status", saved.status);
    }
  }
  if (access === "excluded" && props.tree?.exclude) {
    set("applicable", false);
    set("rating", null);
    if (restored || base.applicable) set("status", restored?.fields.status ?? "published");
    if (!form.value.why_not_applicable?.trim())
      set("why_not_applicable", t(props.tree.exclude.reason) + " (" + t(props.tree.exclude.law) + ")");
  }
}

function snapshot(): Draft {
  return {
    version: 1,
    scope,
    base,
    fields: form.value,
    path: form.value.applicable && access === "allowed" ? (result.value?.path.map((step) => step.id) ?? []) : [],
    answers: { ...answers.value },
  };
}
watch([form, answers], ([fields, steps], [before, previous]) => {
  if (!editable.value) return;
  if (steps === previous && sameFields(fields, before)) return;
  writer.queue(
    snapshot(),
    steps !== previous || fields.rating !== before.rating || fields.applicable !== before.applicable,
  );
});
function flushText() {
  if (saveState.value === "saving") void writer.flush();
}
onBeforeUnmount(() => {
  mounted = false;
  flushText();
});
</script>
<style scoped>
.dialogue {
  container-type: inline-size;
  display: grid;
  gap: 12px;
  margin-top: 12px;
  padding: 16px;
  border: 1px solid var(--theme--border-color);
  border-radius: var(--theme--border-radius);
  color: var(--theme--foreground);
  font-size: 14px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.split,
.inline,
.options,
button,
.save-state,
.palette,
.palette label,
.points {
  display: flex;
  align-items: center;
  gap: 8px;
}
.split,
.points {
  justify-content: space-between;
}
.split,
.palette,
.points,
.save-state,
.inline {
  flex-wrap: wrap;
}
strong {
  font-size: 16px;
  font-weight: 600;
}
.save-state,
small,
.weight {
  font-size: 13px;
}
.settings {
  display: grid;
  gap: 12px;
  margin-top: 12px;
}
a,
button,
summary {
  color: var(--theme--foreground-accent);
  cursor: pointer;
}
a,
button:hover {
  text-decoration: underline;
}
select,
textarea,
.options,
.palette label {
  border: 1px solid var(--theme--border-color-accent);
  border-radius: var(--theme--border-radius);
  background: var(--theme--background);
  color: var(--theme--foreground);
  padding: 7px;
}
textarea {
  width: 100%;
  margin-top: 4px;
  resize: vertical;
}
input,
select {
  appearance: auto;
  accent-color: var(--theme--primary);
}
label,
input,
select {
  cursor: pointer;
}
button:focus-visible,
summary:focus-visible,
select:focus-visible,
textarea:focus-visible,
a:focus-visible,
label:has(input:focus-visible) {
  outline: 2px solid var(--theme--primary);
  outline-offset: 2px;
}
.step {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--theme--border-color);
}
.number,
.weight {
  background: var(--theme--background-subdued);
  border-radius: var(--theme--border-radius);
  padding: 3px 7px;
  font-weight: 600;
  white-space: nowrap;
}
.options {
  padding: 2px;
  gap: 0;
}
.options label,
.palette label {
  position: relative;
  flex: 1;
}
.options input,
.palette input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}
.options span {
  display: grid;
  place-items: center;
  min-height: 34px;
  min-width: 62px;
  white-space: nowrap;
  padding: 0 12px;
  border-radius: var(--theme--border-radius);
}
.options label:hover span,
.palette label:hover {
  background: var(--theme--background-subdued);
}
.options input:checked + span,
.palette label:has(:checked) {
  background: var(--theme--primary-background);
  color: var(--theme--foreground-accent);
  box-shadow: inset 0 0 0 1px var(--theme--primary);
  font-weight: 600;
}
.options label:last-child input:checked + span {
  background: var(--theme--background-accent);
  box-shadow: inset 0 0 0 1px var(--theme--foreground);
}
.palette label {
  flex: 1 0 auto;
  justify-content: center;
  min-height: 40px;
}
.swatch {
  height: 13px;
  width: 13px;
  border-radius: 50%;
  background: var(--level, var(--theme--foreground-subdued));
  flex-shrink: 0;
}
[data-level="0"] {
  --level: var(--theme--danger);
}
[data-level="0.25"] {
  --level: var(--theme--warning);
}
[data-level="0.5"] {
  --level: var(--yellow, var(--theme--warning));
}
[data-level="0.75"] {
  --level: color-mix(in srgb, var(--theme--primary), var(--yellow, var(--theme--warning)) 55%);
}
[data-level="1"] {
  --level: var(--theme--primary-accent);
}
.notice {
  padding: 12px;
  border-radius: var(--theme--border-radius);
  background: var(--theme--background-subdued);
}
.notice p {
  margin-top: 4px;
}
progress {
  accent-color: var(--theme--primary);
  flex: 1;
  min-width: 60px;
  height: 10px;
}
@container (max-width: 32rem) {
  .step {
    grid-template-columns: auto 1fr;
    align-items: baseline;
  }
  .options {
    grid-column: 1/-1;
  }
  .options span {
    min-height: 38px;
  }
}
</style>
