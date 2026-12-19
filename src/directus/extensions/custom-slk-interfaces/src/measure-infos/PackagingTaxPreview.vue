<template>
  <section class="tax" data-testid="packaging-tax" :aria-labelledby="uid">
    <header>
      <div>
        <h3 :id="uid">{{ $t("packaging_tax.title") }}</h3>
        <p v-if="municipality">
          {{ municipality }}<span v-if="state"> · {{ state }}</span>
        </p>
      </div>
      <button v-if="stage" type="button" class="reset" @click="reset">
        <v-icon name="restart_alt" small />{{ $t("packaging_tax.reset") }}
      </button>
    </header>
    <p class="hint">{{ $t("packaging_tax.preview") }}</p>
    <p v-if="result.kind === 'unknown'" class="notice">{{ $t("packaging_tax.unknown") }}</p>
    <div v-else-if="result.kind === 'excluded'" class="notice">
      <strong>{{ $t("rating.not_applicable") }}</strong>
      <p>{{ $t("packaging_tax.bavaria") }}</p>
      <a href="https://www.gesetze-bayern.de/Content/Document/BayKAG-3" rel="noopener noreferrer" target="_blank">
        {{ $t("packaging_tax.law") }} <v-icon name="open_in_new" small />
      </a>
    </div>
    <template v-else>
      <fieldset ref="stages">
        <legend>{{ $t("packaging_tax.stage") }}</legend>
        <div class="stages">
          <label v-for="status in statuses" :key="status">
            <input v-model="stage" type="radio" :name="uid" :value="status" />
            {{ $t("packaging_tax." + status) }}
          </label>
        </div>
      </fieldset>
      <template v-if="result.kind === 'quality'">
        <div class="split">
          <h4>{{ $t("packaging_tax.quality") }}</h4>
          <span>{{ result.answered }} / {{ criteria.length }} {{ $t("packaging_tax.checked") }}</span>
        </div>
        <div v-for="item in criteria" :key="item.id" class="row">
          <div class="split">
            <div class="question">
              <span class="weight">+{{ item.weight }}</span>
              <span :id="uid + item.id">{{ $t("packaging_tax." + item.id) }}</span>
            </div>
            <div class="tools">
              <div class="options" role="radiogroup" :aria-labelledby="uid + item.id">
                <label v-for="choice in options" :key="choice">
                  <input
                    type="radio"
                    :name="uid + item.id"
                    :value="choice"
                    :checked="(answers[item.id] ?? 'open') === choice"
                    @change="answers[item.id] = choice"
                  />
                  <span>{{ $t("packaging_tax." + choice) }}</span>
                </label>
              </div>
              <button
                type="button"
                class="cite"
                :class="{ cited: sources[item.id]?.trim() }"
                :aria-label="$t('packaging_tax.source') + ' · ' + $t('packaging_tax.' + item.id)"
                :title="$t('packaging_tax.source')"
                :aria-controls="uid + 'source' + item.id"
                :aria-expanded="!!expanded[item.id]"
                @click="expanded[item.id] = !expanded[item.id]"
              >
                <v-icon :name="sources[item.id]?.trim() ? 'link' : 'add_link'" />
              </button>
            </div>
          </div>
          <label v-show="expanded[item.id]" :id="uid + 'source' + item.id" class="source">
            {{ $t("packaging_tax.source") }}
            <input
              v-model="sources[item.id]"
              type="text"
              maxlength="500"
              autocomplete="off"
              :placeholder="$t('packaging_tax.reference')"
              @keydown.enter.prevent
            />
          </label>
        </div>
      </template>
      <div v-if="stage" class="result" role="status" aria-atomic="true">
        <div class="split">
          <strong>{{ $t("packaging_tax.result") }}</strong>
          <strong v-if="result.rating !== null" class="rating" :data-level="result.rating">
            {{ $t(levels[result.rating]) }} · {{ result.rating * 100 }} %
          </strong>
          <span v-else-if="stage === 'planned'">{{ $t("packaging_tax.review") }}</span>
          <span v-else>{{ $t("packaging_tax.incomplete") }}</span>
        </div>
        <template v-if="result.kind === 'quality'">
          <p>{{ result.points }} / {{ maxPoints }} {{ $t("packaging_tax.points") }}</p>
          <div class="meter" aria-hidden="true">
            <span v-for="n in maxPoints" :key="n" :class="{ filled: n <= result.points }" />
          </div>
          <p class="scale">{{ $t("packaging_tax.scale") }}</p>
        </template>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { criteria, maxPoints, packagingTaxPreview, type Answers, type Criterion, type Stage } from "./packagingTax";

const props = defineProps<{ municipality: string | null; state: string | null }>();
const uid = useId();
const statuses = ["none", "planned", "adopted", "active"] as const;
const options = ["yes", "no", "open"] as const;
const levels = {
  0: "measure_rating.choices.red",
  0.25: "measure_rating.choices.orange",
  0.5: "measure_rating.choices.yellow",
  0.75: "measure_rating.choices.light_green",
  1: "packaging_tax.dark_green",
};
const stages = ref<HTMLFieldSetElement>();
const stage = ref<Stage | null>(null);
const answers = ref<Answers>({});
const sources = ref<Partial<Record<Criterion, string>>>({});
const expanded = ref<Partial<Record<Criterion, boolean>>>({});
const result = computed(() => packagingTaxPreview(props.state, stage.value, answers.value));

function reset() {
  stage.value = null;
  answers.value = {};
  sources.value = {};
  expanded.value = {};
  stages.value?.querySelector("input")?.focus();
}
</script>

<style scoped>
.tax {
  container-type: inline-size;
  background: var(--theme--background);
  color: var(--theme--foreground);
  padding: 16px;
  border: 1px solid var(--theme--border-color);
  border-radius: var(--theme--border-radius);
  font-size: 14px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
header,
.split,
.stages,
.question,
.tools,
.options,
.reset,
.stages label {
  display: flex;
  align-items: center;
  gap: 8px;
}
header,
.split {
  justify-content: space-between;
  flex-wrap: wrap;
}
h3,
h4,
legend,
strong {
  font-weight: 600;
}
h3 {
  font-size: 18px;
}
h4,
legend {
  font-size: 16px;
}
.hint,
.scale,
.source,
header p,
h4 + span {
  color: var(--theme--foreground);
  font-size: 13px;
}
.hint {
  margin: 4px 0 16px;
}
fieldset {
  margin: 0 0 16px;
  min-width: 0;
  border: 0;
  padding: 0;
}
.stages {
  margin-top: 8px;
  align-items: stretch;
}
.stages label,
.options,
.cite,
.source input {
  border: 1px solid var(--theme--border-color);
  border-radius: var(--theme--border-radius);
}
.stages label {
  flex: 1;
  padding: 10px;
}
label:has(input[type="radio"]),
button {
  cursor: pointer;
}
.stages input {
  appearance: auto;
  accent-color: var(--theme--primary);
  flex-shrink: 0;
  width: 16px;
  height: 16px;
}
.stages label:has(:checked),
.cite.cited {
  background: var(--theme--primary-background);
  border-color: var(--theme--primary);
}
button,
a {
  color: var(--theme--foreground);
}
a {
  text-decoration: underline;
}
button:hover,
a:hover {
  color: var(--theme--foreground-accent);
}
button:focus-visible,
a:focus-visible,
.source input:focus-visible,
label:has(input[type="radio"]:focus-visible) {
  outline: 2px solid var(--theme--primary);
  outline-offset: 2px;
}
.row {
  padding: 12px 0;
  border-bottom: 1px solid var(--theme--border-color-subdued);
}
.question {
  flex: 1;
  align-items: baseline;
}
.weight {
  flex-shrink: 0;
  white-space: nowrap;
  color: var(--theme--foreground);
  background: var(--theme--background-subdued);
  border-radius: var(--theme--border-radius);
  padding: 2px 6px;
  font-size: 13px;
  font-weight: 600;
}
.options {
  gap: 0;
  padding: 2px;
}
.options label {
  position: relative;
}
.options input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}
.options span,
.cite {
  display: grid;
  place-items: center;
  min-height: 32px;
  border-radius: var(--theme--border-radius);
}
.cite {
  width: 38px;
  height: 38px;
}
.options span {
  padding: 0 10px;
  font-weight: 500;
}
.options label:hover span,
.stages label:hover {
  background: var(--theme--background-subdued);
}
.options input:checked + span {
  background: var(--theme--primary-background);
  color: var(--theme--foreground-accent);
  box-shadow: inset 0 0 0 1px var(--theme--primary);
  font-weight: 600;
}
.options input[value="no"]:checked + span {
  background: var(--theme--background-accent);
  box-shadow: inset 0 0 0 1px var(--theme--foreground);
}
.options input[value="open"]:checked + span {
  box-shadow: none;
  background: var(--theme--background-subdued);
  color: var(--theme--foreground);
}
.source {
  display: grid;
  gap: 4px;
  margin-top: 8px;
}
.source input {
  width: 100%;
  padding: 8px;
  color: var(--theme--foreground);
  background: var(--theme--background);
}
.notice,
.result {
  padding: 12px;
  background: var(--theme--background-subdued);
  border-radius: var(--theme--border-radius);
}
.notice p {
  margin: 4px 0 8px;
}
.result {
  margin-top: 12px;
}
.rating {
  border-left: 6px solid var(--level);
  padding-left: 8px;
}
.rating[data-level="0"] {
  --level: var(--theme--danger);
}
.rating[data-level="0.25"] {
  --level: var(--theme--warning);
}
.rating[data-level="0.5"] {
  --level: var(--yellow, var(--theme--warning));
}
.rating[data-level="0.75"] {
  --level: color-mix(in srgb, var(--theme--primary), var(--yellow, var(--theme--warning)) 55%);
}
.rating[data-level="1"] {
  --level: var(--theme--primary-accent);
}
.meter {
  display: flex;
  gap: 3px;
  margin: 8px 0;
}
.meter span {
  flex: 1;
  height: 8px;
  background: var(--theme--border-color);
}
.meter span.filled {
  background: var(--theme--primary);
}
.meter span:is(:nth-child(8), :nth-child(12)) {
  margin-left: 5px;
}
@container (max-width: 34rem) {
  .stages,
  .row .split {
    flex-direction: column;
    align-items: stretch;
  }
  .tools {
    justify-content: space-between;
  }
  .options,
  .options label {
    flex: 1;
  }
  .options span {
    padding: 0 4px;
    min-height: 38px;
  }
}
</style>
