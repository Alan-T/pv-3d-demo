import { MODULE_MOUNTING } from '../config/engineering-rules.ts';
import type { LayoutPreset, MemberSections, ModelParameters, NumericParameterKey, SharedParameters } from './design-types.ts';
import { MODULE_THICKNESSES } from './specs/clamp-spec.ts';
import { getSectionSpec } from './specs/section-spec.ts';
import { getBraceConnectorPlate, needsSplitBraceConnector } from './specs/brace-connector-spec.ts';
import { hasSegmentedPiles } from './pile-post-splice.ts';
import { getLayoutParameters } from './model-parameters.ts';
import { limits } from './parameter-fields.ts';
import { layoutEW, solveBraceMount } from './solve.ts';
import type { calculatePostTies } from './post-tie-layout.ts';
import type { calculatePurlinTies } from './purlin-tie-layout.ts';

// 面板和画布标注共用同一套取整、上下限与组件安装孔距联动规则。
export function updateNumericParameter(parameters: ModelParameters, key: NumericParameterKey, value: number) {
  if (key === 'maxPurlin' || key === 'roofType' || parameters[key] === undefined) return false;
  if (key === 'embed' && parameters.pileFoundationType === 'c') return false;
  if (key === 'pedestalHeight' && (parameters.pileFoundationType !== 'c' || value < 1 || !Number.isSafeInteger(Math.round(value)))) return false;
  if (key === 'innerPostSpacing' && (parameters.roofType !== 1 || !Number.isSafeInteger(Math.round(value)) || value < 1)) return false;
  if (key === 'modT' && !MODULE_THICKNESSES.includes(value)) return false;
  const [min, max, step] = limits(key, parameters);
  const clamped = Math.min(max, Math.max(min, Math.round(value / step) * step));
  const precision = key === 'slopeEW' || key === 'slopeNS' ? 100 : 10;
  const next = Math.round(clamped * precision) / precision;
  if (parameters[key] === next) return false;
  parameters[key] = next;
  if (key === 'modL') parameters.hole = Math.min(parameters.hole, next - MODULE_MOUNTING.holeLengthAllowance);
  return true;
}

function splitConnectorForLayout(parameters: ModelParameters, members: LayoutPreset['members']) {
  if (!parameters.singlePost && !parameters.outer) return false;
  function channel(key: 'postF' | 'postR' | 'pileF' | 'pileR' | 'purlin' | 'beam') {
    const section = getSectionSpec(members[key]?.section ?? '', key);
    return section?.type === 'L' ? null : section;
  }
  const postF = channel('postF'), postR = parameters.singlePost ? postF : channel('postR');
  if (hasSegmentedPiles(parameters) && postF && postR) {
    const pileF = channel('pileF'), pileR = parameters.singlePost ? pileF : channel('pileR'), beam = channel('beam'), purlin = channel('purlin');
    if (pileF && pileR && beam && purlin) {
      return solveBraceMount(parameters, { postF, postR, pileF, pileR, beam, purlin }).split;
    }
  }
  return needsSplitBraceConnector(parameters.singlePost || !!parameters.outer, postF?.d ?? 0, postR?.d ?? 0);
}

export function updateBraceConnector(layout: LayoutPreset, sharedParameters: SharedParameters) {
  const parameters = { ...sharedParameters, ...getLayoutParameters(layout) };
  const split = splitConnectorForLayout(parameters, layout.members);
  layout.accessories.braceConnector.section = getBraceConnectorPlate(parameters.singlePost || !!parameters.outer, split).name;
}

export function reconcileLayout(layout: LayoutPreset, sharedParameters: SharedParameters, purlinLengthChanged: boolean) {
  updateBraceConnector(layout, sharedParameters);
  if (purlinLengthChanged) {
    layout.purlinCutMode = 'auto';
    layout.purlinCutLengths = [];
  }
}

export function automaticPurlinCutLengths(parameters: ModelParameters, sections: MemberSections) {
  const { cuts } = layoutEW({ ...parameters, purlinCutMode: 'auto' }, sections);
  return cuts.valid ? cuts.segments.map(segment => segment.length) : null;
}

type TieLayout = {
  bays: readonly number[];
  braceTies: { directions: readonly number[] }[];
  beamTies: { enabled: readonly boolean[] };
  postTies: ReturnType<typeof calculatePostTies>;
  purlinTies: ReturnType<typeof calculatePurlinTies>;
};

/** 切换到自定义时，沿用当前已安装的拉杆跨或按自动规则得到的分段。 */
export function initializeCustomLayout(parameters: ModelParameters, key: keyof ModelParameters, layout: TieLayout, sections: MemberSections) {
  if (key === 'purlinCutMode' && !parameters.purlinCutLengths?.length) {
    parameters.purlinCutLengths = automaticPurlinCutLengths(parameters, sections) ?? [];
  } else if (key === 'braceTies') {
    parameters.braceTieSpans = [...(layout.braceTies[0]?.directions ?? [])];
  } else if (key === 'beamTies') {
    parameters.beamTieSpans = layout.beamTies.enabled.map(Number);
  } else if (key === 'purlinTies') {
    const installed = new Set(layout.purlinTies.rods.map(rod => rod.bay));
    parameters.purlinTieSpans = layout.bays.map((_, index) => Number(installed.has(index)));
  } else if (key === 'postTieF' || key === 'postTieR') {
    const front = key === 'postTieF';
    parameters[front ? 'postTieSpansF' : 'postTieSpansR'] = layout.postTies[front ? 0 : 1].enabled.map(Number);
  }
}
