import { getMaxPurlinLength } from './purlin-cut.ts';
import type { DrawingPreset, LayoutMember, LayoutSettings, MaterialKey, ModelParameters, ProjectInfo, PurlinAccessory } from './design-types.ts';

// 加载旧图纸时，同时接受独立的规格、材质表及顶层的檩条附件规格。
export type StoredLayout = LayoutSettings & Partial<Record<PurlinAccessory, string>> & {
  quantity: number;
  members?: Partial<Record<MaterialKey, Partial<LayoutMember>>>;
  sections?: Partial<Record<MaterialKey | 'braceConnectorF' | 'braceConnectorR', string>>;
  materials?: Partial<Record<MaterialKey | 'braceConnectorF' | 'braceConnectorR', string>>;
  outer?: ModelParameters['outer'];
};
export type StoredDrawingPreset<T extends StoredLayout = StoredLayout> = Omit<DrawingPreset, 'layouts' | 'pilePostSegmented'> & {
  layouts: T[];
  pilePostSegmented?: DrawingPreset['pilePostSegmented'];
};

// 项目信息表单和三维模型分别读取当前图纸的默认值。
export function splitDrawingPreset<T extends StoredLayout>(preset: StoredDrawingPreset<T>) {
  const {
    number, version, name, customer, productType, tradeTerm, country, longitude, latitude,
    designStandard, designMethod, terrainCategory, buildingCategory, windSpeed, snowPressure,
    elevation, airDensity, designLife, corrosivityCategory, layouts, pilePostSegmented = false, ...sharedParameters
  } = preset;
  const projectInfo: ProjectInfo = {
    number, version, name, customer, productType, tradeTerm, country, longitude, latitude,
    designStandard, designMethod, terrainCategory, buildingCategory, windSpeed, snowPressure,
    elevation, airDensity, designLife, corrosivityCategory,
  };
  return {
    projectInfo,
    sharedParameters: { ...sharedParameters, pilePostSegmented, maxPurlin: getMaxPurlinLength(tradeTerm, sharedParameters.otherFinish) },
    layouts,
  };
}

export function getLayoutParameters({ id, label, quantity, members, sections, materials, ...parameters }:
  StoredLayout & { id?: string; label?: string }) {
  return {
    ...parameters,
    purlinClip: members?.purlinClip?.section ?? sections?.purlinClip ?? parameters.purlinClip ?? '',
    purlinConnector: members?.purlinConnector?.section ?? sections?.purlinConnector ?? parameters.purlinConnector ?? '',
  };
}

// 三维模型使用图纸共用参数和当前排布参数的独立副本。
export function getPresetParameters(preset: StoredDrawingPreset, layout = preset.layouts[0]): ModelParameters {
  const { sharedParameters } = splitDrawingPreset(preset);
  return structuredClone({ ...sharedParameters, ...getLayoutParameters(layout) });
}
