<template>
  <g
    :transform="
      label.rotate ? `translate(${label.x} ${label.y}) rotate(${label.rotate})` : `translate(${label.x} ${label.y})`
    "
    aria-hidden="true"
  >
    <svg
      v-if="icon && label.icon"
      :x="-label.icon / 2"
      :y="top"
      :width="label.icon"
      :height="label.icon"
      :viewBox="`0 0 ${ORGANISATION_ICON_VIEWBOX} ${ORGANISATION_ICON_VIEWBOX}`"
      overflow="visible"
    >
      <path :d="icon" :style="{ fill: color }" />
    </svg>
    <text :font-size="label.fontSize" :style="{ fill: color }" text-anchor="middle">
      <tspan
        v-for="(line, index) in label.lines"
        :key="index"
        x="0"
        :y="textCentre + (index - (label.lines.length - 1) / 2) * label.fontSize * LABEL_LINE_HEIGHT"
        dominant-baseline="central"
      >
        {{ line }}
      </tspan>
    </text>
  </g>
</template>

<script setup lang="ts">
import { LABEL_ICON, LABEL_LINE_HEIGHT, labelHeight, type FlowerLabel } from "~/shared/organisationFlowerLayout";
import { ORGANISATION_ICON_VIEWBOX } from "~/shared/organisationTeamIcons";

const props = defineProps<{ label: FlowerLabel; color: string; icon?: string }>();

const hasIcon = computed(() => Boolean(props.icon && props.label.icon));
/** Top edge of the label block, which is centred on the layout anchor. */
const top = computed(() => -labelHeight(props.label.fontSize, props.label.lines.length, hasIcon.value) / 2);
const textCentre = computed(() =>
  hasIcon.value
    ? top.value +
      props.label.icon +
      props.label.fontSize * LABEL_ICON.gap +
      (props.label.lines.length * props.label.fontSize * LABEL_LINE_HEIGHT) / 2
    : 0,
);
</script>
