import type { DESIGN_METHODS, DESIGN_STANDARDS, PILE_FOUNDATION_TYPES, PRODUCT_TYPES, ROOF_TYPES, TRADE_TERMS } from '../config/catalogs.ts';

export type PresetId = 'A' | 'B' | 'C' | 'D' | 'E';
export type ToggleValue = boolean | 0 | 1;
export type TieTypeKey = 'braceTieEnabled' | 'postTieEnabled' | 'beamTieEnabled';
type ProfileTieKey = 'postTie' | 'purlinTie';
export type MemberKey = 'postF' | 'postR' | 'pileF' | 'pileR' | 'beam' | 'purlin' | 'braceF' | 'braceR'
  | 'braceOF' | 'braceOR' | ProfileTieKey | 'beamTie' | 'braceTie';
export type PurlinAccessory = 'purlinClip' | 'purlinConnector';
export type SelectableAccessory = PurlinAccessory | 'pedestalPlate';
export const SCREW_ACCESSORY_KEYS = [
  'hoopA', 'hoopB', 'hingeConnector', 'postTieConnector', 'pileSeal', 'pileBlade', 'pilePad',
] as const;
export const POST_CONNECTOR_KEYS = ['braceConnector', ...SCREW_ACCESSORY_KEYS] as const;
type PostConnectorKey = typeof POST_CONNECTOR_KEYS[number];
export type AccessoryKey = SelectableAccessory | 'pedestalWing' | PostConnectorKey;
type ClampSpecsByLength = Readonly<Record<number, `${number}-L${number}*Φ${number}`>>;
export interface ClampCatalog {
  mid: ClampSpecsByLength;
  byThickness: Readonly<Record<number, { edge: ClampSpecsByLength; bolt: `M8*${number}` }>>;
}
export type MaterialKey = MemberKey | AccessoryKey;
export type ChannelSection = { type: 'C'; d: number; f: number; l: number; t: number };
export type AngleSection = { type: 'L'; d: number; f: number; t: number; l?: never };
export type Section = ChannelSection | AngleSection;
export type MemberFace = 'web' | 'flangeTop' | 'flangeBottom' | 'legX' | 'legY';

/** 单位 mm。along 从杆件起点量取，offset 从完整截面对应面的中线量取。 */
export interface MemberHole {
  face: MemberFace;
  along: number;
  offset?: number;
  radius: number;
  /** 长圆孔含两端半圆的总长。省略时开圆孔。 */
  slotLength?: number;
  slotAxis?: 'along' | 'across';
}
export type NamedSection = Section & { name: string };
export type RoundBarSection = { type: 'roundBar'; d: number; name: string };
/** 圆管的两个方向均取外径，壁厚为 t，无卷边。 */
export type TubeSection = { type: 'tube'; d: number; f: number; l: 0; t: number; name: string };
type PostOrPileKey = 'postF' | 'postR' | 'pileF' | 'pileR';
type NamedChannel = ChannelSection & { name: string };
type OuterBraceKey = 'braceOF' | 'braceOR';
export const DUAL_POST_MEMBER_KEYS = ['postR', 'pileR', 'braceOF', 'braceOR'] as const;
type DualPostMemberKey = typeof DUAL_POST_MEMBER_KEYS[number];
export type MemberSections = Record<Exclude<MemberKey, PostOrPileKey | ProfileTieKey | 'beamTie' | OuterBraceKey>, NamedChannel>
  & Partial<Record<OuterBraceKey, NamedChannel>>
  & Record<PostOrPileKey, NamedChannel | TubeSection>
  & { postTie: NamedSection | RoundBarSection; purlinTie: NamedSection; beamTie: RoundBarSection };

export type CorrosivityCategory = 'C1' | 'C2' | 'C3' | 'C4' | 'C5';

export interface ProjectInfo {
  number: string; version: string; name: string; customer: string;
  productType: (typeof PRODUCT_TYPES)[number]['value'];
  tradeTerm: (typeof TRADE_TERMS)[number]['value']; country: string; longitude: number; latitude: number;
  designStandard: (typeof DESIGN_STANDARDS)[number]['value'];
  designMethod: (typeof DESIGN_METHODS)[number]['value']; terrainCategory: string; buildingCategory: 1 | 2 | 3 | 4;
  windSpeed: number; snowPressure: number; elevation: number; airDensity: number; designLife: number;
  corrosivityCategory: CorrosivityCategory;
}

const surfaceFinishKeys = [
  'moduleFastenerFinish', 'otherFastenerFinish', 'postFinish', 'otherFinish',
  'zamSmallPartFinish', 'smallPartFinish', 'pileFinish', 'roundRodFinish',
] as const;
export type SurfaceFinishKey = typeof surfaceFinishKeys[number];

export function isSurfaceFinishKey(key: string): key is SurfaceFinishKey {
  return surfaceFinishKeys.some(finishKey => finishKey === key);
}

interface ScrewDimensions {
  screwLengthF: number; screwLengthR: number;
  screwInsertF: number; screwInsertR: number;
}

export interface SharedParameters extends Record<SurfaceFinishKey, string>, Record<TieTypeKey, ToggleValue>, ScrewDimensions {
  singlePost: boolean; // 由产品类型 111 派生，不重复保存
  modL: number; modW: number; modT: number; modPower: number; modWeight: number;
  hole: number; rows: number; fix: 'bolt' | 'clamp'; serratedWasher: ToggleValue; clampL: number;
  pileFoundationType: (typeof PILE_FOUNDATION_TYPES)[number]['value'];
  pilePostSegmented: ToggleValue;
  pedestalHeight: number;
  roofType: (typeof ROOF_TYPES)[number]['value'];
  innerPostSpacing: number;
  tilt: number; h0: number; span: number; embed: number; slopeNS: number; slopeEW: number;
  alongSlope: ToggleValue;
  maxPurlin: number;
  braceHF: number; braceHR: number; braceTopF: number; braceTopR: number;
  // 仅双立柱有外斜撑。
  outer?: ToggleValue; braceOutF?: number; braceOutR?: number;
}

export interface LayoutSettings {
  cols: number; pitchEnd: number; pitch: number;
  purlinCutMode: 'auto' | 'custom'; purlinCutLengths: number[];
  postTieF: string; postTieR: string; postTieSpansF: number[]; postTieSpansR: number[];
  beamTies: string; beamTieSpans: number[];
  braceTies: string; braceTieSpans: number[];
  purlinTies: string; purlinTieSpans: number[];
}
export interface LayoutMember {
  section: string;
  material: string;
}
export interface LayoutPreset extends LayoutSettings {
  quantity: number;
  /** 大件，按排布计算下料长度。 */
  members: Record<Exclude<MemberKey, DualPostMemberKey>, LayoutMember> & Partial<Record<DualPostMemberKey, LayoutMember>>;
  /** 小件，按固定规格计件。 */
  accessories: Record<Exclude<AccessoryKey, PostConnectorKey>, LayoutMember> & Partial<Record<PostConnectorKey, LayoutMember>>;
}
export interface DrawingPreset extends ProjectInfo, Omit<SharedParameters, 'maxPurlin' | 'singlePost' | keyof ScrewDimensions>, Partial<ScrewDimensions> {
  layouts: LayoutPreset[];
}
export type ModelParameters = SharedParameters & LayoutSettings & Record<SelectableAccessory, string>;
export type ParameterKey = keyof ModelParameters;
export type NumericParameterKey = { [K in ParameterKey]-?: NonNullable<ModelParameters[K]> extends number ? K : never }[ParameterKey];
interface FieldBase {
  label: string; hint?: string; unit?: string; min?: number; max?: number; step?: number;
}
type ParameterField<Options, NumericOptions> = FieldBase & (
  | { type: 'size'; keys: ['modL', 'modW', 'modT']; key?: never }
  | { type: 'select'; key: ParameterKey; options: Options; keys?: never }
  | { type: 'select'; key: NumericParameterKey; numericOptions: NumericOptions; keys?: never }
  | { type: 'bool'; key: 'serratedWasher' | 'outer' | 'alongSlope' | 'pilePostSegmented' | TieTypeKey; keys?: never }
  | { type?: 'number'; key: NumericParameterKey; keys?: never }
);
type SelectOptionConfig = string | [string, string] | { label: string; value: string | number };
export type ParameterFieldConfig = ParameterField<readonly SelectOptionConfig[], 'clampLengths' | readonly number[]> & {
  showWhen?: { key: 'fix'; values: readonly ModelParameters['fix'][] }
    | { key: 'roofType'; values: readonly ModelParameters['roofType'][] }
    | { key: 'pileFoundationType'; values: readonly ModelParameters['pileFoundationType'][]; dualPostOnly?: boolean };
};
export type ParameterDefinition = ParameterField<[string | number, string][], readonly number[]> & {
  when?: (parameters: ModelParameters) => boolean;
};
