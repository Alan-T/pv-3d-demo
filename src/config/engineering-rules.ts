/** 构件尺寸和安装边距，单位 mm。 */
export const FIX = {
  concretePile: { diameterAllowance: 100, endAllowance: 50 }, // mm：桩径比柱截面较大边增加 100，桩顶和桩底各延伸 50
  pedestal: {
    defaultHeight: 400, widthAllowance: 600, // 台长 = 2 × 柱腹板宽 + 余量，台宽同台高
    ribTopWidth: 20, ribStraightHeight: 20, ribCorner: 20, // Deal 柱脚侧翼顶宽、外侧直段、内角切口
    // 按两向 CAD 示意，从立柱外缘各偏移 10 mm，C90×50 对应孔距 110×70。
    anchor: { diameter: 12, sideOffset: 10, projection: 40 } as const,
  },
  pilePostSplice: {
    endOffset: 75,         // 接头中心线上下分别伸出 75，桩柱搭接 150
  },
  beamEndOffsets: { low: 135, high: 85 }, // 首末孔到梁端的基础距离（沿梁）；长度取整余量再平分两端
  braceEdge: 35, // 沿斜撑轴线，首末孔中心到各自端头的距离（mm）
  braceTieInset: 200, // 沿斜撑量取的拉杆孔端距
  braceTieEdge: 135, // 斜撑拉杆两端的基础余量
  beamTieInset: 400, // 沿斜梁量取，斜梁拉杆安装孔距各自梁端（mm）
  postTieEdge: 135, // 立柱拉杆端孔中心到杆端的基础距离（mm），前后排共用
  purlinTieEdge: 85, // 檩条拉杆首末孔中心到各自杆端的基础距离（mm）
  postTopHole: 50, // 前后立柱与斜梁连接的安装孔中心到柱顶的竖向距离（mm）
  postTopSlot: { width: 18, length: 40 }, // 柱顶竖向长圆孔
  modGap: 20, modGapEW: 20,   // 组件间隙固定 20（沿坡、东西向）
  // 檩条伸出组件阵列边：螺栓固定两端各 50（檩条图：32392 = 28 列组件 32292 + 2×50），压块固定各 100（放边压块）
  purlinExt: { bolt: 50, clamp: 100 },
};

/** 当前图纸首次切换柱型时的斜撑默认值，端距单位 mm。 */
export const BRACE_SWITCH_DEFAULTS = {
  single: { braceTopF: 400, braceTopR: 400 },
  dual: { braceTopF: 1650, braceTopR: 1650, outer: 0, braceOutF: 400, braceOutR: 400 },
} as const;

/** 框架断面求解。长度与告警阈值为 mm，端悬挑系数为比例。 */
export const SOLVE_RULES = {
  beamLengthStep: 10,
  targetRidgeGap: 200, // 人字顶首次启用时按此屋脊间隙反算内侧立柱间距（mm）
  braceTopMinSpacing: 150,
  bracePostClearance: 100,
  warnings: {
    minBeamOverhang: 150,
    suggestOuterBraceOverhang: 1000,
    minRearBraceGroundClearance: 100,
    minModuleEdgeGroundClearance: 300,
  },
  ew: { maxEndOverhangRatio: 0.4 },
};

export const PURLIN_CUT_RULES = {
  maxLength: { ddp: 5700, hdg: 7200, other: 9000 }, // 单段檩条最大长度（mm）
  gap: 4, // 段间净缝（mm）
  step: 50, // 接头位置搜索步长（mm）
  lengthStep: 100, // 初始均分段长的取整模数（mm）
  minFrameDistance: 300,
  maxFrameDistance: 1000,
  fixtureClearance: 300,
  maxAdjustAttempts: 400,
  maxRecalcAttempts: 5,
};

/** 未单独指定孔径时使用的建模半径（mm），按螺栓公称直径索引。 */
export const MOUNT_HOLE_RADIUS = { 8: 4.5, 12: 7, 16: 9 } as const;

export const TIE_RULES = {
  beamTie: {
    lengthStep: 100, minAllowance: 300, maxAllowance: 500, targetAllowance: 400, // 两端合计余量（mm）
    // 以下为圆钢穿过斜梁下部腹板的示意安装尺寸（mm），孔位避开 C 型钢卷边。
    minAxisHeight: 18, axisSpacing: 21, lipClearance: 1, holeRadius: 6,
    sectorGasket: { spec: '50*20*3.0*25', boreRadius: 5.5, notchRadius: 8 }, // 宽 * 高 * 板厚 * 扇形半径
    // 每个杆端从扇形垫片向外依次安装大平垫、弹垫和双螺母。
    flatWasher: { innerRadius: 5.5, outerRadius: 15, thickness: 2.5 },
    springWasher: { innerRadius: 5.1, outerRadius: 8, thickness: 2.5 },
    nutCount: 2,
  },
  postTie: {
    strutClearance: 200, // 斜撑节点至拉杆可用区间的预留高度（mm）
    minTopOffset: 150, maxTopOffset: 300, targetTopOffset: 225,
    holeRiseStep: 100, // 上下孔的高差模数；最小可用高度为最小顶距加一个模数
    minEdgeClearance: 50, // 孔到柱顶及地面的最小距离（mm）
    lengthStep: 10, levelLengthTolerance: 100, // 下料取整模数、共用平地料长的容差（mm）
  },
  purlinTie: { holeRadius: MOUNT_HOLE_RADIUS[12] }, // Ø14 通孔（mm）
};

export const MODULE_MOUNTING = {
  installationBolt: { diameter: 8, length: 22 }, // 安装孔固定的外六角螺栓（mm）
  holeLengthAllowance: 200, // 组件长度与安装孔距的最小差值（mm）
  boltEdgeInset: 18, // 安装孔中心距组件边缘（mm）
  frameFlangeThickness: 2, // 组件边框翼缘厚度（mm）
} as const;

/** 侧视图在最东一榀向西预留的距离，单位 mm。 */
export const SIDE_FRAME_MARGIN = 400;
