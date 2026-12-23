<script setup lang="ts">
import { computed } from 'vue';
import type { ModelParameters, ParameterKey, ProjectInfo } from '../domain/design-types.ts';
import { TIE_TYPE_FIELDS } from '../config/parameter-schema.ts';
import { PARAMS } from '../domain/parameter-fields.ts';
import ParameterField from './ParameterField.vue';

const props = defineProps<{ parameters: ModelParameters; productType: ProjectInfo['productType']; ready?: boolean }>();
defineEmits<{
  parameter: [key: ParameterKey, value: string | boolean, input?: HTMLInputElement];
}>();

const otherFields = [
  'beamTies', 'purlinTies', 'purlinClip', 'purlinConnector', 'purlinCutMode', 'slopeEW', 'slopeNS', 'alongSlope',
  'cols', 'pitchEnd', 'pitch', ...TIE_TYPE_FIELDS.map(field => field.key),
];
const commonFields = PARAMS.filter(item => !item.key || !otherFields.includes(item.key));
const visibleTieFields = computed(() => TIE_TYPE_FIELDS.filter(
  field => props.productType !== 112 || field.key !== 'braceTieEnabled',
));
</script>

<template>
  <fieldset class="pbody panel-fields design-parameters" :disabled="!ready" aria-label="设计参数">
    <h3 id="design-parameters-heading">设计参数</h3>
    <section id="params" aria-labelledby="design-parameters-heading">
      <parameter-field v-for="field in commonFields" :key="field.key || field.keys[0]" :definition="field"
        :parameters="parameters" :disabled="!ready" @change="(...args) => $emit('parameter', ...args)" />
      <div class="prow tie-types" role="group" aria-labelledby="tie-types-label">
        <span id="tie-types-label" class="pl">拉杆类型</span>
        <div class="tie-options">
          <parameter-field v-for="field in visibleTieFields" :key="field.key" :definition="field"
            :parameters="parameters" :disabled="!ready" @change="(...args) => $emit('parameter', ...args)" />
        </div>
      </div>
    </section>
    <slot />
  </fieldset>
</template>

<style scoped>
.design-parameters > h3 { margin: 14px 0 0; }
.design-parameters > section:first-of-type { border-bottom: 0; }
.tie-types { align-items: start; margin-bottom: 0; }
.tie-options { display: grid; gap: 6px; width: calc(128px + var(--field-unit-width)); }
.tie-options > .prow { margin-bottom: 0; }
</style>
