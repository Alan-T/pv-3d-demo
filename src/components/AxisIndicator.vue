<script setup lang="ts">
import type { Camera } from 'three';
import { shallowRef } from 'vue';

const axes = [
  { label: 'X 北', color: '#ce3548' },
  { label: 'Y 上', color: '#008454' },
  { label: 'Z 东', color: '#2464db' },
];

function projectAxes(camera: Camera) {
  // 视图矩阵前三列是世界轴在相机坐标系中的方向。SVG 的 Y 轴向下。
  const m = camera.matrixWorldInverse.elements;
  const projected = axes.map((axis, i) => {
    const x = m[4 * i], y = -m[4 * i + 1], z = m[4 * i + 2];
    const angle = Math.atan2(y, x);
    const scale = Math.hypot(x, y);
    const length = scale < 0.1 ? 0 : Math.max(13, 33 * scale);
    return {
      ...axis, x, y, z, angle, length, offset: 0,
      tx: (length + 16) * Math.cos(angle),
      ty: (length + 12) * Math.sin(angle),
    };
  });

  // 正对视线的轴用点或叉表示，文字放到其余两轴之间的空白侧。
  const axial = projected.find(axis => !axis.length);
  if (axial) {
    const others = projected.filter(axis => axis !== axial);
    axial.tx = -18 * (others[0].x + others[1].x);
    axial.ty = -18 * (others[0].y + others[1].y);
  }

  // 垂直组件等视角下，两轴可能同向投影，沿垂线错开标识。
  for (const [i, a] of projected.entries()) {
    for (const b of projected.slice(i + 1)) {
      if (!a.length || !b.length) continue;
      const alignment = Math.cos(a.angle - b.angle);
      if (alignment <= 0.75) continue;
      const side = a.x * b.y - a.y * b.x >= 0 ? 1 : -1;
      const spread = side * (alignment - 0.75) / 0.25;
      for (const [axis, shift] of [[a, -spread], [b, spread]] as const) {
        axis.offset = shift * 2.5;
        axis.tx -= shift * 17 * Math.sin(axis.angle);
        axis.ty += shift * 17 * Math.cos(axis.angle);
      }
    }
  }
  return { projected, axial };
}

const indicator = shallowRef<ReturnType<typeof projectAxes>>();
function update(camera: Camera) {
  indicator.value = projectAxes(camera);
}
defineExpose({ update });
</script>

<template>
  <svg class="axis-indicator" viewBox="-66 -58 132 116" role="img" aria-label="坐标方向，X 向北，Y 向上，Z 向东">
    <g v-for="axis in indicator?.projected" :key="axis.label" :color="axis.color" fill="currentColor">
      <g v-if="axis.length" :transform="`rotate(${axis.angle * 180 / Math.PI}) translate(0 ${axis.offset})`">
        <path :d="`M0 -1.2 H${axis.length - 8} v-2.5 l9 3.7 -9 3.7 v-2.5 H0 Z`" />
      </g>
      <text :x="axis.tx" :y="axis.ty" text-anchor="middle" dy=".35em">{{ axis.label }}</text>
    </g>
    <g v-if="indicator?.axial" :color="indicator.axial.color">
      <circle r="6" stroke="currentColor" stroke-width="2" fill="white" />
      <circle v-if="indicator.axial.z > 0" r="2.5" fill="currentColor" />
      <path v-else d="M-2.5 -2.5L2.5 2.5 M-2.5 2.5L2.5 -2.5" stroke="currentColor" stroke-width="1.8" />
    </g>
    <circle v-else r="3.5" fill="#526174" stroke="white" stroke-width="1.5" />
  </svg>
</template>

<style scoped>
.axis-indicator {
  position: absolute; left: 6px; bottom: 38px; width: 132px;
  pointer-events: none; user-select: none;
}
text {
  font: 600 13px "Segoe UI", "Microsoft YaHei", sans-serif;
  paint-order: stroke; stroke: #fff; stroke-width: 3px; stroke-linejoin: round;
}
@media (max-width: 760px), (max-height: 520px) {
  .axis-indicator { left: 2px; bottom: 26px; width: 104px; }
}
</style>
