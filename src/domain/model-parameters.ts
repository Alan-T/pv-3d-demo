import { getMaxPurlinLength } from './purlin-cut.ts';
import type {
  AccessoryKey, DrawingPreset, LayoutMember, LayoutSettings, MaterialKey, ModelParameters, ProjectInfo, PurlinAccessory, TieTypeKey,
} from './design-types.ts';

// 旧图纸可能把小件放在 members 中，或使用独立的规格、材质表及顶层的檩条附件规格。
type OptionalLayoutKeys = 'beamTies' | 'beamTieSpans';
type StoredLayoutSettings = Omit<LayoutSettings, OptionalLayoutKeys> & Partial<Pick<LayoutSettings, OptionalLayoutKeys>>;
export type StoredLayout = StoredLayoutSettings & Partial<Record<PurlinAccessory, string>> & {
  quantity: number;
  members?: Partial<Record<MaterialKey, Partial<LayoutMember>>>;
  accessories?: Partial<Record<AccessoryKey, Partial<LayoutMember>>>;
  sections?: Partial<Record<MaterialKey | 'braceConnectorF' | 'braceConnectorR', string>>;
  materials?: Partial<Record<MaterialKey | 'braceConnectorF' | 'braceConnectorR', string>>;
  outer?: ModelParameters['outer'];
};
type OptionalDrawingKeys = 'pilePostSegmented' | TieTypeKey;
export type StoredDrawingPreset<T extends StoredLayout = StoredLayout> =
  Omit<DrawingPreset, 'layouts' | OptionalDrawingKeys> & Partial<Pick<DrawingPreset, OptionalDrawingKeys>> & { layouts: T[] };

// 早期模板省略产品类型，沿用原有双立柱的拉杆布置。
export function defaultTieTypes(productType: ProjectInfo['productType'] = 112) {
  return { postTieEnabled: productType === 112, beamTieEnabled: productType === 113 };
}

// 项目信息表单和三维模型分别读取当前图纸的默认值。
export function splitDrawingPreset<T extends StoredLayout>(preset: StoredDrawingPreset<T>) {
  const ties = defaultTieTypes(preset.productType);
  const {
    number, version, name, customer, productType, tradeTerm, country, longitude, latitude,
    designStandard, designMethod, terrainCategory, buildingCategory, windSpeed, snowPressure,
    elevation, airDensity, designLife, corrosivityCategory, layouts, pilePostSegmented = false,
    braceTieEnabled = false, postTieEnabled = ties.postTieEnabled, beamTieEnabled = ties.beamTieEnabled, ...sharedParameters
  } = preset;
  const projectInfo: ProjectInfo = {
    number, version, name, customer, productType, tradeTerm, country, longitude, latitude,
    designStandard, designMethod, terrainCategory, buildingCategory, windSpeed, snowPressure,
    elevation, airDensity, designLife, corrosivityCategory,
  };
  return {
    projectInfo,
    sharedParameters: {
      ...sharedParameters, pilePostSegmented, braceTieEnabled, postTieEnabled, beamTieEnabled,
      maxPurlin: getMaxPurlinLength(tradeTerm, sharedParameters.otherFinish),
    },
    layouts,
  };
}

export function withLayoutDefaults<T extends StoredLayoutSettings>(settings: T) {
  return { ...settings, beamTies: settings.beamTies ?? 'ends', beamTieSpans: settings.beamTieSpans ?? [] };
}

export function getLayoutParameters(layout: StoredLayout & { id?: string; label?: string }) {
  const { id, label, quantity, members, accessories, sections, materials, ...parameters } = layout;
  const accessorySection = (key: PurlinAccessory) =>
    accessories?.[key]?.section ?? members?.[key]?.section ?? sections?.[key] ?? parameters[key] ?? '';
  return {
    ...withLayoutDefaults(parameters),
    purlinClip: accessorySection('purlinClip'),
    purlinConnector: accessorySection('purlinConnector'),
  };
}

// 三维模型使用图纸共用参数和当前排布参数的独立副本。
export function getPresetParameters(preset: StoredDrawingPreset, layout = preset.layouts[0]): ModelParameters {
  const { sharedParameters } = splitDrawingPreset(preset);
  return structuredClone({ ...sharedParameters, ...getLayoutParameters(layout) });
}
