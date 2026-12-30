<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { TinyOption } from '@opentiny/vue';
import type { MemberKey } from '../domain/design-types.ts';
import { findSection, getSectionLibrary, getSectionSpec, normalizeSection } from '../domain/specs/section-spec.ts';
import FieldSelect from './FieldSelect.vue';

const props = defineProps<{ member: MemberKey; value: string; material: string; label: string; disabled?: boolean; screwPile?: boolean }>();
const emit = defineEmits<{ change: [value: string] }>();
const searchable = computed(() => !['postTie', 'beamTie', 'purlinTie'].includes(props.member));
const gradeSuffix = computed(() => (props.member === 'beamTie' || (props.screwPile && props.member === 'postTie'))
  && props.material ? `-${props.material}` : '');
const select = ref<InstanceType<typeof FieldSelect> | null>(null);
const expanded = ref(false);
const query = ref('');
const highlighted = ref('');
const options = computed(() => {
  const current = getSectionSpec(props.value, props.member, props.screwPile);
  if (searchable.value && !expanded.value) return current ? [current] : [];
  const library = getSectionLibrary(props.member, props.screwPile);
  if (!searchable.value) return library;
  if (current && !library.some(section => section.name === current.name)) library.unshift(current);
  const filter = normalizeSection(query.value);
  return filter ? library.filter(section => normalizeSection(section.name).includes(filter)) : library;
});

function onVisibleChange(visible: boolean) {
  const match = !visible && findSection(props.member, query.value, props.screwPile);
  if (match && match.name !== props.value) emit('change', match.name);
  expanded.value = visible;
  query.value = '';
  highlighted.value = '';
}

function choose(value: string) {
  query.value = '';
  emit('change', value);
}

function onInput(event: Event) {
  if (event.target instanceof HTMLInputElement) query.value = event.target.value;
  highlighted.value = '';
}

const optionId = (name: string) => `section-${props.member}-option-${name}`;

function onKeydown(event: KeyboardEvent) {
  if (!expanded.value || !searchable.value || event.isComposing || !(event.target instanceof HTMLInputElement)) return;
  if (event.key === 'Escape') query.value = '';
  if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
  // TinySelect 异步更新选项索引，快速粘贴和连续按键时按当前候选值导航。
  event.preventDefault();
  event.stopPropagation();
  const typed = event.target.value;
  const choices = options.value;
  const current = highlighted.value || (typed ? findSection(props.member, typed, props.screwPile)?.name : props.value);
  if (event.key === 'Enter') {
    if (!current) return;
    choose(current);
    select.value?.blur();
  } else if (choices.length) {
    const index = choices.findIndex(section => section.name === current);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = choices[(index + step + choices.length) % choices.length];
    highlighted.value = next.name;
    nextTick(() => document.getElementById(optionId(next.name))?.scrollIntoView({ block: 'nearest' }));
  }
}
</script>

<template>
  <field-select ref="select" :id="`section-${member}`" :value="value" :label="`${label}截面`" :disabled="disabled"
    :filterable="searchable" :filter-method="(text: string) => query = text"
    :active-option-id="highlighted ? optionId(highlighted) : undefined"
    :title="searchable ? '可输入型号筛选，支持 *、x、× 分隔' : gradeSuffix ? value + gradeSuffix : undefined"
    no-match-text="没有匹配的截面" no-data-text="没有匹配的截面"
    @input.capture="onInput" @keydown.capture="onKeydown" @visible-change="onVisibleChange" @change="choose">
    <tiny-option v-for="section in options" :id="optionId(section.name)" :key="section.name"
      :class="{ hover: highlighted === section.name }" :value="section.name" :label="section.name">
      {{ section.name }}{{ gradeSuffix }}
    </tiny-option>
  </field-select>
</template>
