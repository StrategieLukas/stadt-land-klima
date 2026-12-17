<template>
  <div class="mb-4">
    <label for="feedback-screenshot" class="mb-1 block font-semibold">{{ $t("feedback.screenshot.label") }}</label>
    <p id="screenshot-help" class="mb-2 text-sm">{{ $t("feedback.screenshot.help") }}</p>
    <input
      id="feedback-screenshot"
      ref="picker"
      type="file"
      accept="image/png,image/jpeg,image/webp"
      class="file-input w-full"
      aria-describedby="screenshot-help screenshot-status"
      :aria-invalid="invalid"
      @change="selectFile"
    />
    <p id="screenshot-status" role="status" class="mt-1 text-sm">
      {{ invalid ? $t("feedback.screenshot.invalid") : busy ? $t("feedback.screenshot.processing") : "" }}
    </p>
    <img v-if="image" :src="`data:image/jpeg;base64,${image}`" alt="" class="mt-2 max-h-56 max-w-full object-contain" />
    <button v-if="image || invalid || busy" type="button" class="btn mt-2 btn-sm" @click="clear">
      {{ $t("feedback.screenshot.remove") }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { screenshotMaxLength } from "~/shared/contracts/submissions";

const { $t } = useNuxtApp();
const image = defineModel<string | undefined>({ required: true });
const picker = ref<HTMLInputElement>();
const invalid = ref(false);
const busy = ref(false);
let generation = 0;

function clear() {
  generation++;
  image.value = undefined;
  invalid.value = busy.value = false;
  if (picker.value) {
    picker.value.value = "";
    picker.value.setCustomValidity("");
    picker.value.focus();
  }
}

onBeforeUnmount(() => generation++);

async function selectFile() {
  const input = picker.value!;
  const file = input.files?.[0];
  const current = ++generation;
  image.value = undefined;
  invalid.value = false;
  busy.value = !!file;
  input.setCustomValidity(file ? $t("feedback.screenshot.processing") : "");
  if (!file) return;
  let bitmap: ImageBitmap | undefined;
  try {
    if (file.size > 5_000_000 || !["image/png", "image/jpeg", "image/webp"].includes(file.type))
      throw new Error("Unsupported screenshot");
    bitmap = await createImageBitmap(file);
    if (current !== generation) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d")!;
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.75, 0.55]) {
      const encoded = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (encoded && encoded.length <= screenshotMaxLength) {
        image.value = encoded;
        input.setCustomValidity("");
        return;
      }
    }
    throw new Error("Screenshot too large");
  } catch {
    if (current === generation) {
      invalid.value = true;
      input.setCustomValidity($t("feedback.screenshot.invalid"));
    }
  } finally {
    bitmap?.close();
    if (current === generation) busy.value = false;
  }
}
</script>
