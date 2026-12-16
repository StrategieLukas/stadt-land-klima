<template>
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <!-- The CMS can be on a separate origin. Load the artwork as an image,
         since an external CSS mask would require CORS permission. -->
    <defs>
      <mask :id="maskId" style="mask-type: alpha">
        <image :href="src" width="100" height="100" />
      </mask>
    </defs>
    <rect width="100" height="100" fill="currentColor" :mask="`url(#${maskId})`" />
  </svg>
</template>

<script setup lang="ts">
defineProps<{ src: string | undefined }>();
const maskId = useId();
</script>
