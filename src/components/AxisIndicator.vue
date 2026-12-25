<script setup lang="ts">
import type { Camera } from 'three';
import { shallowRef } from 'vue';
import { projectAxes } from '../viewer/axis-indicator.ts';

const indicator = shallowRef<ReturnType<typeof projectAxes>>();
function update(camera: Camera) {
  indicator.value = projectAxes(camera);
}
defineExpose({ update });
</script>

<template>
  <svg class="axis-indicator" viewBox="-66 -58 132 116" role="img" aria-label="坐标方向，X 向北，Y 向上，Z 向东">
    <g v-for="axis in indicator?.projected" :key="axis.label" :color="axis.color" fill="currentColor">
      <g :opacity="axis.opacity" :transform="`rotate(${axis.angle * 180 / Math.PI}) translate(0 ${axis.offset})`">
        <path :d="`M0 -1.2 H${axis.length - 8} v-2.5 l9 3.7 -9 3.7 v-2.5 H0 Z`" />
      </g>
      <text :x="axis.tx" :y="axis.ty" text-anchor="middle" dy=".35em">{{ axis.label }}</text>
    </g>
    <circle r="3.5" fill="#526174" stroke="white" stroke-width="1.5" />
    <g v-if="indicator?.axial" :color="indicator.axial.color" :opacity="1 - indicator.axial.opacity">
      <circle r="6" stroke="currentColor" stroke-width="2" fill="white" />
      <circle v-if="indicator.axial.z > 0" r="2.5" fill="currentColor" />
      <path v-else d="M-2.5 -2.5L2.5 2.5 M-2.5 2.5L2.5 -2.5" stroke="currentColor" stroke-width="1.8" />
    </g>
  </svg>
</template>

<style scoped>
.axis-indicator { width: 132px; }
text {
  font: 600 13px "Segoe UI", "Microsoft YaHei", sans-serif;
  paint-order: stroke; stroke: #fff; stroke-width: 3px; stroke-linejoin: round;
}
@media (max-width: 760px), (max-height: 540px) {
  .axis-indicator { width: 104px; }
}
</style>
