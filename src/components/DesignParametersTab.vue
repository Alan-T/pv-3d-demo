<script setup lang="ts">
import { computed } from 'vue';
import type { ModelParameters, ParameterKey } from '../domain/design-types.ts';
import { TIE_TYPE_FIELDS } from '../config/parameter-schema.ts';
import { PARAMS } from '../domain/parameter-fields.ts';
import { getPedestalSpec } from '../domain/concrete-pedestal.ts';
import ParameterField from './ParameterField.vue';

const props = defineProps<{ parameters: ModelParameters; ridgeGap?: number; roofSpacingError: string; ready?: boolean }>();
defineEmits<{
  parameter: [key: ParameterKey, value: string | boolean, input?: HTMLInputElement];
}>();

const otherFields = [
  'braceTies', 'beamTies', 'purlinTies', 'purlinClip', 'purlinConnector', 'purlinCutMode', 'slopeEW', 'slopeNS', 'alongSlope',
  'cols', 'pitchEnd', 'pitch', 'pedestalPlate', ...TIE_TYPE_FIELDS.map(field => field.key),
];
const commonFields = computed(() => PARAMS.filter(item => !item.key || (!otherFields.includes(item.key)
  && !(props.parameters.singlePost && (item.key === 'span' || item.key === 'outer'))))
  .map(item => props.parameters.singlePost && (item.key === 'screwLengthF' || item.key === 'screwInsertF')
    ? { ...item, label: item.label.slice(1) } : item));
const visibleTieFields = computed(() => TIE_TYPE_FIELDS.filter(
  field => props.parameters.singlePost || field.key !== 'braceTieEnabled',
));
</script>

<template>
  <fieldset class="pbody panel-fields design-parameters" :disabled="!ready" aria-label="设计参数">
    <h3 id="design-parameters-heading">设计参数</h3>
    <section id="params" aria-labelledby="design-parameters-heading">
      <parameter-field v-for="field in commonFields" :key="field.key || field.keys[0]" :definition="field"
        :parameters="parameters" :disabled="!ready" @change="(...args) => $emit('parameter', ...args)">
        <template v-if="field.key === 'pedestalHeight'" #after-input>
          <small class="field-description">立柱入地深度 0 mm · 底板厚度 {{ getPedestalSpec(parameters.singlePost, parameters.pedestalPlate).plateThickness }} mm</small>
        </template>
        <template v-if="field.key === 'innerPostSpacing' && ridgeGap != null" #after-input>
          <small id="ridge-gap" class="field-description">屋脊间隙 {{ Math.round(ridgeGap) }} mm</small>
          <small v-if="roofSpacingError" id="roof-spacing-error" class="field-description" role="alert">{{ roofSpacingError }}</small>
        </template>
      </parameter-field>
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
#roof-spacing-error { color: var(--bad); }
.tie-types { align-items: start; margin-bottom: 0; }
.tie-options { display: grid; gap: 6px; width: calc(128px + var(--field-unit-width)); }
.tie-options > .prow { margin-bottom: 0; }
</style>
