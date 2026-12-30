import { getMaxPurlinLength } from './purlin-cut.ts';
import { SCREW_PILE_DEFAULTS } from '../config/engineering-rules.ts';
import { getPedestalSpec, initializePedestal } from './concrete-pedestal.ts';
import { roofSpacing } from './roof-layout.ts';
import { getSectionSpec } from './specs/section-spec.ts';
import type {
  AccessoryKey, DrawingPreset, LayoutMember, LayoutSettings, MaterialKey, ModelParameters, ProjectInfo, SelectableAccessory, SharedParameters, TieTypeKey,
} from './design-types.ts';

// 旧图纸可能把小件放在 members 中，或使用独立的规格、材质表及顶层的檩条附件规格。
type OptionalLayoutKeys = 'beamTies' | 'beamTieSpans' | 'braceTies' | 'braceTieSpans';
type StoredLayoutSettings = Omit<LayoutSettings, OptionalLayoutKeys> & Partial<Pick<LayoutSettings, OptionalLayoutKeys>>;
export type StoredLayout = StoredLayoutSettings & Partial<Record<SelectableAccessory, string>> & {
  quantity: number;
  members?: Partial<Record<MaterialKey, Partial<LayoutMember>>>;
  accessories?: Partial<Record<AccessoryKey, Partial<LayoutMember>>>;
  sections?: Partial<Record<MaterialKey | 'braceConnectorF' | 'braceConnectorR', string>>;
  materials?: Partial<Record<MaterialKey | 'braceConnectorF' | 'braceConnectorR', string>>;
  outer?: ModelParameters['outer'];
  braceOutF?: number;
  braceOutR?: number;
};
type OptionalDrawingKeys = 'pilePostSegmented' | 'pedestalHeight' | 'roofType' | 'innerPostSpacing' | TieTypeKey;
export type StoredDrawingPreset<T extends StoredLayout = StoredLayout> =
  Omit<DrawingPreset, 'layouts' | OptionalDrawingKeys> & Partial<Pick<DrawingPreset, OptionalDrawingKeys>> & { layouts: T[] };

// 早期模板省略产品类型，沿用原有双立柱的拉杆布置。
export function defaultTieTypes(productType: ProjectInfo['productType'] = 112) {
  return { braceTieEnabled: productType === 111, postTieEnabled: productType === 112, beamTieEnabled: productType === 113 };
}

export function clearOuterBraceParameters(parameters: Partial<ModelParameters>) {
  delete parameters.outer;
  delete parameters.braceOutF;
  delete parameters.braceOutR;
}

// 各排布只需读取梁、檩条截面，即可按同一内柱距校核各自的屋脊间隙。
export function getLayoutRoofSpacing(parameters: SharedParameters, { members, sections }: StoredLayout) {
  const beam = getSectionSpec(members?.beam?.section ?? sections?.beam ?? '', 'beam');
  const purlin = getSectionSpec(members?.purlin?.section ?? sections?.purlin ?? '', 'purlin');
  if (beam?.type !== 'C' || purlin?.type !== 'C') throw new Error('人字顶需要有效的斜梁和檩条截面');
  return roofSpacing(parameters, { beam, purlin });
}

export function initializeRoofSpacing(parameters: SharedParameters, layouts: StoredLayout[]) {
  if (parameters.roofType !== 1 || parameters.innerPostSpacing > 0 || !layouts.length) return;
  parameters.innerPostSpacing = Math.max(...layouts.map(layout => getLayoutRoofSpacing(parameters, layout).suggestedSpacing));
}

// 项目信息表单和三维模型分别读取当前图纸的默认值。
export function splitDrawingPreset<T extends StoredLayout>(preset: StoredDrawingPreset<T>) {
  const ties = defaultTieTypes(preset.productType);
  const {
    number, version, name, customer, productType, tradeTerm, country, longitude, latitude,
    designStandard, designMethod, terrainCategory, buildingCategory, windSpeed, snowPressure,
    elevation, airDensity, designLife, corrosivityCategory, layouts, pilePostSegmented = false, pedestalHeight = 0, roofType = 0, innerPostSpacing = 0,
    braceTieEnabled = ties.braceTieEnabled, postTieEnabled = ties.postTieEnabled, beamTieEnabled = ties.beamTieEnabled, ...sharedParameters
  } = preset;
  if (productType === 111) clearOuterBraceParameters(sharedParameters);
  const projectInfo: ProjectInfo = {
    number, version, name, customer, productType, tradeTerm, country, longitude, latitude,
    designStandard, designMethod, terrainCategory, buildingCategory, windSpeed, snowPressure,
    elevation, airDensity, designLife, corrosivityCategory,
  };
  const parameters: SharedParameters = {
    ...SCREW_PILE_DEFAULTS, ...sharedParameters, singlePost: productType === 111, pilePostSegmented, pedestalHeight, roofType, innerPostSpacing,
    braceTieEnabled, postTieEnabled, beamTieEnabled,
    maxPurlin: getMaxPurlinLength(tradeTerm, sharedParameters.otherFinish),
  };
  initializePedestal(parameters);
  initializeRoofSpacing(parameters, layouts);
  return { projectInfo, sharedParameters: parameters, layouts };
}

export function withLayoutDefaults<T extends StoredLayoutSettings>(settings: T) {
  return { ...settings, beamTies: settings.beamTies ?? 'ends', beamTieSpans: settings.beamTieSpans ?? [],
    braceTies: settings.braceTies ?? 'ends', braceTieSpans: settings.braceTieSpans ?? [] };
}

export function getLayoutParameters(layout: StoredLayout & { id?: string; label?: string }, singlePost = false) {
  // 外斜撑由双柱图纸统一配置，旧排布中的同名字段不能覆盖图纸或带进单柱。
  const { id, label, quantity, members, accessories, sections, materials, outer, braceOutF, braceOutR, ...parameters } = layout;
  const accessorySection = (key: SelectableAccessory) =>
    accessories?.[key]?.section ?? members?.[key]?.section ?? sections?.[key] ?? parameters[key] ?? '';
  return {
    ...withLayoutDefaults(parameters),
    purlinClip: accessorySection('purlinClip'),
    purlinConnector: accessorySection('purlinConnector'),
    pedestalPlate: getPedestalSpec(singlePost, accessorySection('pedestalPlate')).plateSpec,
  };
}

// 三维模型使用图纸共用参数和当前排布参数的独立副本。
export function getPresetParameters(preset: StoredDrawingPreset, layout = preset.layouts[0]): ModelParameters {
  const { sharedParameters } = splitDrawingPreset(preset);
  return structuredClone({ ...sharedParameters, ...getLayoutParameters(layout, sharedParameters.singlePost) });
}
