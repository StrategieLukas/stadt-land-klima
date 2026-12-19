<template>
  <div :id="'block-' + uuid" class="blokkli-block-form-field" :class="widthClass">
    <div v-if="fieldType === 'checkbox'" class="flex items-start gap-3">
      <input
        :id="inputId"
        :name="inputName"
        type="checkbox"
        value="yes"
        class="checkbox mt-1 shrink-0 border-gray-300 checkbox-sm"
        :required="isRequired"
        :disabled="isEditing"
      />
      <label :for="inputId" class="min-w-0 text-sm text-gray-700">
        <span class="inline-flex min-w-0 items-start gap-1">
          <span class="min-w-0">
            <BlokkliField v-if="hasLabelBlocks || isEditing" name="label" :list="props.label || []" tag="span" />
            <span v-if="!hasLabelBlocks && isEditing" class="text-gray-400">
              {{ $t("form_block.field.label_placeholder") }}
            </span>
          </span>
          <span v-if="isRequired" class="text-red-500">*</span>
        </span>
      </label>
    </div>

    <template v-else>
      <label :for="inputId" class="mb-1 block text-sm font-medium text-gray-700">
        <span class="inline-flex min-w-0 items-start gap-1">
          <span class="min-w-0">
            <BlokkliField v-if="hasLabelBlocks || isEditing" name="label" :list="props.label || []" tag="span" />
            <span v-if="!hasLabelBlocks && isEditing" class="text-gray-400">
              {{ $t("form_block.field.label_placeholder") }}
            </span>
          </span>
          <span v-if="isRequired" class="text-red-500">*</span>
        </span>
      </label>

      <textarea
        v-if="fieldType === 'textarea'"
        :id="inputId"
        :name="inputName"
        rows="5"
        maxlength="5000"
        class="textarea w-full"
        :placeholder="placeholder"
        :required="isRequired"
        :disabled="isEditing"
      />

      <select
        v-else-if="fieldType === 'select'"
        :id="inputId"
        :name="inputName"
        class="select w-full"
        :required="isRequired"
        :disabled="isEditing"
      >
        <option value="">{{ $t("form_block.select_placeholder") }}</option>
        <option v-for="choice in choices" :key="choice" :value="choice">{{ choice }}</option>
      </select>

      <input
        v-else
        :id="inputId"
        ref="input"
        :name="inputName"
        :type="fieldType === 'email' ? 'email' : 'text'"
        maxlength="5000"
        class="input w-full"
        :placeholder="placeholder"
        :required="isRequired"
        :autocomplete="autocomplete || undefined"
        :disabled="isEditing"
        @input="manuallyEdited = true"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { campaignTown } from "~/utils/campaign";
import type { FieldListItem } from "#blokkli/types";

const props = defineProps<{
  label?: FieldListItem[] | undefined;
}>();

const { $t } = useNuxtApp();

const isEditing = import.meta.blokkliEditing;

const { options, uuid } = defineBlokkli({
  bundle: "form_field",
  propsFieldMapping: {
    label: { name: "label", type: "field" },
  },
  options: {
    fieldType: {
      type: "radios",
      label: "Feldtyp",
      default: "text",
      options: {
        text: "Text",
        email: "E-Mail",
        textarea: "Mehrzeiliger Text",
        select: "Auswahl",
        checkbox: "Checkbox",
      },
    },
    required: {
      type: "checkbox",
      label: "Pflichtfeld",
      default: false,
    },
    fieldName: {
      type: "text",
      label: "Technischer Feldname",
      default: "",
    },
    placeholder: {
      type: "text",
      label: "Platzhalter",
      default: "",
    },
    choices: {
      type: "text",
      label: "Auswahloptionen (eine pro Zeile)",
      default: "",
    },
    autocomplete: {
      type: "text",
      label: "Autocomplete",
      default: "",
    },
    width: {
      type: "radios",
      label: "Breite",
      default: "full",
      options: {
        full: "Voll",
        half: "Halb",
      },
    },
  },
  editor: {
    addBehaviour: "no-form",
    editTitle: (el) => {
      return el.textContent?.trim() || "Formularfeld";
    },
    mockProps: () => {
      return { label: [] };
    },
  },
});

const fieldType = computed(() => {
  const value = String(options.value.fieldType || "text");
  return ["text", "email", "textarea", "select", "checkbox"].includes(value) ? value : "text";
});

const isRequired = computed(() => options.value.required === true);
const placeholder = computed(() => String(options.value.placeholder || ""));
const autocomplete = computed(() => String(options.value.autocomplete || "").trim());
const hasLabelBlocks = computed(() => Array.isArray(props.label) && props.label.length > 0);

const choices = computed(() => {
  return String(options.value.choices || "")
    .split(/\r?\n/)
    .map((choice) => choice.trim())
    .filter(Boolean);
});

const inputName = computed(() => {
  const configured = normalizeFieldName(String(options.value.fieldName || ""));
  return configured || `field_${uuid.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}`;
});

const town = inject(campaignTown, null);
const input = ref<HTMLInputElement>();
const manuallyEdited = ref(false);
if (town) {
  // A manually edited value always wins, even after another map selection.
  watch(
    [town, input],
    ([selected, element], [previous]) => {
      if (
        element &&
        !manuallyEdited.value &&
        inputName.value === "municipality" &&
        fieldType.value === "text" &&
        (!element.value || element.value === previous)
      )
        element.value = selected;
    },
    { flush: "post" },
  );
}
const inputId = computed(() => `form-field-${inputName.value}-${uuid}`);

const widthClass = computed(() => (options.value.width === "half" ? "sm:col-span-6" : "sm:col-span-12"));

function normalizeFieldName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}
</script>
