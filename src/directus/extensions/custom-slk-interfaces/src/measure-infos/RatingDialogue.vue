<template>
  <section class="dialogue" data-testid="rating-dialogue" @focusout="flushText">
    <div class="split">
      <strong>{{ $t("measure_rating.dialogue.title") }}</strong>
      <span v-if="!editable">{{ $t("measure_rating.dialogue.readonly") }}</span>
      <span v-else role="status" class="save-state">
        <v-icon :name="saveState === 'failed' ? 'error' : saveState === 'saving' ? 'sync' : 'cloud_done'" small />
        {{ $t("measure_rating.dialogue." + saveState) }}
        <button v-if="saveState === 'failed'" type="button" @click="writer.flush">{{ $t("generic.try_again") }}</button>
      </span>
    </div>
    <p v-if="incompatible" role="alert">{{ $t("measure_rating.dialogue.incompatible") }}</p>
    <template v-if="conflict">
      <p role="alert">{{ $t("measure_rating.dialogue.conflict") }}</p>
      <label>
        {{ $t("measure_rating.dialogue.local_copy") }}
        <textarea ref="recovery" readonly rows="6" :value="localCopy"></textarea>
      </label>
      <button type="button" @click="selectCopy">{{ $t("measure_rating.dialogue.select_copy") }}</button>
    </template>
    <template v-if="editable">
      <label v-if="!automaticOnly" class="inline">
        <input type="checkbox" :checked="form.applicable" @change="setApplicable(!form.applicable)" />
        {{ $t("measure_rating.dialogue.applies") }}
      </label>
      <template v-if="showPath && result">
        <div v-if="!automaticOnly" class="split">
          <span>{{ $t("measure_rating.dialogue.questions") }}</span>
          <button type="button" v-if="hasAnswers" @click="reset">
            <v-icon name="restart_alt" small />{{ $t("measure_rating.dialogue.reset") }}
          </button>
        </div>
        <div v-for="(step, index) in result.visiblePath" :key="step.id" class="step" :data-question="step.id">
          <span class="number">{{ index + 1 }}</span>
          <span :id="uid + step.id"
            >{{ $t(step.label) }} <b v-if="step.points" class="weight">+{{ step.points }}</b></span
          >
          <span v-if="step.fact" class="automatic inline">
            <v-icon name="rule" small />
            {{ $t("measure_rating.dialogue.automatic") }} ·
            {{ step.automatic ?? $t("measure_rating.dialogue.missing") }}
          </span>
          <div v-else-if="'number' in step" class="numeric">
            <input
              type="text"
              inputmode="decimal"
              autocomplete="off"
              :aria-labelledby="uid + step.id"
              :aria-describedby="uid + step.id + '-hint'"
              :aria-invalid="invalidNumber === step.id"
              :value="numberInputs[step.id] ?? result.answers[step.id] ?? ''"
              @input="enterNumber(step.id, ($event.target as HTMLInputElement).value)"
            />
            <small :id="uid + step.id + '-hint'" aria-live="polite">
              <span v-if="invalidNumber === step.id" class="invalid">{{
                $t("measure_rating.dialogue.invalid_number")
              }}</span>
              <span v-if="step.number.min !== undefined">≥ {{ step.number.min }}</span>
              <span v-if="step.number.max !== undefined">≤ {{ step.number.max }}</span>
            </small>
          </div>
          <div
            v-else
            class="options"
            :class="{ categories: 'options' in step }"
            role="radiogroup"
            :aria-labelledby="uid + step.id"
          >
            <label v-for="choice in 'options' in step ? step.options : yesNo" :key="String(choice.value)">
              <input
                type="radio"
                :name="uid + step.id"
                :value="choice.value"
                :checked="result.answers[step.id] === choice.value"
                @change="answer(step.id, choice.value)"
              />
              <span>{{ $t(choice.label) }}</span>
            </label>
          </div>
        </div>
        <div v-if="result.path.some((step) => step.points)" class="points">
          <span>{{ result.points }} / {{ maxPoints }} {{ $t("measure_rating.dialogue.points") }}</span>
          <progress
            :max="maxPoints"
            :value="result.points"
            :aria-label="$t('measure_rating.dialogue.points')"
          ></progress>
          <small v-if="scale">{{ scale }}</small>
        </div>
        <div v-if="result.exclusion" class="notice">
          <strong>{{ $t("rating.not_applicable") }}</strong>
          <p>{{ $t(result.exclusion.reason) }}</p>
          <a
            v-if="result.exclusion.url && result.exclusion.law"
            :href="result.exclusion.url"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ $t(result.exclusion.law) }} <v-icon name="open_in_new" small />
          </a>
          <button v-if="form.applicable" type="button" @click="applyExclusion">
            {{ $t("measure_rating.dialogue.apply") }}
          </button>
        </div>
        <p v-if="result.review" role="status" class="notice">{{ $t(result.review) }}</p>
      </template>
      <div
        v-if="form.applicable && (!result || result.allowManual)"
        class="palette"
        role="radiogroup"
        :aria-label="$t('measure_rating.dialogue.title')"
      >
        <label v-for="rating in [...palette, null]" :key="String(rating)">
          <input type="radio" :name="uid" :checked="form.rating === rating" @change="setRating(rating)" />
          <span class="swatch" :data-level="rating"></span>
          {{ label(rating) }}
        </label>
      </div>
    </template>
    <div class="notice" role="status" v-if="!editable || !form.applicable || !result?.review || form.rating !== null">
      <strong v-if="form.applicable && form.rating !== null" class="inline">
        <span class="swatch" :data-level="form.rating"></span>
        {{ label(form.rating) }} · {{ Number(form.rating) * 100 }} %
      </strong>
      <strong v-else-if="!form.applicable && !(editable && result?.exclusion)">{{
        $t("rating.not_applicable")
      }}</strong>
      <p v-if="editable">
        {{
          $t(
            !form.applicable
              ? "measure_rating.dialogue.justify"
              : form.rating === null
                ? "measure_rating.dialogue.continue"
                : result && !result.rating && !result.allowManual
                  ? "measure_rating.dialogue.existing"
                  : "measure_rating.dialogue.evidence",
          )
        }}
      </p>
      <p v-else-if="form.applicable && !form.rating">{{ $t("measure_rating.choices.not_rated") }}</p>
    </div>
    <details v-if="editable">
      <summary>{{ $t("measure_rating.dialogue.options") }} · {{ $t(form.status) }}</summary>
      <div class="settings">
        <label class="inline"
          >{{ $t("measure_rating.dialogue.status") }}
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
            $t("measure_rating.dialogue.correction")
          }}</label
        >
        <label v-if="form.applicable"
          >{{ $t("measure_rating.dialogue.internal") }}
          <textarea
            rows="2"
            :value="form.internal_note ?? ''"
            @input="set('internal_note', ($event.target as HTMLTextAreaElement).value)"
          ></textarea>
        </label>
      </div>
    </details>
    <small v-if="editable">{{ $t("measure_rating.dialogue.save_hint") }}</small>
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
import { choicesFor, colours, evaluate, parseNumberInput, type Answers, type Rating, type Tree } from "./decisionTree";

const props = defineProps<{
  id: string;
  measure: string;
  state: string | null;
  population: number | null;
  tree?: Tree;
}>();
const emit = defineEmits<{ setFieldValue: [change: Change] }>();
const uid = useId();
const api = useApi();
const t = getCurrentInstance()!.appContext.config.globalProperties.$t;
const values = inject<Ref<Record<string, unknown>> | Record<string, unknown>>("values", ref({}));
const pending = reactive<Partial<Fields>>({});
const form = computed(() => ({ ...assessment(unref(values)), ...pending }));
const palette = choicesFor(unref(values).choices);
const facts = { state: props.state, population: props.population };
const questions = Object.values(props.tree?.questions ?? {});
const scope = {
  record: props.id,
  measure: props.measure,
  tree: props.tree?.measure ?? null,
  catalogue: props.tree?.catalogue ?? null,
  treeVersion: props.tree?.version ?? null,
  state: props.state,
  ...(questions.some((q) => q.fact === "population") ? { population: props.population } : {}),
  choices: String(unref(values).choices),
};
const base = form.value;
const initial = unref(values).assessment_draft;
const restored = readDraft(initial, scope, base);
const yesNo = [
  { value: true, label: "measure_rating.dialogue.yes" },
  { value: false, label: "measure_rating.dialogue.no" },
];
const answers = ref<Answers>({});
const result = computed(() => (props.tree ? evaluate(props.tree, answers.value, facts) : null));
// Keep decimal separators and unfinished input visible, but out of the draft.
const numberInputs = ref<Record<string, string>>({});
const invalidNumber = computed(() => {
  const last = result.value?.path.at(-1);
  if (last && numberInputs.value[last.id] && !Object.hasOwn(answers.value, last.id)) return last.id;
  return undefined;
});
const hasAnswers = computed(() => Object.keys(answers.value).length > 0 || !!invalidNumber.value);
const automaticOnly = computed(() => result.value?.path.every((step) => step.fact));
const showPath = computed(() => form.value.applicable || !!result.value?.exclusion);
const scale = computed(() => {
  const tree = props.tree;
  if (!tree) return "";
  const score = Object.values(tree.outcomes).find((outcome) => "bands" in outcome);
  if (!score || !("bands" in score)) return "";
  return score.bands
    .flatMap(({ min, next }, index) => {
      const outcome = tree.outcomes[next];
      if (!outcome || !("rating" in outcome)) return [];
      const max = index === 0 ? maxPoints : score.bands[index - 1].min - 1;
      return [(min === max ? min : min + "–" + max) + " " + label(outcome.rating as Rating)];
    })
    .reverse()
    .join(" · ");
});
const maxPoints = questions.reduce((sum, q) => sum + (q.points ?? 0), 0);
const conflict = ref(false);
const recovery = ref<HTMLTextAreaElement>();
function selectCopy() {
  recovery.value?.focus();
  recovery.value?.select();
}
// Keep the losing editor's input selectable without persisting private notes in browser storage.
const localCopy = computed(() => {
  const lines: string[] = [];
  for (const step of result.value?.visiblePath ?? []) {
    const value = numberInputs.value[step.id] ?? answers.value[step.id];
    if (value === undefined) continue;
    const choices = "options" in step ? step.options : yesNo;
    const choice = choices.find((item) => item.value === value);
    lines.push(t(step.label) + " · " + (choice ? t(choice.label) : String(value)));
  }
  const fields = form.value;
  return [
    ...lines,
    label(fields.rating),
    fields.current_progress,
    fields.source,
    fields.why_not_applicable,
    fields.internal_note,
  ]
    .filter(Boolean)
    .join("\n");
});
// Only rating editors and administrators can read the working copy. Reviewers see the saved rating.
const incompatible = initial != null && !restored;
const editable = computed(() => initial !== undefined && !conflict.value && !incompatible);
const saveState = ref<"ready" | "saved" | "saving" | "failed" | "resumed">(restored ? "resumed" : "ready");
let last: unknown = initial;
const writer = draftWriter(
  async (draft) => {
    try {
      // Directus wraps array updates in one transaction, including the
      // comparison performed by the rating hook before the write.
      await api.patch(
        "/items/ratings_measures",
        [{ id: props.id, assessment_draft: { expected: last, next: draft } }],
        { params: { fields: "id" } },
      );
      last = draft;
    } catch (error) {
      if ((error as { response?: { status?: number } })?.response?.status === 409) conflict.value = true;
      throw error;
    }
  },
  (state) => {
    saveState.value = state;
  },
);

function label(rating: Rating | null) {
  return t(
    rating === "1" && props.tree
      ? "measure_rating.dialogue.dark_green"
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
function applyExclusion() {
  const exclusion = result.value?.exclusion;
  if (!exclusion) return;
  set("applicable", false);
  set("rating", null);
  set("status", "published");
  if (!form.value.why_not_applicable?.trim()) set("why_not_applicable", reason(exclusion));
}
function reason(exclusion: { reason: string; law?: string }) {
  return t(exclusion.reason) + (exclusion.law ? " (" + t(exclusion.law) + ")" : "");
}
function leaveExclusion() {
  const previous = result.value?.exclusion;
  if (previous && form.value.why_not_applicable === reason(previous)) set("why_not_applicable", null);
  set("applicable", true);
}
function setApplicable(value: boolean) {
  if (value) leaveExclusion();
  else set("applicable", false);
  numberInputs.value = {};
  answers.value = {};
  set("rating", null);
  set("status", value ? "draft" : "published");
}
function enterNumber(id: string, text: string) {
  numberInputs.value[id] = text;
  answer(id, parseNumberInput(text));
}
function answer(id: string, choice: Answers[string] | undefined) {
  if (!props.tree) return;
  leaveExclusion();
  const input = { ...answers.value };
  if (choice === undefined) delete input[id];
  else input[id] = choice;
  const next = evaluate(props.tree, input, facts);
  for (const key of Object.keys(numberInputs.value)) {
    if (!next.path.some((step) => step.id === key)) delete numberInputs.value[key];
  }
  answers.value = next.answers;
  if (next.exclusion) applyExclusion();
  else if (next.rating !== null) setRating(next.rating);
  else {
    // Drop a superseded result, but don't erase an existing rating midway through an interview.
    set("rating", base.rating);
    set("status", base.status);
  }
}
function reset() {
  leaveExclusion();
  numberInputs.value = {};
  answers.value = {};
  setRating(null);
}

if (editable.value && restored) {
  const saved = restored.fields;
  if (props.tree) answers.value = evaluate(props.tree, restored.answers, facts).answers;
  for (const key of Object.keys(saved) as (keyof Fields)[]) set(key, saved[key]);
  if (hasAnswers.value && result.value?.rating) set("rating", result.value.rating);
}

function snapshot(): Draft {
  return {
    version: 1,
    scope,
    base,
    fields: form.value,
    path: showPath.value ? (result.value?.path.map((step) => step.id) ?? []) : [],
    answers: { ...answers.value },
  };
}
// Do not let a transient out-of-range value erase the last valid answer. An
// intentionally empty field still clears it. Notes may change during correction.
let lastValid = restored;
watch([form, answers], ([fields, steps], [before, previous]) => {
  if (!editable.value) return;
  if (steps === previous && sameFields(fields, before)) return;
  const typing = steps !== previous && Object.keys(numberInputs.value).some((id) => steps[id] !== previous[id]);
  const draft = snapshot();
  if (!invalidNumber.value) lastValid = draft;
  else if (lastValid && Object.hasOwn(lastValid.answers, invalidNumber.value)) {
    draft.answers = lastValid.answers;
    draft.path = lastValid.path;
    draft.fields = { ...draft.fields, rating: lastValid.fields.rating, status: lastValid.fields.status };
  }
  writer.queue(
    draft,
    !typing && (steps !== previous || fields.rating !== before.rating || fields.applicable !== before.applicable),
  );
});
// An automatic rule can prefill an empty record. A conflicting saved assessment
// or resumed working copy stays untouched until the editor explicitly accepts it.
if (
  editable.value &&
  !restored &&
  automaticOnly.value &&
  result.value?.exclusion &&
  base.applicable &&
  base.rating === null &&
  !base.current_progress &&
  !base.source &&
  !base.why_not_applicable
) {
  applyExclusion();
}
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
.numeric input,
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
.numeric input:focus-visible,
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
.automatic {
  font-size: 13px;
  padding: 5px 8px;
  border-radius: var(--theme--border-radius);
  color: var(--theme--foreground);
  background: var(--theme--background-subdued);
  gap: 5px;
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
.options:not(.categories) label:last-child input:checked + span {
  background: var(--theme--background-accent);
  box-shadow: inset 0 0 0 1px var(--theme--foreground);
}
.categories {
  grid-column: 2 / -1;
  display: grid;
}
.categories span {
  justify-items: start;
  white-space: normal;
  padding-block: 6px;
}
.numeric {
  width: min(100%, 12rem);
  min-width: 0;
}
.numeric input {
  cursor: text;
  width: 100%;
}
.numeric input[aria-invalid="true"] {
  border-color: var(--theme--danger);
}
.numeric small {
  display: flex;
  gap: 4px 8px;
  flex-wrap: wrap;
  margin-top: 4px;
}
.invalid {
  flex-basis: 100%;
  color: var(--theme--danger);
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
  .dialogue > label.inline {
    flex-wrap: nowrap;
  }
  .step {
    grid-template-columns: auto 1fr;
    align-items: baseline;
  }
  .automatic,
  .numeric,
  .options {
    grid-column: 1/-1;
  }
  .options span {
    min-height: 38px;
  }
}
</style>
