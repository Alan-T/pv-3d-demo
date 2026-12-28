<script setup lang="ts">
import type { ViewName } from '../model/joint-view-types.ts';

defineProps<{ view: ViewName }>();
</script>

<template>
  <svg class="view-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
    <g v-if="view === '3d'">
      <path class="base" d="M3 6.9 12 2.1 21 6.9V17.1L12 21.9 3 17.1Z" />
      <path class="shade" d="M12 11.7 21 6.9V17.1L12 21.9Z" />
      <path class="face" d="M3 6.9 12 2.1 21 6.9 12 11.7Z" />
    </g>
    <g v-else-if="view === 'side'">
      <path d="M4.5 11.6V19.5M19.5 5V19.5M2 19.5H22" />
      <path stroke="currentColor" stroke-width="2.4" d="M2.2 12.55 21.8 3.95" />
    </g>
    <g v-else-if="view === 'front'">
      <path d="M4.5 9V19.5M19.5 9V19.5M2 19.5H22" />
      <rect class="face" x="2.1" y="4.4" width="19.8" height="5.2" rx=".7" stroke-width="1.9" />
    </g>
    <g v-else-if="view === 'top'">
      <rect class="base" x="2.5" y="4.1" width="19" height="15.8" rx="1.2" />
      <path stroke="currentColor" stroke-width="1.65" d="M9 5.05V18.95M15 5.05V18.95M3.5 12H20.5" />
    </g>
    <g v-else-if="view === 'normal'" transform="translate(13 15.6) rotate(-27)">
      <path class="face" stroke-width="1.75" d="M-10 0H9.8V2.7H-10Z" />
      <path stroke-width="2" d="M0 -13.5V-2.8M-3.65 -6.4 0 -2.8 3.65 -6.4" />
    </g>
    <g v-else-if="view === 'joint-iso'">
      <path class="base" d="M2.3 9.25 12 3.7 21.7 9.25V14.75L12 20.3 2.3 14.75Z" />
      <path d="M12 14.8V20.3" />
      <path class="shade" d="M2.3 9.25 12 3.7 21.7 9.25 12 14.8Z" />
      <ellipse class="face" cx="12" cy="9.25" rx="3.5" ry="1.9" stroke-width="1.8" />
    </g>
    <g v-else-if="view === 'joint-elev'">
      <rect class="base" x="3.5" y="3.5" width="17" height="17" rx="1.2" />
      <circle class="face" cx="12" cy="12" r="4.25" />
    </g>
  </svg>
</template>

<style scoped>
.view-icon { flex: none; pointer-events: none; color: var(--blue); stroke: #334861; }
.base { fill: #f6f9fe; }
.shade { fill: #eef4ff; }
.face { stroke: currentColor; fill: #dceaff; }
.on .view-icon { color: inherit; stroke: currentColor; }
.on .base { fill: #ffffff08; }
.on .shade { fill: #ffffff1f; }
.on .face { fill: #ffffff33; }
</style>
