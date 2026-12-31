<script setup lang="ts">
import { fastenerLabel } from '../domain/specs/fastener-spec.ts';
import { TIE_RULES } from '../config/engineering-rules.ts';
import { TinyOption } from '@opentiny/vue';
import { computed } from 'vue';
import { getClampSpec } from '../domain/specs/clamp-spec.ts';
import FieldSelect from './FieldSelect.vue';
import ViewIcon from './ViewIcon.vue';
import type { DesignerSnapshot } from '../app/designer-snapshot.ts';
import type { PresetId } from '../domain/design-types.ts';
import type { RoofSide } from '../domain/roof-layout.ts';
import { isTieJoint, type JointType, type ViewName } from '../model/joint-view-types.ts';
const props = defineProps<{ snapshot: DesignerSnapshot; ready?: boolean }>();
const clampSpec = computed(() => getClampSpec(props.snapshot.parameters.modT, props.snapshot.parameters.clampL));
const singlePost = computed(() => props.snapshot.parameters.singlePost);
const screw = computed(() => props.snapshot.parameters.pileFoundationType === 'd');
const showSides = computed(() => !singlePost.value || !['pedestal', 'screw', 'foot', 'top'].includes(props.snapshot.jointType));
defineEmits<{ view: [name: ViewName]; joint: [kind: 'side' | 'type', value: JointType | number]; preset: [id: PresetId]; roofSide: [side: RoofSide] }>();
const roofSides = [['left', '左坡'], ['right', '右坡']] as const;

const views: [ViewName, string, string?][] = [
  ['3d', '3D 视图'], ['side', '侧视图'], ['front', '正视图'], ['top', '俯视图'],
  ['normal', '垂直组件', '垂直于组件面看，组件半透明，便于看檩条'],
];
const joints = computed<[JointType, string, string][]>(() => [
  ['pedestal', '立柱-水泥台', '查看柱脚底板、加强筋和水泥台上的锚栓连接'],
  ['screw', '立柱-螺旋桩', '查看桩口垫圈、顶紧螺栓和对穿螺栓'],
  ['foot', '斜撑-立柱', screw.value ? '查看斜撑与圆管立柱的 A+B 抱箍及 M12×45 螺栓' : singlePost.value
    ? `查看前后斜撑下端与同一根立柱的连接板和 ${fastenerLabel('foot')} 螺栓`
    : `斜撑下端：连接板 + 3 颗 ${fastenerLabel('foot')}`],
  ['top', '立柱-斜梁', screw.value ? '查看圆管柱顶的铰链连接器及斜梁下翼缘的连接螺栓'
    : `柱顶：斜梁腹板贴立柱腹板，1 颗 ${fastenerLabel('top')}，立柱上竖向长圆孔`],
  ['btop', '斜撑-斜梁', `斜撑上端：斜撑腹板贴斜梁腹板，1 颗 ${fastenerLabel('btop')}`],
  ['clip', '檩条-斜梁', `L 形檩托 + 2 颗 ${fastenerLabel('clip')}；组件 ${fastenerLabel('module')} 安装螺栓`],
  ['mod', '檩条-组件', `查看相邻组件与檩条的连接。螺栓固定时缝两侧各用 1 颗 ${fastenerLabel('module')}，压块固定时缝上用 1 个中压块和 1 颗内六角螺栓。`],
  ['splice', '檩条-檩条', '预览实际檩条切割接头'],
  ['braceTie', '斜撑拉杆', `查看拉杆腹板与前后斜撑翼缘的连接，采用 ${fastenerLabel('braceTie')} 外六角螺栓`],
  ['postTie', '立柱拉杆', screw.value ? '查看圆钢拉杆、直角连接件与立柱抱箍'
    : `查看${singlePost.value ? '' : '后排'}拉杆与立柱前后翼缘的连接。${fastenerLabel('postTie')} 外六角螺栓，两面平垫，螺母侧加弹垫。`],
  ['beamTie', '斜梁拉杆', '查看圆钢穿过斜梁腹板后由扇形垫片、大平垫、弹垫和双螺母固定的节点'],
  ['purlinTie', '檩条拉杆', `正视查看檩条槽内的螺栓头，轴测查看拉杆下方的螺母。Ø${TIE_RULES.purlinTie.holeRadius * 2} 通孔，${fastenerLabel('purlinTie')} 外六角螺栓，两面平垫，螺母侧加弹垫。`],
]);
const visibleJoints = computed(() => joints.value.filter(([type]) => {
  const p = props.snapshot.parameters;
  if (type === 'pedestal') return !!props.snapshot.pedestalSpecs;
  if (type === 'screw') return screw.value;
  if (type === 'braceTie') return p.singlePost && p.braceTieEnabled;
  if (type === 'postTie') return !p.singlePost || p.postTieEnabled;
  if (type === 'beamTie') return p.beamTieEnabled;
  return true;
}));

function unavailableReason(type: JointType) {
  if (type === 'splice' && !props.snapshot.spliceAvailable) return '当前檩条没有切割接头或未选择有效连接件';
  if (isTieJoint(type) && !props.snapshot.tieJointAvailable?.[type]?.some(Boolean)) {
    if (type === 'braceTie') return '当前未布置有效的斜撑拉杆';
    if (type === 'beamTie') return '当前未布置有效的斜梁拉杆';
    if (type === 'postTie') return `当前${singlePost.value || screw.value ? '' : '后排'}未布置有效的立柱拉杆`;
    return '当前未布置檩条拉杆';
  }
  return '';
}

function sideAvailable(side: number) {
  const type = props.snapshot.jointType;
  return !isTieJoint(type) || !!props.snapshot.tieJointAvailable?.[type]?.[side];
}

/** 按节点类型给前后侧按钮显示不同的短标签，与其他节点的"前侧/后侧"保持一致的位置。 */
function sideLabel(side: number) {
  if (['pedestal', 'screw'].includes(props.snapshot.jointType)) return side ? '后柱' : '前柱';
  if (props.snapshot.jointType === 'braceTie' || (singlePost.value && props.snapshot.jointType === 'btop')) {
    return side ? '后斜撑' : '前斜撑';
  }
  if (props.snapshot.jointType === 'beamTie') return side ? '高端' : '低端';
  if (screw.value && props.snapshot.jointType === 'postTie') return singlePost.value ? (side ? '上端' : '下端') : (side ? '后排' : '前排');
  if (props.snapshot.jointType === 'postTie') return side ? '后翼缘' : '前翼缘';
  if (props.snapshot.jointType === 'purlinTie') return side ? '高檩条' : '低檩条';
  return side ? '后侧' : '前侧';
}

function sideTitle(side: number) {
  if (props.snapshot.jointType === 'screw') return `查看${sideLabel(side)}与螺旋桩的连接`;
  if (screw.value && props.snapshot.jointType === 'postTie') return `查看${sideLabel(side)}拉杆抱箍`;
  if (props.snapshot.jointType === 'pedestal') return `查看${sideLabel(side)}与水泥台的连接`;
  if (props.snapshot.jointType === 'braceTie') {
    return `${sideLabel(side)}翼缘与拉杆的连接${sideAvailable(side) ? '' : '，当前未布置有效拉杆'}`;
  }
  if (props.snapshot.jointType === 'beamTie') return `斜梁${side ? '高' : '低'}端的圆钢拉杆连接`;
  if (props.snapshot.jointType === 'postTie') {
    return `${singlePost.value ? '' : '后排'}立柱拉杆${sideLabel(side)}连接${sideAvailable(side) ? '' : '，当前未生成有效拉杆'}`;
  }
  if (props.snapshot.jointType === 'purlinTie') {
    return `檩条拉杆与${side ? '最高' : '最低'}一根檩条连接${sideAvailable(side) ? '' : '：当前未布置拉杆'}`;
  }
  if (singlePost.value) {
    if (props.snapshot.jointType === 'btop') return `${sideLabel(side)}上端与斜梁的连接`;
    return `查看${side ? '后侧最高' : '前侧最低'}一根檩条的连接`;
  }
  return `${side ? '后' : '前'}立柱一侧（檩条-斜梁、檩条-组件：${side ? '最高' : '最低'}一根檩条）`;
}

function elevTitle() {
  if (screw.value && props.snapshot.jointType === 'postTie') return '正视圆钢拉杆与抱箍连接件';
  if (props.snapshot.jointType === 'braceTie') return '正对斜撑翼缘，查看拉杆连接位置和尺寸';
  if (props.snapshot.jointType === 'beamTie') return '正对斜梁腹板查看圆钢穿孔位置';
  if (props.snapshot.jointType === 'postTie') return '正对立柱翼缘，查看拉杆连接位置和尺寸';
  if (props.snapshot.jointType === 'purlinTie') return '正视查看檩条槽内的螺栓头';
  return '正对当前节点连接面，查看连接位置和尺寸';
}

function isoTitle() {
  if (screw.value && props.snapshot.jointType === 'postTie') return '查看立柱抱箍及拉杆端部紧固件';
  if (props.snapshot.jointType === 'pedestal') return '从柱脚斜上方查看底板、加强筋和锚栓布置';
  if (props.snapshot.jointType === 'braceTie') return '从斜撑翼缘外侧查看拉杆端部、螺栓和垫圈';
  if (props.snapshot.jointType === 'beamTie') return '从斜梁腹板外侧上方查看扇形垫片、大平垫、弹垫和双螺母';
  if (props.snapshot.jointType === 'postTie') return '略偏一侧看，查看拉杆贴柱翼缘的螺栓和垫圈';
  if (props.snapshot.jointType === 'purlinTie') return '从下方轴测查看拉杆螺母和杆端';
  return '略偏一侧、偏上看，看得出螺栓和板厚';
}
</script>

<template>
  <header id="bar">
    <div class="title">
      <div class="title-row">
        <b>光伏固定支架 3D 设计</b>
        <field-select id="drawing-preset" class="drawing-preset" label="切换图纸" title="切换图纸" :value="snapshot.preset"
          :disabled="!ready" @change="$emit('preset', $event as PresetId)">
          <tiny-option value="A" label="图纸一" title="2 排组件 · 螺栓固定" />
          <tiny-option value="B" label="图纸二" title="3 排组件 · 压块固定 · 带外斜撑" />
          <tiny-option value="C" label="图纸三" title="单立柱 · 锤入桩 · 2 排组件 · 螺栓固定" />
          <tiny-option value="D" label="图纸四" title="双立柱 · 水泥台桩 · 2 排组件 · 螺栓固定" />
          <tiny-option value="E" label="图纸五" title="双立柱 · 螺旋桩 · 2 排组件 · 带外斜撑" />
        </field-select>
      </div>
      <small>{{ snapshot.report?.title ?? `固定倾角 · ${singlePost ? '单立柱' : '双立柱'} · 组件竖排 ${snapshot.parameters.rows} 块（单位 mm）` }}</small>
    </div>
    <nav class="views main-views" aria-label="视角">
      <button v-for="[value, label, title] in views" :key="value" :data-view="value" :title="title" :disabled="!ready"
        :class="{ on: snapshot.view === value }" :aria-pressed="snapshot.view === value" @click="$emit('view', value)">
        <view-icon :view="value" />{{ label }}
      </button>
      <div v-if="snapshot.roof && (snapshot.view === 'normal' || snapshot.view.startsWith('joint'))"
        class="roof-sides" role="group" aria-label="查看坡面">
        <button v-for="[side, label] in roofSides" :key="side" :data-roof-side="side" :disabled="!ready"
          class="chip" :aria-pressed="snapshot.roofSide === side" :class="{ on: snapshot.roofSide === side }"
          @click="$emit('roofSide', side)">{{ label }}</button>
      </div>
    </nav>
    <nav class="views vgroup" :class="{ compact: visibleJoints.length > 8 }" aria-label="连接节点详图">
      <span class="glabel">连接节点</span>
      <button v-for="[value, label, title] in visibleJoints" :key="value" class="chip" :data-jtype="value"
        :class="{ on: (snapshot.jointType === 'side' ? 'mod' : snapshot.jointType) === value }"
        :disabled="!ready || !!unavailableReason(value)"
        :title="unavailableReason(value) || title"
        @click="$emit('joint', 'type', value)">{{ label }}</button>
      <template v-if="snapshot.parameters.fix === 'clamp' && ['mod', 'side'].includes(snapshot.jointType)">
        <span class="sep" data-clampopt></span>
        <button class="chip" data-clamp="mod" data-clampopt :disabled="!ready" :class="{ on: snapshot.jointType === 'mod' }"
          :title="`组件缝上的中压块 ${clampSpec.mid.name}，配 1 颗 ${clampSpec.bolt.name} 内六角螺栓`" @click="$emit('joint', 'type', 'mod')">中压块</button>
        <button class="chip" data-clamp="side" data-clampopt :disabled="!ready" :class="{ on: snapshot.jointType === 'side' }"
          :title="`阵列东端的边压块 ${clampSpec.edge.name}，配 1 颗 ${clampSpec.bolt.name} 内六角螺栓`"
          @click="$emit('joint', 'type', 'side')">边压块</button>
      </template>
      <template v-if="showSides">
        <span class="sep"></span>
        <button v-for="side in [0, 1]" :key="side" class="chip" :data-joint="side"
          :disabled="!ready || !sideAvailable(side)" :class="{ on: snapshot.jointSel === side }"
          :title="sideTitle(side)" @click="$emit('joint', 'side', side)">{{ sideLabel(side) }}</button>
      </template>
      <span class="sep"></span>
      <button data-view="joint-iso" :disabled="!ready" :class="{ on: snapshot.view === 'joint-iso' }"
        :aria-pressed="snapshot.view === 'joint-iso'" :title="isoTitle()" @click="$emit('view', 'joint-iso')">
        <view-icon view="joint-iso" />轴测
      </button>
      <button data-view="joint-elev" :disabled="!ready" :class="{ on: snapshot.view === 'joint-elev' }"
        :aria-pressed="snapshot.view === 'joint-elev'" :title="elevTitle()" @click="$emit('view', 'joint-elev')">
        <view-icon view="joint-elev" />正视
      </button>
    </nav>
  </header>
</template>

<style scoped>
button[data-view] { display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; }
.vgroup button[data-view] { gap: 4px; }
.vgroup .view-icon { width: 16px; height: 16px; }
.roof-sides { display: flex; gap: 4px; margin-left: 4px; border-left: 1px solid var(--line); padding-left: 10px; }
.vgroup.compact { column-gap: 3px; }
.vgroup.compact button { padding-inline: 5px; }
@media (760px < width <= 1380px) {
  .views.vgroup:has([data-clamp]) { column-gap: 2px; }
  .views.vgroup:has([data-clamp]) button { padding-inline: 3px; }
}
@media (max-width: 500px) {
  .main-views { column-gap: 3px; }
  .main-views button[data-view] { flex: 1 0 auto; gap: 3px; padding-inline: 2px; font-size: 12px; min-height: 32px; }
  .main-views .view-icon { width: 16px; height: 16px; }
}
</style>
