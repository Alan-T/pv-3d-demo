<script setup lang="ts">
import { computed } from 'vue';
import { TinySelect } from '@opentiny/vue';
import type { DesignerSnapshot } from '../app/designer-snapshot.ts';
import type { MaterialKey, MemberKey, ParameterKey } from '../domain/design-types.ts';
import { getLayoutPart, type DrawingLayout } from '../domain/layout-variants.ts';
import { MATERIAL_GRADE_OPTIONS, PURLIN_ACCESSORY_KEYS, SECTION_LABEL } from '../config/catalogs.ts';
import { FIX } from '../config/engineering-rules.ts';
import { findParameterField } from '../domain/parameter-fields.ts';
import { hasSegmentedPiles } from '../domain/pile-post-splice.ts';
import { useEditableSelects } from './select-input.ts';
import ParameterField from './ParameterField.vue';
import SectionSelect from './SectionSelect.vue';

const props = defineProps<{ snapshot: DesignerSnapshot; layout: DrawingLayout; disabled: boolean }>();
const visibleMemberKeys = computed(() => (Object.keys(SECTION_LABEL) as MemberKey[]).filter(key => {
  const { singlePost, braceTieEnabled } = props.snapshot.parameters;
  if (!props.layout.members[key]) return false;
  if (key === 'braceTie') return singlePost && !!braceTieEnabled;
  if (key === 'pileF' || key === 'pileR') return hasSegmentedPiles(props.snapshot.parameters);
  if (key === 'braceOF' || key === 'braceOR') return !!props.snapshot.parameters.outer;
  if (key === 'postTie') return !!props.snapshot.parameters.postTieEnabled;
  if (key === 'beamTie') return !!props.snapshot.parameters.beamTieEnabled;
  return true;
}).map(key => ({
  key, member: props.layout.members[key]!,
  label: props.snapshot.parameters.singlePost && key === 'postF' ? '立柱'
    : props.snapshot.parameters.singlePost && key === 'pileF' ? '桩' : SECTION_LABEL[key],
})));
const braceSpec = computed(() => {
  const [prefix, dimensions, suffix] = (props.snapshot.braceConnectorSpec || '—').split(/([\d.]+×[\d.]+×[\d.]+)/);
  return { prefix, dimensions: dimensions?.replaceAll('×', '*'), suffix: suffix || '' };
});
const emit = defineEmits<{
  parameter: [key: ParameterKey, value: string | boolean, input?: HTMLInputElement];
  section: [key: MemberKey, value: string];
  'material-grade': [key: MaterialKey, value: string];
}>();
const accessoryFields = PURLIN_ACCESSORY_KEYS.map(key => findParameterField(key)!);
const plateField = findParameterField('pedestalPlate')!;
const materialSelect = useEditableSelects<MaterialKey>('grade', key => getLayoutPart(props.layout, key)?.material ?? '',
  (key, value) => emit('material-grade', key, value.trim()));
</script>

<template>
  <section class="layout-parameters layout-member-specs" aria-labelledby="layout-member-heading">
    <h3 id="layout-member-heading">排布规格 <small>{{ layout.label }}</small></h3>
    <div class="spec-row spec-heading">
      <h4>构件截面</h4><span title="可选择或直接输入材质牌号">材质</span>
    </div>
    <div id="sections">
      <div v-for="{ key, member, label } in visibleMemberKeys" :key="key" class="prow spec-row">
        <label class="pl" :for="`section-${key}`">{{ label }}</label>
        <section-select :member="key" :value="member.section" :material="member.material"
          :label="label" :disabled="disabled"
          @change="$emit('section', key, $event)" />
        <tiny-select v-bind="materialSelect(key, `${label}材质`, MATERIAL_GRADE_OPTIONS)" :disabled="disabled"
          :title="member.material || '输入材质牌号'" size="mini" tabindex="0" placeholder="未指定"
          filterable allow-create default-first-option clearable placement="bottom-end" />
      </div>
    </div>
    <div class="spec-row spec-heading spec-divider">
      <h4>檩条附件</h4><span>材质</span>
    </div>
    <parameter-field v-for="field in accessoryFields" :key="field.key"
      class="spec-row" :definition="field" :parameters="snapshot.parameters" :disabled="disabled" @change="(...args) => $emit('parameter', ...args)">
      <template #label>{{ field.key === 'purlinClip' ? '檩托' : '连接件' }}</template>
      <template #after-select>
        <tiny-select v-bind="materialSelect(field.key, `${field.label}材质`, MATERIAL_GRADE_OPTIONS)" :disabled="disabled"
          :title="layout.accessories[field.key].material || '输入材质牌号'" size="mini" tabindex="0" placeholder="未指定"
          filterable allow-create default-first-option clearable placement="bottom-end" />
      </template>
    </parameter-field>
    <div id="brace-connector-specs">
      <div class="spec-row spec-heading spec-divider">
        <h4>斜撑连接件</h4><span>材质</span>
      </div>
      <div class="prow spec-row">
        <label class="pl" for="brace-connector">{{ snapshot.parameters.singlePost ? '连接板' : '前后共用' }}</label>
        <output id="brace-connector" class="brace-connector-spec" aria-describedby="brace-connector-note">{{ braceSpec.prefix }}<span class="spec-dimensions">{{ braceSpec.dimensions }}</span></output>
        <tiny-select v-bind="materialSelect('braceConnector', '斜撑连接件材质', MATERIAL_GRADE_OPTIONS)" :disabled="disabled"
          :title="layout.accessories.braceConnector.material || '输入材质牌号'" size="mini" tabindex="0" placeholder="未指定"
          filterable allow-create default-first-option clearable placement="bottom-end" />
        <small id="brace-connector-note" class="field-description">自动匹配{{ braceSpec.suffix }} · 宽 * 高 * 厚（mm）</small>
      </div>
    </div>
    <div v-if="snapshot.pedestalSpecs" id="pedestal-specs">
      <div class="spec-row spec-heading spec-divider"><h4>水泥台桩柱脚</h4><span>材质</span></div>
      <parameter-field class="spec-row" :definition="plateField" :parameters="snapshot.parameters" :disabled="disabled"
        @change="(...args) => $emit('parameter', ...args)">
        <template #after-select>
          <tiny-select v-bind="materialSelect('pedestalPlate', '底板材质', MATERIAL_GRADE_OPTIONS)" :disabled="disabled"
            :title="layout.accessories.pedestalPlate.material || '输入材质牌号'" size="mini" tabindex="0" placeholder="未指定"
            filterable allow-create default-first-option clearable placement="bottom-end" />
        </template>
      </parameter-field>
      <div class="prow spec-row">
        <label class="pl" for="grade-pedestalWing">加强筋</label>
        <output class="spec-dimensions">{{ layout.accessories.pedestalWing.section }}</output>
        <tiny-select v-bind="materialSelect('pedestalWing', '加强筋材质', MATERIAL_GRADE_OPTIONS)" :disabled="disabled"
          :title="layout.accessories.pedestalWing.material || '输入材质牌号'" size="mini" tabindex="0" placeholder="未指定"
          filterable allow-create default-first-option clearable placement="bottom-end" />
      </div>
      <div class="prow spec-row">
        <span class="pl">锚栓</span>
        <output class="spec-dimensions">M{{ FIX.pedestal.anchor.diameter }}</output>
      </div>
    </div>
  </section>
</template>

<style scoped>
.layout-member-specs { margin-block: 10px 4px; }
.spec-row {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2.28fr) clamp(96px, 31%, 112px);
  align-items: center; column-gap: 4px;
}
.spec-row > :deep(.tiny-select) { width: 100%; min-width: 0; }
.spec-row > :deep(.tiny-select .tiny-input) {
  --tv-Input-suffix-padding-left: 4px;
  --tv-Input-suffix-padding-right: 22px;
  --tv-Input-suffix-right: 2px;
}
.spec-row :deep(.field-label) { gap: 3px; }
.spec-heading { margin: 12px 0 8px; font-size: 12px; color: var(--muted); }
.spec-heading > :first-child { grid-column: 1 / 3; }
.spec-heading h4 { margin: 0; font-size: 14px; color: var(--ink); }
.spec-divider { padding-top: 10px; border-top: 1px solid var(--line); }
#brace-connector-specs .prow { margin-bottom: 0; }
@media (max-width: 340px) {
  .spec-row { grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); }
  .spec-row > :deep(.pl) { grid-column: 1 / -1; }
  .spec-heading > :first-child { grid-column: 1; }
}
.brace-connector-spec { font-size: 12px; color: var(--ink); }
.spec-dimensions { color: var(--blue); }
</style>
