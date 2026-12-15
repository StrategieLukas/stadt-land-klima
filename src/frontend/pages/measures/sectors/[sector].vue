<script setup lang="ts">
import type { MeasureSector } from "~/shared/contracts/sectors";
import { singleRouteValue } from "~/shared/routeValues";
const route = useRoute();
const sector = singleRouteValue(route.params.sector);
const catalog = singleRouteValue(route.query.v);
const sectors = await $fetch<MeasureSector[]>("/api/public/sectors");
if (!sector || !sectors.some((value) => value.slug === sector))
  throw createError({ statusCode: 404, statusMessage: "Sector not found" });
await navigateTo({ path: "/measures", query: { sector, v: catalog } }, { redirectCode: 301 });
</script>
<template><div /></template>
