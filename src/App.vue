<script setup lang="ts">
import type { Designer } from './app/designer.ts';
import type { ScaleBar } from './viewer/scale-bar.ts';
import type { ParameterKey, PresetId, ProjectInfo } from './domain/design-types.ts';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import { TinyInput } from '@opentiny/vue';
import { createDesigner } from './app/designer.ts';
import { initialSnapshot } from './app/designer-snapshot.ts';
import { PRESETS } from './config/presets.ts';
import { splitDrawingPreset } from './domain/model-parameters.ts';
import ParameterPanel from './components/ParameterPanel.vue';
import ViewToolbar from './components/ViewToolbar.vue';
import AxisIndicator from './components/AxisIndicator.vue';
import TabList from './components/TabList.vue';

const canvas = ref<HTMLCanvasElement | null>(null);
const axes = ref<InstanceType<typeof AxisIndicator>>();
const scale = shallowRef<ScaleBar>();
const stage = ref<HTMLElement | null>(null);
const editor = ref<{ getInput(): HTMLInputElement } | null>(null);
const dimensionDraft = ref('');
const snapshot = shallowRef(initialSnapshot());
const projects = reactive(Object.fromEntries(
  Object.entries(PRESETS).map(([id, preset]) => [id, splitDrawingPreset(preset).projectInfo]),
) as Record<PresetId, ProjectInfo>);
const projectInfo = computed(() => projects[snapshot.value.preset]);
const ready = ref(false);
const rendered = ref(false);
const failed = ref(false);
const panelCollapsed = ref(false);
const animatePanel = ref(false);
const sheetOpen = ref(false);
const panelTitle = computed(() => panelCollapsed.value ? '展开参数面板' : '收起参数面板');
const storageKey = 'pv3d.panelCollapsed';
let designer: Designer;

try {
  panelCollapsed.value = localStorage.getItem(storageKey) === '1';
} catch { /* Storage can be unavailable in private browsing. */ }

function handleError(error: unknown) {
  console.error(error);
  failed.value = true;
  ready.value = false;
}

onMounted(() => {
  try {
    const dimensionInput = editor.value?.getInput();
    if (!canvas.value || !stage.value || !dimensionInput) throw new Error('无法找到三维画布或尺寸编辑框');
    dimensionInput.id = 'dimEdit';
    dimensionInput.hidden = true;
    designer = createDesigner({
      canvas: canvas.value,
      stage: stage.value,
      editor: dimensionInput,
      onCameraRotate: camera => axes.value?.update(camera),
      onScaleChange: value => { scale.value = value; },
      onUpdate: value => { snapshot.value = value; },
      onReady: () => { rendered.value = true; },
      onError: handleError,
    });
    ready.value = true;
  } catch (error) {
    handleError(error);
  }
});

onBeforeUnmount(() => {
  designer?.dispose();
  ready.value = false;
});

function updateProjectInfo(info: ProjectInfo) {
  const categoryChanged = info.corrosivityCategory !== projectInfo.value.corrosivityCategory;
  const productChanged = info.productType !== projectInfo.value.productType;
  if (categoryChanged || productChanged || info.tradeTerm !== projectInfo.value.tradeTerm) {
    designer.applyProjectConditions(info.tradeTerm, categoryChanged ? info.corrosivityCategory : undefined,
      productChanged ? info.productType : undefined);
  }
  projects[snapshot.value.preset] = info;
}

function resetPreset() {
  const { preset } = snapshot.value;
  projects[preset] = splitDrawingPreset(PRESETS[preset]).projectInfo;
  designer.resetPreset();
}

function changeParameter(key: ParameterKey, value: string | boolean, input?: HTMLInputElement) {
  const normalized = designer.changeParameter(key, value);
  if (input?.type === 'checkbox') input.checked = !!normalized;
  else if (input) input.value = String(normalized);
}

function changeLayoutQuantity(input: HTMLInputElement) {
  input.value = String(designer.changeLayoutQuantity(input.value));
}

function scrollLayouts(event: WheelEvent) {
  const list = event.currentTarget;
  if (!(list instanceof HTMLElement)) return;
  if (event.ctrlKey || event.shiftKey || event.deltaX || list.scrollWidth <= list.clientWidth) return;
  event.preventDefault();
  list.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : 1);
}

function togglePanel() {
  animatePanel.value = true;
  panelCollapsed.value = !panelCollapsed.value;
  try {
    localStorage.setItem(storageKey, panelCollapsed.value ? '1' : '0');
  } catch { /* The current session still keeps the selected state. */ }
}

async function toggleSheet() {
  sheetOpen.value = !sheetOpen.value;
  await nextTick();
  if (ready.value && designer) {
    designer.fitCanvas();
    designer.selectView(snapshot.value.view);
  }
}
</script>

<template>
  <main id="app" :class="{ pcollapsed: panelCollapsed, anim: animatePanel }">
    <div id="stage" ref="stage" role="tabpanel" :aria-labelledby="`layout-tab-${snapshot.activeLayoutId}`" tabindex="0">
      <canvas id="c" ref="canvas"></canvas>
      <div id="loading" role="status" :class="{ done: rendered && !failed, fail: failed }">
        <i></i><span>{{ failed ? '3D 模型加载失败，请用最新版 Chrome / Edge 打开后刷新' : '正在加载 3D 模型…' }}</span>
      </div>
      <view-toolbar :snapshot="snapshot" :ready="ready" @view="name => designer.selectView(name)"
        @roof-side="side => designer.selectRoofSide(side)"
        @joint="(...args) => designer.selectJoint(...args)" @preset="preset => designer.applyPreset(preset)" />
      <tiny-input ref="editor" v-model="dimensionDraft" class="dimension-editor" inputmode="decimal"
        autocomplete="off" spellcheck="false" label="修改尺寸" tabindex="0" />
      <div id="legend">
        <div v-show="rendered && !failed" class="view-guides">
          <axis-indicator ref="axes" />
          <div v-if="scale" class="scale-bar" role="img" :aria-label="`比例尺 ${scale.label}`">
            <span>{{ scale.label }}</span>
            <svg height="9" :width="scale.width" aria-hidden="true">
              <path :d="`M0 0 V7 H${scale.width} V0 M${scale.width / 2} 3 V7`" />
            </svg>
          </div>
        </div>
        <span><i class="sw in"></i>蓝字 = 输入参数（点击可改）</span>
        <span><i class="sw out"></i>黑字 = 推算值</span>
        <span id="hint" class="hint">{{ snapshot.viewLocked ? '视图已锁定：拖动平移 · 滚轮/双指缩放' : '拖动旋转 · 滚轮/双指缩放 · 右键/双指平移' }}</span>
      </div>
      <button id="panelToggle" type="button" aria-controls="panel" :aria-expanded="!panelCollapsed"
        :title="panelTitle" :aria-label="panelTitle" @click="togglePanel">
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
    </div>
    <parameter-panel :project-info="projectInfo" @update:project-info="updateProjectInfo" :snapshot="snapshot" :ready="ready" :open="sheetOpen"
      @parameter="changeParameter" @section="(key, value) => designer.changeSection(key, value)" @material-grade="(key, value) => designer.changeMaterialGrade(key, value)" @reset-preset="resetPreset"
      @layout-quantity="changeLayoutQuantity"
      @purlin-cut-lengths="(lengths, done) => done(designer.changePurlinCutLengths(lengths))"
      @reset-purlin-cut="done => done(designer.resetPurlinCutLengths())"
      @post-mode="(...args) => designer.changePostTieMode(...args)" @post-bay="(...args) => designer.changePostTieBay(...args)"
      @brace-bay="(...args) => designer.changeBraceTieBay(...args)"
      @beam-bay="(...args) => designer.changeBeamTieBay(...args)"
      @purlin-bay="(...args) => designer.changePurlinTieBay(...args)" @display="(...args) => designer.changeDisplay(...args)"
      @toggle-sheet="toggleSheet" />
    <div class="layout-bar">
      <span class="drawing-label" aria-hidden="true">排布方案</span>
      <tab-list class="drawing-tabs" prefix="layout" label="排布方案" controls="stage" closable
        :model-value="snapshot.activeLayoutId" :tabs="snapshot.layouts" :disabled="!ready"
        @update:model-value="id => designer.selectLayout(id)" @remove="id => designer.removeLayout(id)" @wheel="scrollLayouts" />
      <div class="layout-actions">
        <button id="add-layout" type="button" aria-label="新增排布" title="复制当前排布并新增" :disabled="!ready"
          @click="designer.addLayout()">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
          </svg>
        </button>
      </div>
    </div>
  </main>
</template>
