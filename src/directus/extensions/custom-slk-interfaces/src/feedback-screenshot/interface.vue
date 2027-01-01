<template>
  <img v-if="value" :src="`data:image/jpeg;base64,${value}`" alt="" />
</template>

<script setup lang="ts">
defineProps<{ value?: string | null }>();
</script>

<style scoped>
img {
  display: block;
  max-width: 100%;
  height: auto;
  border: 1px solid var(--theme--border-color);
}
</style>
