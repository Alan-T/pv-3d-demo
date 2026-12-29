<script setup lang="ts">
import type { ProjectInfo, ModelParameters, PresetId, SurfaceFinishKey } from '../domain/design-types.ts';
import { isSurfaceFinishKey } from '../domain/design-types.ts';
import {
  BUILDING_CATEGORIES, DESIGN_METHODS, DESIGN_STANDARDS, PRODUCT_TYPES,
  SURFACE_FINISH_BY_CORROSIVITY, SURFACE_FINISH_OPTIONS, TERRAIN_CATEGORIES, TRADE_TERMS,
} from '../config/catalogs.ts';
import { limits, findParameterField } from '../domain/parameter-fields.ts';
import { useEditableSelects, type SelectChoice } from './select-input.ts';
import { TinyOption, TinySelect } from '@opentiny/vue';
import FieldInput from './FieldInput.vue';
import FieldSelect from './FieldSelect.vue';
import HelpHint from './HelpHint.vue';
import ParameterField from './ParameterField.vue';

type SlopeKey = 'slopeEW' | 'slopeNS';
type NumericKey = { [K in keyof ProjectInfo]: ProjectInfo[K] extends number ? K : never }[keyof ProjectInfo];
type TextKey = Exclude<keyof ProjectInfo, NumericKey>;
type NumericSelectKey = 'productType' | 'buildingCategory';
type FixedChoice = { label: string; value: string | number };
interface FieldOptions {
  label: string;
  hint?: string;
  min?: number; max?: number; step?: number; unit?: string;
}
type Field = FieldOptions & (
  | { key: Exclude<NumericKey, NumericSelectKey>; type: 'number'; parameter?: false; options?: never }
  | { key: TextKey; type?: undefined; parameter?: false; options?: SelectChoice[]; fixedOptions?: false }
  | { key: TextKey | NumericSelectKey; type?: undefined; parameter?: false; options: readonly FixedChoice[]; fixedOptions: true }
  | { key: SlopeKey; type: 'number'; parameter: true; options?: never }
);
type SurfaceFinishField = FieldOptions & {
  key: SurfaceFinishKey; options: SelectChoice[]; fixedOptions?: false;
};

const props = defineProps<{ modelValue: ProjectInfo; parameters: ModelParameters; preset: PresetId; disabled?: boolean }>();
const emit = defineEmits<{
  'update:modelValue': [value: ProjectInfo];
  parameter: [key: SlopeKey | SurfaceFinishKey | 'alongSlope', value: string | boolean, field?: HTMLInputElement];
}>();
const projectSelect = useEditableSelects<TextKey | SurfaceFinishKey>('project',
  key => isSurfaceFinishKey(key) ? props.parameters[key] : props.modelValue[key],
  (key, value) => {
    if (isSurfaceFinishKey(key)) emit('parameter', key, value);
    else emit('update:modelValue', { ...props.modelValue, [key]: value });
  }, () => props.preset);

function labeledChoices(values: string[]) {
  return values.map(value => ({ value, label: value }));
}

const fields: Field[] = [
  { key: 'number', label: '项目编号' },
  { key: 'version', label: '版本' },
  { key: 'name', label: '项目名称' },
  { key: 'customer', label: '客户', options: ['0', '中国能建 CEEC', 'Metka'] },
  { key: 'productType', label: '产品类型', options: PRODUCT_TYPES, fixedOptions: true },
  { key: 'tradeTerm', label: '交易方式', options: TRADE_TERMS, fixedOptions: true },
  { key: 'country', label: '国家', options: ['Romania', 'Oman', 'Mauritania'] },
  { key: 'longitude', label: '经度', type: 'number', min: -180, max: 180, unit: '°' },
  { key: 'latitude', label: '纬度', type: 'number', min: -90, max: 90, unit: '°' },
];

function slopeField(key: SlopeKey, label: string): Field {
  const [min, max, step] = limits(key, props.parameters);
  return { key, label, type: 'number', parameter: true, min, max, step, unit: '%' };
}

const alongSlopeField = findParameterField('alongSlope')!;
const environmentFields: Field[] = [
  { key: 'designStandard', label: '参考规范', options: DESIGN_STANDARDS, fixedOptions: true },
  { key: 'designMethod', label: '设计条文', options: DESIGN_METHODS, fixedOptions: true },
  { key: 'terrainCategory', label: '地面粗糙度', options: labeledChoices(TERRAIN_CATEGORIES.map(row => row.value)), fixedOptions: true },
  { key: 'buildingCategory', label: '建筑类型', options: BUILDING_CATEGORIES, fixedOptions: true },
  { key: 'windSpeed', label: '风速', type: 'number', min: 0, unit: 'm/s' },
  { key: 'snowPressure', label: '雪压', type: 'number', min: 0, unit: 'kN/m²' },
  { key: 'elevation', label: '海拔高度', type: 'number', unit: 'm' },
  { key: 'airDensity', label: '空气密度', type: 'number', min: 0.001, unit: 'kg/m³' },
  slopeField('slopeEW', '东西坡度'),
  slopeField('slopeNS', '南北坡度'),
  { key: 'designLife', label: '设计年限', type: 'number', min: 1, step: 1, unit: '年' },
];
const corrosionFields: Field[] = [
  { key: 'corrosivityCategory', label: '大气腐蚀等级', options: labeledChoices(Object.keys(SURFACE_FINISH_BY_CORROSIVITY)), fixedOptions: true },
];
const surfaceFinishFields: SurfaceFinishField[] = [
  { key: 'moduleFastenerFinish', label: '组件紧固件', options: SURFACE_FINISH_OPTIONS },
  { key: 'otherFastenerFinish', label: '其他紧固件', options: SURFACE_FINISH_OPTIONS },
  { key: 'postFinish', label: '立柱', options: SURFACE_FINISH_OPTIONS },
  { key: 'otherFinish', label: '其他大件', hint: '适用于立柱以外的大件，例如斜梁和檩条。', options: SURFACE_FINISH_OPTIONS },
  { key: 'zamSmallPartFinish', label: '锌铝镁小件', hint: '厚度小于等于 3.5 mm 的小件使用锌铝镁小件表面处理。', options: SURFACE_FINISH_OPTIONS },
  { key: 'smallPartFinish', label: '其他小件', hint: '适用于锌铝镁小件以外的小件。', options: SURFACE_FINISH_OPTIONS },
  { key: 'pileFinish', label: '桩', options: SURFACE_FINISH_OPTIONS },
  { key: 'roundRodFinish', label: '圆钢拉杆', options: SURFACE_FINISH_OPTIONS },
];
const groups = [
  { id: 'basic', title: '项目信息', fields },
  { id: 'environment', title: '规范与环境', fields: environmentFields },
  { id: 'corrosion', title: '腐蚀', fields: corrosionFields },
  { id: 'surface-finish', title: '表面处理', fields: surfaceFinishFields },
];

function fieldValue(field: Field) {
  return field.parameter ? props.parameters[field.key] : props.modelValue[field.key];
}

function changeFixedOption(field: Extract<Field, { fixedOptions: true }>, selected: string) {
  const option = field.options.find(({ value }) => String(value) === selected);
  if (option) emit('update:modelValue', { ...props.modelValue, [field.key]: option.value });
}

function changeField(field: Field, input: HTMLInputElement) {
  if (field.parameter) {
    emit('parameter', field.key, input.value, input);
    return;
  }
  let value: string | number = input.value;
  if (field.type === 'number') {
    const number = Number(value);
    if (value.trim() !== '' && Number.isFinite(number)) {
      const rounded = field.step ? Math.round(number / field.step) * field.step : number;
      value = Math.max(field.min ?? -Infinity, Math.min(field.max ?? Infinity, rounded));
    } else value = fieldValue(field);
    input.value = String(value);
  }
  emit('update:modelValue', { ...props.modelValue, [field.key]: value });
}
</script>

<template>
  <section v-for="group in groups" :key="group.id" class="project-info" :data-project-group="group.id">
    <h3>{{ group.title }}<slot v-if="group.id === 'basic'" name="title-action" /></h3>
    <div v-for="field in group.fields" :key="field.key" class="prow"
      v-show="field.key !== 'designMethod' || modelValue.designStandard.startsWith('US')">
      <div class="pl field-label">
        <label :for="`project-${field.key}`">{{ field.label }}</label>
        <help-hint v-if="field.key === 'terrainCategory'" :label="field.label">
          <table class="terrain-table" aria-label="地面粗糙度分类对照">
            <thead>
              <tr><th scope="col">序号</th><th scope="col">中国</th><th scope="col">欧洲</th><th scope="col">美国</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in TERRAIN_CATEGORIES" :key="row.value">
                <th scope="row">{{ row.value }}</th><td>{{ row.china }}</td><td>{{ row.europe }}</td><td>{{ row.us }}</td>
              </tr>
            </tbody>
          </table>
        </help-hint>
        <help-hint v-else-if="field.key === 'tradeTerm'" :label="field.label">
          <dl class="trade-term-descriptions">
            <template v-for="term in TRADE_TERMS" :key="term.value">
              <dt>{{ term.label }}</dt>
              <dd>{{ term.description }}</dd>
            </template>
          </dl>
        </help-hint>
        <help-hint v-else-if="field.hint" :label="field.label" :text="field.hint" />
      </div>
      <div class="project-value">
        <field-select v-if="field.options && field.fixedOptions" :id="`project-${field.key}`" :value="String(fieldValue(field))"
          :label="field.label" :disabled="disabled" @change="changeFixedOption(field, $event)">
          <tiny-option v-for="option in field.options" :key="option.value" :value="String(option.value)" :label="option.label" />
        </field-select>
        <tiny-select v-else-if="field.options" v-bind="projectSelect(field.key, field.label, field.options)"
          size="mini" tabindex="0" filterable allow-create default-first-option clearable :disabled="disabled" />
        <field-input v-else :id="`project-${field.key}`" :type="field.type || 'text'"
          :value="fieldValue(field)" :title="String(fieldValue(field))"
          :min="field.min" :max="field.max" :step="field.type === 'number' ? (field.step ?? 'any') : undefined"
          @commit="changeField(field, $event)" />
        <span v-if="field.unit" class="project-unit">{{ field.unit }}</span>
      </div>
      <parameter-field v-if="field.key === 'slopeNS' && parameters.slopeNS !== 0 && !parameters.singlePost && parameters.roofType === 0" class="slope-option"
        :definition="alongSlopeField" :parameters="parameters" :disabled="disabled"
        @change="(_, value, input) => emit('parameter', 'alongSlope', value, input)" />
    </div>
  </section>
</template>

<style scoped>
.project-info .prow { grid-template-columns: 72px minmax(0, 1fr); }
.project-info[data-project-group="environment"] > .prow { grid-template-columns: 86px minmax(0, 1fr); }
.terrain-table { border-collapse: collapse; }
.terrain-table th, .terrain-table td { padding: 3px 5px; text-align: start; border: 1px solid #d7e0ec; }
.terrain-table thead { background: #f1f5fa; }
.trade-term-descriptions { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; margin: 0; }
.trade-term-descriptions dt { font-weight: 600; }
.trade-term-descriptions dd { margin: 0; }
.project-info .slope-option { grid-column: 2; grid-template-columns: 1fr; margin: 2px 0 0; }
.project-info[data-project-group="corrosion"] .prow {
  grid-template-columns: 80px minmax(0, 1fr);
}
.project-info[data-project-group="surface-finish"] .prow {
  grid-template-columns: 96px minmax(0, 1fr);
}
.project-info[data-project-group="surface-finish"] .field-label { white-space: nowrap; }
.project-value { display: flex; align-items: center; gap: 6px; min-width: 0; }
.project-value > .tiny-input, .project-value > .tiny-select { width: 100%; min-width: 0; }
.project-unit { flex: none; min-width: 12px; white-space: nowrap; color: var(--muted); font-size: 12px; }
</style>
