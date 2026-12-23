import type { CorrosivityCategory, PresetId, ProjectInfo, SharedParameters } from '../domain/design-types.ts';
import { PRESETS } from '../config/presets.ts';
import { SURFACE_FINISH_BY_CORROSIVITY } from '../config/catalogs.ts';
import { DrawingLayouts } from '../domain/layout-variants.ts';
import { defaultTieTypes } from '../domain/model-parameters.ts';
import { resolveMemberSections } from '../domain/specs/section-spec.ts';
import type { RuntimeContext } from '../viewer/runtime-context.ts';

interface LayoutActions {
  closeEdit(commit: boolean): void;
  rebuild(refit?: boolean): void;
  publish(): void;
}

export function createLayoutController({ parameters, state }: RuntimeContext, { closeEdit, rebuild, publish }: LayoutActions) {
  const projectTradeTerm = PRESETS[state.preset].tradeTerm;
  const drawings = Object.fromEntries(Object.entries(PRESETS).map(([id, preset]) => {
    const drawing = new DrawingLayouts(preset);
    if (preset.tradeTerm !== projectTradeTerm) drawing.captureParameters({}, projectTradeTerm);
    return [id, drawing] as const;
  }));
  const currentDrawing = () => drawings[state.preset];
  const currentSections = () => resolveMemberSections(currentDrawing().active.members);

  function syncParameters() {
    const drawing = currentDrawing();
    drawing.captureParameters(parameters);
    // 总长或最大料长变化后，在下一次重建或编辑前同步分段方式。
    const { purlinCutMode = 'auto', purlinCutLengths = [] } = drawing.active;
    parameters.maxPurlin = drawing.sharedParameters.maxPurlin;
    parameters.purlinCutMode = purlinCutMode;
    parameters.purlinCutLengths = [...purlinCutLengths];
  }

  function loadActiveLayout() {
    const drawing = currentDrawing();
    Object.assign(parameters, drawing.getModelParameters());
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
    if (productType !== undefined) Object.assign(changes, defaultTieTypes(productType));
    const active = currentDrawing();
    const { maxPurlin, postTieEnabled, beamTieEnabled } = parameters;
    for (const drawing of Object.values(drawings)) {
      drawing.captureParameters(drawing === active ? { ...parameters, ...changes } : changes, tradeTerm);
    }
    Object.assign(parameters, active.getModelParameters());
    if (parameters.maxPurlin !== maxPurlin || parameters.postTieEnabled !== postTieEnabled || parameters.beamTieEnabled !== beamTieEnabled) rebuild();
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
