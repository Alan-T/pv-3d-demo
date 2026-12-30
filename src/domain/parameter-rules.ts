import { FOUNDATION_MEMBER_DEFAULTS, SCREW_ACCESSORY_MATERIALS } from '../config/catalogs.ts';
import { MODULE_MOUNTING } from '../config/engineering-rules.ts';
import { SCREW_ACCESSORY_KEYS } from './design-types.ts';
import type { LayoutPreset, MemberSections, ModelParameters, NumericParameterKey, SharedParameters } from './design-types.ts';
import { MODULE_THICKNESSES } from './specs/clamp-spec.ts';
import { getSectionSpec } from './specs/section-spec.ts';
import { screwPostKit } from './specs/tube-hoop-spec.ts';
import { screwBaseKit, screwBaseParts } from './specs/screw-base-spec.ts';
import { getBraceConnectorPlate, needsSplitBraceConnector } from './specs/brace-connector-spec.ts';
import { hasSegmentedPiles } from './pile-post-splice.ts';
import { getLayoutParameters } from './model-parameters.ts';
import { findParameterField, limits } from './parameter-fields.ts';
import { layoutEW, solveBraceMount } from './solve.ts';
import type { calculatePostTies } from './post-tie-layout.ts';
import type { calculatePurlinTies } from './purlin-tie-layout.ts';

// 面板和画布标注共用同一套取整、上下限与组件安装孔距联动规则。
export function updateNumericParameter(parameters: ModelParameters, key: NumericParameterKey, value: number) {
  if (key === 'maxPurlin' || key === 'roofType' || parameters[key] === undefined) return false;
  if (key === 'embed' && parameters.pileFoundationType === 'c') return false;
  if (key.startsWith('screw')) {
    if (!findParameterField(key)?.when?.(parameters) || value < 1 || !Number.isSafeInteger(Math.round(value))) return false;
    const side = key.endsWith('F') ? 'F' : 'R';
    if (key === `screwLength${side}` ? Math.round(value) < parameters[`screwInsert${side}`]
      : Math.round(value) > parameters[`screwLength${side}`]) return false;
  }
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
    return section?.type === 'C' ? section : null;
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

/** 同规格的前后立柱共用一行，单柱只显示一套规格。 */
export function getBraceHoops({ postF, postR }: LayoutPreset['members']) {
  const front = getSectionSpec(postF.section, 'postF', true);
  const rear = postR && getSectionSpec(postR.section, 'postR', true);
  if (!front) return [];
  function row(label: string, d: number) {
    const { hoop, hinge } = screwPostKit(d);
    return { label, ...hoop, hinge };
  }
  if (rear && rear.d !== front.d) return [row('前立柱', front.d), row('后立柱', rear.d)];
  return [row(rear ? '前后共用' : '立柱', front.d)];
}

/** 同一桩径可以配不同柱径，前后两侧按实际桩柱组合选垫圈。 */
export function getScrewBaseKits(members: LayoutPreset['members']) {
  function select(side: 'F' | 'R') {
    const postKey = `post${side}` as const, pileKey = `pile${side}` as const;
    const post = getSectionSpec(members[postKey]?.section ?? '', postKey, true);
    const pile = getSectionSpec(members[pileKey]?.section ?? '', pileKey, true);
    if (!post || !pile) return;
    return screwBaseKit(post.d, pile.d).seal?.spec ?? '';
  }
  const front = select('F'), rear = select('R');
  if (front === undefined) return [];
  if (rear !== undefined && rear !== front) return [{ label: '前桩', spec: front }, { label: '后桩', spec: rear }];
  return [{ label: rear === undefined ? '螺旋桩' : '前后共用', spec: front }];
}

export function updatePostConnectors(layout: LayoutPreset, sharedParameters: SharedParameters) {
  const { accessories } = layout;
  if (sharedParameters.pileFoundationType === 'd') {
    const hoops = getBraceHoops(layout.members);
    const seals = getScrewBaseKits(layout.members);
    const sections: Record<typeof SCREW_ACCESSORY_KEYS[number], string> = {
      hoopA: hoops.map(hoop => hoop.halves.A).join(' / '),
      hoopB: hoops.map(hoop => hoop.halves.B).join(' / '),
      hingeConnector: hoops.map(hoop => hoop.hinge.spec).join(' / '),
      postTieConnector: hoops.map(hoop => hoop.tieConnector).join(' / '),
      pileSeal: seals.map(seal => seal.spec).filter(Boolean).join(' / '),
      pileBlade: screwBaseParts.blade.spec,
      pilePad: screwBaseParts.pad.spec,
    };
    for (const key of SCREW_ACCESSORY_KEYS) {
      const part = accessories[key] ??= { section: '', material: SCREW_ACCESSORY_MATERIALS[key] };
      part.section = sections[key];
      if (key === 'pileSeal') part.material = SCREW_ACCESSORY_MATERIALS.pileSeal;
    }
    return;
  }
  const parameters = { ...sharedParameters, ...getLayoutParameters(layout) };
  const split = splitConnectorForLayout(parameters, layout.members);
  const plate = accessories.braceConnector ??= { section: '', material: FOUNDATION_MEMBER_DEFAULTS.standard.braceConnectorMaterial };
  plate.section = getBraceConnectorPlate(parameters.singlePost || !!parameters.outer, split).name;
}

export function reconcileLayout(layout: LayoutPreset, sharedParameters: SharedParameters, purlinLengthChanged: boolean) {
  updatePostConnectors(layout, sharedParameters);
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
