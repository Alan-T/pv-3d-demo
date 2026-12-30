/** 构件尺寸和安装边距，单位 mm。 */
export const FIX = {
  screwPile: {
    postTopHole: 25, braceEdge: 25,
    hingeHeight: 60, hingePitch: 50, // 铰轴孔心到顶面、顶面两长圆孔中心距
    hingeProfile: {
      slotLength: 30, slotWidth: 12, pinHoleDiameter: 13,
      straightHeight: 35, bottomWidth: 26, innerRadius: 3, // 折弯内半径按图形比例取值
    },
    hoopHolePitch: { 60: 135, 76: 151 }, // 按圆管立柱外径选取抱箍两侧螺栓孔中心距（mm）
    hoopHoleDiameter: 13, hoopEarGap: 10, // A 片耳内面过柱心，B 片耳内面向外偏移一个净距
    hoopProfile: {
      60: { bendRadius: 6, chamfer: 5 }, // 靠管侧反弯半径、耳板端部倒角
      76: { bendRadius: 7, chamfer: 0 },
    },
    tieConnectorEdge: 16, // 立柱拉杆连接件长肢外缘至杆孔中心
    sealSkirtHeight: 15, // 桩口橡胶垫圈底面至外锥起点
    tipHeight: 200, tipRadius: { 76: 4, 89: 6.5 }, // 锥尖小端半径按桩管外径选取
    bladeCount: { standardMaxLength: 2500, standard: 2, long: 3 }, // 按含锥尖的单桩总长选片数
    setBoltCount: 3, // 每个桩口沿圆周均布的顶紧螺栓数量
    setDepth: 50, throughDepth: 120, // 桩顶至顶紧、对穿螺栓中心的示意距离
  },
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
  braceConnector: { splitWidth: 140 }, // 安装处截面达到此宽度时，两根斜撑分装单面板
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

/** 切换基础时的默认入地深度，独立于桩总长（mm）。 */
export const FOUNDATION_EMBED_DEFAULTS = { standard: 1500, screw: 2000 } as const;

/** 图纸未指定时使用的螺旋桩总长和立柱插入深度，单位 mm。 */
export const SCREW_PILE_DEFAULTS = {
  screwLengthF: 2000,
  screwLengthR: 2000,
  screwInsertF: 300,
  screwInsertR: 300,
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

/** 檩条连接件详图（mm）。纵向孔位以接缝中心为零点，翼缘孔偏距自外背量取。 */
export const PURLIN_CONNECTOR_HOLES = {
  byLength: {
    220: { webHoles: [-80, -30, 30, 80], flangeHoles: [-55, 55] },
    240: { webHoles: [-85, -35, 35, 85], flangeHoles: [-60, 60] },
  },
  // 53 mm 翼缘暂沿用 55 mm 翼缘详图的孔偏距。
  offsetByFlange: { 45: 23, 53: 30, 55: 30 },
  slotWidth: 14, slotLength: 25,
} as const;

/** 未单独指定孔径时使用的建模半径（mm），按螺栓公称直径索引。 */
export const MOUNT_HOLE_RADIUS = { 8: 4.5, 10: 5.5, 12: 7, 16: 9 } as const;

export const TIE_RULES = {
  beamTie: {
    lengthStep: 100, minAllowance: 300, maxAllowance: 500, targetAllowance: 400, // 两端合计余量（mm）
    // 以下为圆钢穿过斜梁下部腹板的示意安装尺寸（mm），孔位避开 C 型钢卷边。
    minAxisHeight: 18, axisSpacing: 21, lipClearance: 1, holeRadius: 6,
    sectorGasket: { boreRadius: 5.5, notchRadius: 8 },
    // 每个杆端从扇形垫片向外依次安装大平垫、弹垫和双螺母。
    nutCount: 2,
  },
  braceTie: { lengthStep: 10 }, // 加两端余量前的取整模数（mm）
  postTie: {
    roundRodEndAllowance: 75, connectorHoleRadius: 6, // 圆钢每端下料余量、连接件杆孔半径（mm）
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
