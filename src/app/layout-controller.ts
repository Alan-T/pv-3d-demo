import type { CorrosivityCategory, PresetId, ProjectInfo, SharedParameters } from '../domain/design-types.ts';
import { PRESETS } from '../config/presets.ts';
import { SURFACE_FINISH_BY_CORROSIVITY } from '../config/catalogs.ts';
import { DrawingLayouts } from '../domain/layout-variants.ts';
import { clearOuterBraceParameters, defaultTieTypes } from '../domain/model-parameters.ts';
import { resolveMemberSections } from '../domain/specs/section-spec.ts';
import type { RuntimeContext } from '../viewer/runtime-context.ts';

interface LayoutActions {
  closeEdit(commit: boolean): void;
  rebuild(refit?: boolean): void;
  publish(): void;
}

export function createLayoutController({ parameters, state }: RuntimeContext, { closeEdit, rebuild, publish }: LayoutActions) {
  const drawings = Object.fromEntries(
    Object.entries(PRESETS).map(([id, preset]) => [id, new DrawingLayouts(preset)]),
  ) as Record<PresetId, DrawingLayouts>;
  const currentDrawing = () => drawings[state.preset];
  const currentSections = () => resolveMemberSections(currentDrawing().active.members);

  function syncParameters() {
    const drawing = currentDrawing();
    drawing.captureParameters(parameters);
    parameters.innerPostSpacing = drawing.sharedParameters.innerPostSpacing;
    parameters.embed = drawing.sharedParameters.embed;
    parameters.pedestalHeight = drawing.sharedParameters.pedestalHeight;
    // 总长或最大料长变化后，在下一次重建或编辑前同步分段方式。
    const { purlinCutMode = 'auto', purlinCutLengths = [] } = drawing.active;
    parameters.maxPurlin = drawing.sharedParameters.maxPurlin;
    parameters.purlinCutMode = purlinCutMode;
    parameters.purlinCutLengths = [...purlinCutLengths];
  }

  function loadParameters() {
    const next = currentDrawing().getModelParameters();
    // 保持场景内的参数引用不变，同时清掉从双立柱图纸留下的外斜撑字段。
    if (next.singlePost) clearOuterBraceParameters(parameters);
    Object.assign(parameters, next);
  }

  function loadActiveLayout() {
    loadParameters();
    rebuild(true);
  }

  function applyPreset(preset: PresetId) {
    if (!Object.hasOwn(drawings, preset) || preset === state.preset) return;
    closeEdit(true);
    state.preset = preset;
    loadActiveLayout();
  }

  function applyProjectConditions(tradeTerm: ProjectInfo['tradeTerm'], category?: CorrosivityCategory, productType?: ProjectInfo['productType']) {
    const changes: Partial<SharedParameters> = category ? { ...SURFACE_FINISH_BY_CORROSIVITY[category] } : {};
    if (productType !== undefined) Object.assign(changes, defaultTieTypes(productType), { singlePost: productType === 111 });
    const { maxPurlin } = parameters;
    currentDrawing().captureParameters({ ...parameters, ...changes }, tradeTerm);
    loadParameters();
    if (productType !== undefined || parameters.maxPurlin !== maxPurlin) rebuild(productType !== undefined);
    else publish();
  }

  function resetPreset() {
    closeEdit(false);
    currentDrawing().reset();
    loadActiveLayout();
  }

  function selectLayout(id: string) {
    closeEdit(true);
    if (currentDrawing().select(id)) loadActiveLayout();
  }

  function addLayout() {
    closeEdit(true);
    currentDrawing().add();
    loadActiveLayout();
  }

  function removeLayout(id = currentDrawing().activeId) {
    const drawing = currentDrawing();
    closeEdit(true);
    const previous = drawing.activeId;
    if (!drawing.remove(id)) return;
    if (previous !== drawing.activeId) loadActiveLayout();
    else publish();
  }

  function changeLayoutQuantity(value: string) {
    const quantity = currentDrawing().setQuantity(value);
    publish();
    return quantity;
  }

  return {
    currentDrawing, currentSections, syncParameters, applyPreset, resetPreset, applyProjectConditions,
    selectLayout, addLayout, removeLayout, changeLayoutQuantity,
  };
}
