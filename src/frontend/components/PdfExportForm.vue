<template>
  <form
    :action="action"
    :method="publicQuery ? 'get' : 'post'"
    target="_blank"
    v-bind="{ rel: 'noopener', 'accept-charset': 'UTF-8' }"
  >
    <template v-if="publicQuery">
      <input v-for="(value, key) in publicQuery" :key="key" type="hidden" :name="key" :value="String(value)" />
    </template>
    <input v-else type="hidden" name="request" :value="JSON.stringify(request)" />
    <slot />
  </form>
</template>
<script setup lang="ts">
// Only public catalogue and report options belong in the URL. Election answers stay in the POST body.
type PublicPdfQuery = { catalogId: string } | { catalogVersion: string; includeSectors: boolean };
defineProps<
  { action: string } & (
    { publicQuery: PublicPdfQuery; request?: never } | { request: Record<string, unknown>; publicQuery?: never }
  )
>();
</script>
