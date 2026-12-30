import type { ClampCatalog, CorrosivityCategory, MemberKey, PurlinAccessory, SurfaceFinishKey } from '../domain/design-types.ts';

// 压块规格（mm）：中压块槽外宽或边压块总高 - L长度 * Φ孔径。
export const CLAMP_SPECS: ClampCatalog = {
  mid: { 40: '20-L40*Φ9', 50: '20-L50*Φ9', 60: '20-L60*Φ9', 80: '20-L80*Φ9' },
  // 按组件厚度确定螺栓，在该组内按压块长度选边压块。
  byThickness: {
    30: {
      edge: { 40: '35-L40*Φ9', 50: '35-L50*Φ9', 60: '35-L60*Φ9', 80: '35-L80*Φ9' },
      bolt: 'M8*30',
    },
    33: {
      edge: { 40: '38-L40*Φ9', 50: '38-L50*Φ9', 60: '38-L60*Φ9', 80: '38-L80*Φ9' },
      bolt: 'M8*35',
    },
    35: {
      edge: { 40: '40-L40*Φ9', 50: '40-L50*Φ9', 60: '40-L60*Φ9', 80: '40-L80*Φ9' },
      bolt: 'M8*35',
    },
  },
};
// 常规 C 型构件规格（C d*f*l*t：截面高 × 翼缘宽 × 卷边 × 板厚，mm），由 section-spec.ts 解析尺寸。
export const SECTION_LIB: string[] = [
  'C50*30*10*1.6', 'C50*30*10*1.8', 'C50*30*10*2.0',
  'C59*39*8*1.6', 'C59*39*8*1.8',
  'C60*40*10*1.6', 'C60*40*10*1.8', 'C60*40*10*2.0',
  'C70*40*10*1.8', 'C70*40*10*2.0', 'C75*40*10*1.85',
  'C79*39*8*1.8', 'C79*39*8*2.0',
  'C80*40*10*1.8', 'C80*40*10*2.0', 'C80*40*15*1.8', 'C80*40*15*2.0', 'C80*40*15*2.3', 'C80*40*15*3.0',
  'C80*45*15*1.8', 'C80*45*15*2.0', 'C80*45*15*3.0',
  'C80*50*10*2.0', 'C80*50*15*1.8', 'C80*50*15*2.0', 'C80*50*15*3.0', 'C80*50*20*2.0',
  'C80*55*15*1.8', 'C80*55*15*3.0', 'C80*55*20*1.8', 'C80*55*20*2.0',
  'C80*60*15*1.8', 'C80*60*15*2.0', 'C80*60*15*3.0', 'C80*60*20*1.8', 'C80*60*20*2.0',
  'C90*40*10*1.8', 'C90*40*10*2.0', 'C90*40*15*1.8', 'C90*40*15*2.0', 'C90*40*15*3.0',
  'C90*45*15*1.8', 'C90*45*15*2.0', 'C90*45*15*3.0',
  'C90*50*10*2.0', 'C90*50*15*1.8', 'C90*50*15*2.0', 'C90*50*15*3.0', 'C90*50*20*1.8', 'C90*50*20*2.0',
  'C90*55*15*1.8', 'C90*55*15*3.0', 'C90*55*20*1.8', 'C90*55*20*2.0', 'C90*55*20*3.0',
  'C90*60*15*1.8', 'C90*60*15*2.0', 'C90*60*15*3.0', 'C90*60*20*1.8', 'C90*60*20*2.0', 'C90*60*20*3.0',
  'C99*39*8*1.8', 'C99*39*8*2.0', 'C99*39*8*2.3', 'C99*49*8*1.8', 'C99*49*8*2.0', 'C99*49*8*2.3',
  'C100*40*10*1.8', 'C100*40*10*2.0', 'C100*40*10*2.3', 'C100*40*15*1.8', 'C100*40*15*2.0', 'C100*40*15*2.3', 'C100*40*15*3.0',
  'C100*45*10*1.8', 'C100*45*15*1.8',
  'C100*50*10*1.8', 'C100*50*10*2.0', 'C100*50*10*2.3', 'C100*50*15*1.6', 'C100*50*15*1.8', 'C100*50*15*2.0', 'C100*50*15*2.3', 'C100*50*15*3.0',
  'C100*50*20*1.8', 'C100*50*20*2.0', 'C100*50*20*2.3', 'C100*50*20*3.0',
  'C100*55*15*1.8', 'C100*55*15*2.0', 'C100*55*20*1.8', 'C100*55*20*2.0', 'C100*55*20*3.0',
  'C100*60*15*1.8', 'C100*60*15*2.0', 'C100*60*20*1.8', 'C100*60*20*2.0', 'C100*60*20*3.0',
  'C110*50*20*1.8', 'C110*50*20*2.0', 'C110*50*20*3.0', 'C110*55*20*1.8', 'C110*60*20*1.8', 'C110*60*20*2.3', 'C110*60*20*3.0',
  'C120*50*15*1.8', 'C120*50*20*1.8', 'C120*50*20*2.0', 'C120*50*20*2.3', 'C120*50*20*3.0',
  'C120*55*20*1.8', 'C120*60*20*1.8', 'C120*60*20*2.0', 'C120*60*20*2.3', 'C120*60*20*2.5', 'C120*60*20*3.0',
  'C130*60*20*3.0', 'C130*60*25*2.0', 'C140*60*20*3.0', 'C150*60*20*3.0',
  'C160*60*20*3.0', 'C160*70*20*3.0', 'C170*60*20*3.0', 'C170*70*20*3.0', 'C170*70*30*3.0',
  'C180*70*20*3.0', 'C180*70*30*3.0', 'C180*70*30*3.5', 'C180*80*25*3.5', 'C180*80*30*3.5',
  'C200*80*30*3.0', 'C200*80*30*3.5', 'C200*100*30*3.5', 'C200*100*30*4.0',
  'C220*100*30*3.5', 'C220*100*30*4.0', 'C230*100*30*3.5', 'C230*100*30*4.0',
  'C250*100*30*3.5', 'C250*100*30*4.0',
];
// 立柱拉杆和檩条拉杆共用截面规格名称，材质牌号按排布中的构件分别设置。
export const TIE_SECTION_LIB: string[] = [
  'L35*35*1.6',
  'C50*30*10*1.8',
  'C59*39*8*1.6',
  'C60*40*10*1.6',
];
// 斜梁拉杆与螺旋桩立柱拉杆共用实心圆钢规格，按螺纹公称直径命名。
const roundTie = { section: 'M10', material: 'Q235B' } as const;
export const BEAM_TIE_SECTION_LIB: string[] = [roundTie.section];
export const SECTOR_GASKET_SPEC = '50*20*3.0*25'; // 扇形垫片：宽*高*板厚*扇形半径（mm）
// 仅在排布未指定对应的拉杆字段时补齐。
export const TIE_MEMBER_DEFAULTS = {
  braceTie: { section: 'C50*30*10*1.6', material: 'S420GD' },
  beamTie: roundTie,
} as const;
// Deal 的两组圆管立柱、螺旋桩外径搭配，规格按外径 * 壁厚（mm）命名。
const tube60Pair = { post: 'φ60*2.0', pile: 'φ76*2.5' };
export const SCREW_TUBE_PAIRS = [
  tube60Pair,
  { post: 'φ76*2.5', pile: 'φ89*3.0' },
];
// 首次切换基础时使用。桩截面按立柱匹配，普通钢桩材质随柱。
export const FOUNDATION_MEMBER_DEFAULTS = {
  standard: {
    post: { section: 'C90*55*20*3.0', material: 'S420GD' },
    postTie: { section: 'C59*39*8*1.6', material: 'S420GD' },
    braceConnectorMaterial: 'Q235B',
  },
  screw: {
    post: { section: tube60Pair.post, material: 'S420GD' },
    postTie: roundTie,
    pileMaterial: 'S350GD',
  },
} as const;
// 螺旋桩套件首次生成时的材质。橡胶垫圈固定为 EPDM，其他小件可单独修改。
export const SCREW_ACCESSORY_MATERIALS = {
  hoopA: 'Q235B', hoopB: 'Q235B', hingeConnector: 'Q355B', postTieConnector: 'Q235B',
  pileSeal: 'EPDM', pileBlade: 'Q235B', pilePad: 'Q235B',
} as const;
// 桩口 EPDM 橡胶垫圈：柱外径*桩外径*壁厚*总高（mm）。
export const PILE_SEAL_SPECS = [
  'Φ60*Φ76*3.0*25',
  'Φ76*Φ89*3.0*25',
  'Φ60*Φ89*3.0*25',
] as const;
// 两种螺旋桩共用的叶片和对穿孔加强板规格（mm）。
export const SCREW_BASE_PARTS = {
  blade: { spec: 'Φ250*80*5.0' }, // 外径*螺距*厚度，片数按桩总长确定
  pad: { spec: '50*50*3.0' }, // 展开宽度*高度*厚度
} as const;
// 按圆管柱外径匹配套件。铰链连接器为长*高*外宽*板厚，抱箍为柱径*板厚*箍高*总长。
export const SCREW_POST_KITS = {
  60: {
    hinge: { spec: '100*86*68*3.0' },
    hoop: { spec: 'Φ60*3.0*40*185' },
    tie: { spec: 'L63*40*4*50' },
  },
  76: {
    hinge: { spec: '100*86*84*3.0' },
    hoop: { spec: 'Φ76*4.0*50*211' },
    tie: { spec: 'L75*50*5.0*50' },
  },
} as const;
// 檩托：立边高*底边宽*厚度*长度（mm）。
export const PURLIN_CLIP_SPECS = ['L100*63*6.0*50', 'L90*56*5.0*50', 'L75*50*5.0*50'];
// 斜撑连接板：单块板的宽*高*厚（mm）。分装时每侧用一块单面板。
export const BRACE_CONNECTOR_SPECS: readonly [single: string, double: string] = [
  '160*120*5.75', // 单面板
  '280*120*5.75', // 双面板
];
// 水泥台桩柱脚（mm）。两种底板均可选，柱型只决定默认值。加强筋为高*底宽*厚。
export const PEDESTAL_SPECS = {
  plate: { dual: '200*200*8.0', single: '300*200*12.0' },
  wing: '80*50*4.75',
  defaultMaterial: 'Q235B',
};
// 檩条连接件规格名称：高度*翼缘宽*板厚*长度（mm），按高度、宽度、板厚升序维护。
export const PURLIN_CONNECTOR_SPECS = [
  'U88*45*2.75*220',
  'U88*55*2.75*220',
  'U88*55*3.0*220',
  'U98*45*2.75*220',
  'U98*45*3.0*220',
  'U98*55*2.75*220',
  'U98*55*3.0*220',
  'U108*45*2.75*240',
  'U108*45*3.0*240',
  'U108*55*3.0*240',
  'U118*45*3.0*240',
  'U118*55*3.0*240',
  'U128*45*3.0*240',
  'U128*53*3.0*240',
];

export const SECTION_LABEL = {
  postF: '前立柱', postR: '后立柱', pileF: '前桩', pileR: '后桩', beam: '斜梁',
  braceF: '前斜撑', braceR: '后斜撑', braceOF: '前外斜撑', braceOR: '后外斜撑',
  purlin: '檩条', braceTie: '斜撑拉杆', postTie: '立柱拉杆', beamTie: '斜梁拉杆', purlinTie: '檩条拉杆',
} satisfies Record<MemberKey, string>;
export const PURLIN_ACCESSORY_KEYS: PurlinAccessory[] = ['purlinClip', 'purlinConnector'];
export const MATERIAL_GRADE_OPTIONS = ['S350GD', 'S420GD', 'S450GD', 'S550GD', 'Q235B', 'Q355B', 'Q420'];
export const PRODUCT_TYPES = [
  { value: 111, label: '单立柱' },
  { value: 112, label: '双立柱' },
  { value: 113, label: 'PHC双立柱' },
] as const;
export const ROOF_TYPES = [
  { value: 0, label: '单坡' },
  { value: 1, label: '人字顶' },
] as const;
export const TRADE_TERMS = [
  { value: 'DDP', label: 'DDP', description: '完税后交货' },
  { value: 'FOB', label: 'FOB', description: '装运港船上交货（离岸价）' },
  { value: 'CIF', label: 'CIF', description: '成本、保险费加运费' },
] as const;
export const DESIGN_STANDARDS = [
  { value: 'US2010', label: 'US2010(ASCE 7-10)' },
  { value: 'US2005', label: 'US2005(ASCE 7-05)' },
  { value: 'Europe', label: 'Europe(Eurocode 1991-1-4)' },
] as const;
export const DESIGN_METHODS = [
  { label: 'LRFD', value: 'LRFD' },
  { label: 'ASD', value: 'ASD' },
  { label: 'LSD', value: 'LSD' },
] as const;
export const TERRAIN_CATEGORIES = [
  { value: '1', china: 'A：海岸', europe: '0：海面', us: '无' },
  { value: '2', china: 'B：田野', europe: 'I：湖面', us: 'B：城市' },
  { value: '3', china: 'C：城市市区', europe: 'II：田野', us: 'C：田野' },
  { value: '4', china: 'D：高层建筑密集区', europe: 'III：城郊', us: 'D：海岸' },
  { value: '5', china: '无', europe: 'IV：城区', us: '无' },
];
export const BUILDING_CATEGORIES = [
  { label: 'Ⅰ', value: 1 },
  { label: 'Ⅱ', value: 2 },
  { label: 'Ⅲ', value: 3 },
  { label: 'Ⅳ', value: 4 },
] as const;
export const PILE_FOUNDATION_TYPES = [
  { label: '水泥灌注桩', value: 'a' },
  { label: '锤入桩', value: 'b' },
  { label: '水泥台桩', value: 'c' },
  { label: '螺旋桩', value: 'd' },
] as const;
export const SURFACE_FINISH_OPTIONS = [
  { value: '20040', label: 'HDG Average ≥ 40μm' },
  { value: '20045', label: 'HDG Average ≥ 45μm' },
  { value: '20050', label: 'HDG Average ≥ 50μm' },
  { value: '20055', label: 'HDG Average ≥ 55μm' },
  { value: '20060', label: 'HDG Average ≥ 60μm' },
  { value: '20065', label: 'HDG Average ≥ 65μm' },
  { value: '20085', label: 'HDG Average ≥ 85μm' },
  { value: '20100', label: 'HDG Average ≥ 100μm' },
  { value: '20110', label: 'HDG Average ≥ 110μm' },
  { value: '20120', label: 'HDG Average ≥ 120μm' },
  { value: '10275', label: 'ZM275g/m2 (Double sided)' },
  { value: '10310', label: 'ZM310g/m2 (Double sided)' },
  { value: '10350', label: 'ZM350g/m2 (Double sided)' },
  { value: '10450', label: 'ZM450g/m2 (Double sided)' },
  { value: '30304', label: 'SUS304(A2-70)' },
  { value: '30316', label: 'SUS316(A4-70)' },
  { value: '40015', label: 'AA15μm' },
];

// C1、C2、C3 对应相同的表面处理，编码与上方下拉选项一致。
const c1ToC3Finishes = {
  moduleFastenerFinish: '30304', otherFastenerFinish: '20045',
  postFinish: '20065', otherFinish: '10275',
  smallPartFinish: '20065', zamSmallPartFinish: '10275',
  pileFinish: '20085', roundRodFinish: '20045',
};
export const SURFACE_FINISH_BY_CORROSIVITY = {
  C1: c1ToC3Finishes,
  C2: c1ToC3Finishes,
  C3: c1ToC3Finishes,
  C4: {
    moduleFastenerFinish: '30304', otherFastenerFinish: '30304',
    postFinish: '20085', otherFinish: '10310',
    smallPartFinish: '20085', zamSmallPartFinish: '10310',
    pileFinish: '20085', roundRodFinish: '20045',
  },
  C5: {
    moduleFastenerFinish: '30304', otherFastenerFinish: '30304',
    postFinish: '20120', otherFinish: '10450',
    smallPartFinish: '20120', zamSmallPartFinish: '10450',
    pileFinish: '20120', roundRodFinish: '20065',
  },
} satisfies Record<CorrosivityCategory, Record<SurfaceFinishKey, string>>;
