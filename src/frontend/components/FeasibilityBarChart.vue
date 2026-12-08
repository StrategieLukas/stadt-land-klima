<template>
  <figure class="m-0 flex min-w-0 flex-col items-center">
    <img
      :src="icon"
      alt=""
      class="slk-sector-detail-icon h-auto w-12 rounded-full opacity-50 md:w-14 lg:w-18"
      :class="{ 'slk-theme-icon--light': darkIcon }"
    />
    <img
      v-if="darkIcon"
      :src="darkIcon"
      alt=""
      class="slk-sector-detail-icon slk-theme-icon--dark h-auto w-12 opacity-50 md:w-14 lg:w-18"
    />
    <div
      v-if="value !== null"
      role="meter"
      :aria-label="label"
      :aria-valuenow="value"
      :aria-valuemin="0"
      :aria-valuemax="max"
      class="-mt-2 flex h-10 w-12 items-end gap-1 md:w-14 lg:w-18"
    >
      <div
        v-for="index in max"
        :key="index"
        class="flex-1"
        :class="value >= index ? 'bg-light-blue' : 'bg-(--slk-border-strong)'"
        :style="{ height: (index / max) * 100 + '%' }"
      ></div>
    </div>
    <div v-else class="-mt-2 flex h-10 items-end text-center text-xs text-(--slk-text-muted)">
      {{ $t("generic.not_entered") }}
    </div>
    <figcaption class="text-center text-sm wrap-break-word text-gray">{{ label }}</figcaption>
  </figure>
</template>
<script setup lang="ts">
defineProps({
  icon: {
    type: String,
    required: true,
  },
  darkIcon: {
    type: String as PropType<string | undefined>,
    default: "",
  },
  label: {
    type: String,
    required: true,
  },
  value: {
    type: Number as PropType<number | null>,
    default: 0,
  },
  max: {
    type: Number as PropType<number | undefined>,
    default: 5,
  },
});
</script>
