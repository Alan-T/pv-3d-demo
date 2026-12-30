import { MODULE_MOUNTING } from '../../config/engineering-rules.ts';

/** 六角螺母的公称对边和高度（mm），螺栓和圆钢拉杆按公称直径共用。 */
export const NUT_DIMENSIONS = {
  8: { acrossFlats: 13, nutHeight: 6.5 },
  10: { acrossFlats: 17, nutHeight: 8 },
  12: { acrossFlats: 18, nutHeight: 10.8 },
  16: { acrossFlats: 24, nutHeight: 14.8 },
} as const;

export function getNutDimensions(diameter: number) {
  const size = NUT_DIMENSIONS[diameter as keyof typeof NUT_DIMENSIONS];
  if (!size) throw new Error(`未配置 M${diameter} 螺母尺寸`);
  return size;
}

/** 从平垫承压面开始，沿紧固件轴向依次叠加平垫、弹垫与螺母，单位 mm。 */
export function getNutStack(diameter: number, flatThickness: number, springThickness: number, nutCount = 1, flatStart = 0) {
  if (nutCount !== 1 && nutCount !== 2) throw new RangeError('紧固件支持单螺母或双螺母');
  const { acrossFlats, nutHeight } = getNutDimensions(diameter);
  const springStart = flatStart + flatThickness;
  const nutStart = springStart + springThickness;
  return { flatStart, springStart, nutStart, acrossFlats, nutHeight, nutCount, end: nutStart + nutCount * nutHeight };
}

/** 标准外六角螺栓及配套件的建模尺寸，单位 mm。 */
export const BOLT_DIMENSIONS = {
  16: {
    ...NUT_DIMENSIONS[16], washerRadius: 15, washerThickness: 3, headHeight: 10,
    spring: { innerRadius: 8.1, outerRadius: 12.2, thickness: 4 },
  },
  12: {
    ...NUT_DIMENSIONS[12], washerRadius: 12, washerThickness: 2.5, headHeight: 7.5,
    spring: { innerRadius: 6.1, outerRadius: 9.2, thickness: 3.1 },
  },
  10: {
    ...NUT_DIMENSIONS[10], washerRadius: 10, washerThickness: 2, headHeight: 6.4,
    largeWasher: { innerRadius: 5.5, outerRadius: 15, thickness: 2.5 },
    spring: { innerRadius: 5.1, outerRadius: 8, thickness: 2.5 },
  },
  8: {
    ...NUT_DIMENSIONS[8], washerRadius: 8, washerThickness: 1.6, headHeight: 5.3,
    spring: { innerRadius: 4.1, outerRadius: 6.35, thickness: 2 },
  },
} as const;

/** 圆钢拉杆共用 M10 大平垫和弹垫，螺母数量由各节点决定。 */
export const M10_ROD_WASHERS = {
  flatWasher: BOLT_DIMENSIONS[10].largeWasher,
  springWasher: BOLT_DIMENSIONS[10].spring,
} as const;

export const FASTENER_CHAMFER = 0.6; // 螺栓头外沿、螺杆末端和螺母两端的倒角（mm）
export const M8_SOCKET_HEAD = { diameter: 13, height: 8, acrossFlats: 6, recessDepth: 4 } as const;
export const M10_SOCKET_HEAD = { diameter: 16, height: 10, acrossFlats: 8, recessDepth: 5 } as const;
export const SERRATED_WASHER = { thickness: 0.6, radialClearance: 0.4 } as const;

export interface FastenerSpec {
  diameter: keyof typeof BOLT_DIMENSIONS;
  length: number;
  headType?: 'hex' | 'socket';
  flatWasher?: { innerRadius: number; outerRadius: number; thickness: number };
  headWasher: boolean;
  spring: boolean;
  nutWasher?: false | { radius: number; thickness: number };
}

interface JointFastenerRule extends FastenerSpec {
  group: 'frame' | 'slope' | 'purlinTie';
}

const standardM12 = {
  diameter: 12, length: 35, headWasher: true, spring: true,
  group: 'frame',
} as const;
const hingeM10 = {
  diameter: 10, length: 30, headWasher: true, spring: true,
  flatWasher: BOLT_DIMENSIONS[10].largeWasher, group: 'frame',
} as const;
// 组件安装螺栓和压块螺栓使用相同的垫圈组合。
const moduleWashers = {
  headWasher: true, spring: true, nutWasher: { radius: 12, thickness: 2 },
} as const;
/** 压块螺栓公称长度由组件厚度对应的压块规格提供。 */
export const CLAMP_FASTENER = { ...moduleWashers, diameter: 8 } as const;

/** 连接位置决定紧固件规格，孔形由各自的安装面定义。 */
export const JOINT_FASTENER_RULES = {
  top: {
    ...standardM12, diameter: 16, length: 40,
  },
  foot: standardM12,
  postHoop: { ...standardM12, length: 45 },
  hingeBeam: { ...hingeM10, headType: 'socket' },
  hingeBeamHex: { ...hingeM10, headType: 'hex' },
  hingePost: { ...standardM12, length: 100 },
  hingePostLarge: { ...standardM12, length: 110 },
  screwThrough: { ...standardM12, length: 120 },
  // 顶紧螺栓拧入桩壁焊接螺母，两侧均不安装垫片。
  screwSet: { ...standardM12, length: 30, headWasher: false, nutWasher: false, spring: false },
  footBrace: standardM12,
  pilePostSide: standardM12,
  btop: standardM12,
  postTie: standardM12,
  braceTie: standardM12,
  purlinTie: { ...standardM12, group: 'purlinTie' },
  splice: { ...standardM12, group: 'slope' },
  clip: standardM12,
  clipWeb: standardM12,
  purlinBeam: standardM12,
  module: {
    ...moduleWashers, ...MODULE_MOUNTING.installationBolt,
    group: 'slope',
  },
} as const satisfies Record<string, JointFastenerRule>;

export type JointFastenerKind = keyof typeof JOINT_FASTENER_RULES;

/** 圆管立柱外径（mm）决定铰链柱侧和梁侧的螺栓配对。 */
export const HINGE_FASTENERS_BY_POST = {
  60: { postBolt: 'hingePost', beamBolt: 'hingeBeam' },
  76: { postBolt: 'hingePostLarge', beamBolt: 'hingeBeamHex' },
} as const satisfies Record<number, { postBolt: JointFastenerKind; beamBolt: JointFastenerKind }>;

export function fastenerLabel(kind: JointFastenerKind) {
  const { diameter, length } = JOINT_FASTENER_RULES[kind];
  return `M${diameter}×${length}`;
}

export function hingeBeamLabel(kind: 'hingeBeam' | 'hingeBeamHex') {
  return `${fastenerLabel(kind)} ${JOINT_FASTENER_RULES[kind].headType === 'socket' ? '内六角' : '外六角'}`;
}
