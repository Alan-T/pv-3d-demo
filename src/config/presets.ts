import type { DrawingPreset, PresetId } from "../domain/design-types.ts";

// 每张图纸独立配置，仅螺旋桩图纸填写桩长和插入深度。长度单位 mm，角度单位 °，坡度单位 %。
// 每张图纸独立保存项目资料、设计参数和排布，重置时只恢复当前图纸的模板。
export const PRESETS: Record<PresetId, DrawingPreset> = {
  // 图纸一：2 排组件、螺栓固定、无外斜撑。
  A: {
    number: "202611041101",
    version: "1",
    name: "Sunel- Romania-Buzoesti-38",
    customer: "0",
    productType: 112,
    tradeTerm: "DDP",
    country: "Romania",
    longitude: 6,
    latitude: 52,
    designStandard: "US2010",
    designMethod: "ASD",
    terrainCategory: "3",
    buildingCategory: 2,
    windSpeed: 79.167, // m/s
    snowPressure: 0, // kN/m²
    elevation: 0, // m
    airDensity: 1.225, // kg/m³
    designLife: 25, // 年
    corrosivityCategory: "C4",

    // 表面处理，当前图纸的所有排布共用。
    moduleFastenerFinish: "30304",
    otherFastenerFinish: "30304",
    postFinish: "20085",
    otherFinish: "10310",
    zamSmallPartFinish: "10310",
    smallPartFinish: "20085",
    pileFinish: "20085",
    roundRodFinish: "20045",

    // 组件尺寸与阵列
    modL: 2384, // 组件长度（沿坡）
    modW: 1303, // 组件宽度（东西向）
    modT: 33, // 组件厚度
    modPower: 670, // 单块组件功率（Wp）
    modWeight: 33.1, // 单块组件重量（kg）
    hole: 1400, // 组件安装孔距（同一组件下两根檩条的间距）
    rows: 2, // 沿坡组件排数

    // 组件固定
    fix: "bolt", // bolt：安装孔螺栓；clamp：中压块 + 边压块
    serratedWasher: false, // 螺栓固定时，每块组件右上角使用锯齿垫圈
    clampL: 50, // 压块长度（沿坡），仅压块固定时生效

    // 安装位置与地形
    pileFoundationType: "b", // 锤入桩
    pilePostSegmented: false, // 桩柱是否分段
    pedestalHeight: 0, // 水泥台高度，0 表示首次选用时按坡度初始化
    tilt: 20, // 组件倾角（°）
    roofType: 0, // 屋面形式：0 单坡，1 人字顶
    innerPostSpacing: 0, // 人字顶内侧柱中心距，0 表示首次启用时按屋脊间隙反算
    h0: 620, // 组件前沿离地高度
    span: 3000, // 前后立柱水平间距
    embed: 1500, // 立柱埋深
    slopeNS: 0, // 南北坡度（%），正值北高南低
    slopeEW: 0, // 东西坡度（%），正值东高西低
    alongSlope: 0, // 只考虑顺坡安装

    // 斜撑布置
    outer: 0, // 是否带外斜撑：0 无，1 有
    braceHF: 250, // 前柱斜撑连接板中心标高，相对 ±0
    braceHR: 250, // 后柱斜撑连接板中心标高，相对 ±0
    braceTopF: 1650, // 前内斜撑上节点距斜梁下端（沿梁）
    braceTopR: 1650, // 后内斜撑上节点距斜梁上端（沿梁）
    braceOutF: 400, // 前外斜撑上节点距斜梁下端（沿梁）
    braceOutR: 400, // 后外斜撑上节点距斜梁上端（沿梁）

    // 拉杆类型，各排布共用
    braceTieEnabled: false, // 斜撑拉杆
    postTieEnabled: true, // 立柱拉杆
    beamTieEnabled: false, // 斜梁拉杆

    layouts: [
      {
        quantity: 1,
        cols: 26, // 东西向组件列数，榀数由此计算
        purlinCutMode: "auto",
        purlinCutLengths: [], // 自定义时从西向东列出各段净长（mm）
        pitchEnd: 2500, // 首末跨榀距
        pitch: 2800, // 中间跨榀距
        braceTies: "ends",
        braceTieSpans: [],
        postTieF: "ends",
        postTieR: "ends", // none 无 / ends 首末跨 / all 全部跨 / custom 自定义
        postTieSpansF: [],
        postTieSpansR: [], // 自定义时逐跨设置，0 不安装、1 安装
        beamTies: "ends", // 斜梁拉杆：none 无 / ends 首末跨 / all 全部跨 / custom 自定义
        beamTieSpans: [], // 自定义时逐跨设置，0 不安装、1 安装一对交叉拉杆
        purlinTies: "all", // none 无 / all 全部跨 / inner 剔除首末跨 / custom 自定义
        purlinTieSpans: [],
        members: {
          postF: { section: "C90*55*20*3.0", material: "S420GD" },
          postR: { section: "C90*55*20*3.0", material: "S420GD" },
          pileF: { section: "C99*49*8*2.3", material: "S420GD" },
          pileR: { section: "C99*49*8*2.3", material: "S420GD" },
          beam: { section: "C90*50*15*2.0", material: "S420GD" },
          purlin: { section: "C100*55*20*1.8", material: "S420GD" },
          braceF: { section: "C59*39*8*1.8", material: "S420GD" },
          braceR: { section: "C59*39*8*1.8", material: "S420GD" },
          braceOF: { section: "C80*40*15*2.0", material: "S420GD" },
          braceOR: { section: "C80*40*15*2.0", material: "S420GD" },
          braceTie: { section: "C50*30*10*1.6", material: "S420GD" },
          postTie: { section: "C59*39*8*1.6", material: "S420GD" },
          beamTie: { section: "M10", material: "Q235B" },
          purlinTie: { section: "L35*35*1.6", material: "S420GD" },
        },
        accessories: {
          purlinClip: { section: "L100*63*6.0*50", material: "Q235B" },
          purlinConnector: { section: "U108*55*3.0*240", material: "Q235B" },
          braceConnector: { section: "160*120*5.75", material: "Q235B" }, // 前后柱共用，保存单块板规格
          pedestalPlate: { section: "200*200*8.0", material: "Q235B" },
          pedestalWing: { section: "80*50*4.75", material: "Q235B" },
        },
      },
      {
        quantity: 1,
        cols: 13,
        purlinCutMode: "auto",
        purlinCutLengths: [],
        pitchEnd: 2500,
        pitch: 2800,
        braceTies: "ends",
        braceTieSpans: [],
        postTieF: "ends",
        postTieR: "ends",
        postTieSpansF: [],
        postTieSpansR: [],
        beamTies: "ends",
        beamTieSpans: [],
        purlinTies: "all",
        purlinTieSpans: [],
        members: {
          postF: { section: "C90*55*20*3.0", material: "S420GD" },
          postR: { section: "C90*55*20*3.0", material: "S420GD" },
          pileF: { section: "C99*49*8*2.3", material: "S420GD" },
          pileR: { section: "C99*49*8*2.3", material: "S420GD" },
          beam: { section: "C90*50*15*2.0", material: "S420GD" },
          purlin: { section: "C100*55*20*1.8", material: "S420GD" },
          braceF: { section: "C59*39*8*1.8", material: "S420GD" },
          braceR: { section: "C59*39*8*1.8", material: "S420GD" },
          braceOF: { section: "C80*40*15*2.0", material: "S420GD" },
          braceOR: { section: "C80*40*15*2.0", material: "S420GD" },
          braceTie: { section: "C50*30*10*1.6", material: "S420GD" },
          postTie: { section: "C59*39*8*1.6", material: "S420GD" },
          beamTie: { section: "M10", material: "Q235B" },
          purlinTie: { section: "L35*35*1.6", material: "S420GD" },
        },
        accessories: {
          purlinClip: { section: "L100*63*6.0*50", material: "Q235B" },
          purlinConnector: { section: "U108*55*3.0*240", material: "Q235B" },
          braceConnector: { section: "160*120*5.75", material: "Q235B" },
          pedestalPlate: { section: "200*200*8.0", material: "Q235B" },
          pedestalWing: { section: "80*50*4.75", material: "Q235B" },
        },
      },
    ],
  },
  // 图纸二：3 排组件、压块固定、带外斜撑。
  B: {
    number: "202609281101",
    version: "2",
    name: "Sunel- Romania-Buzoesti-38",
    customer: "0",
    productType: 112,
    tradeTerm: "DDP",
    country: "Romania",
    longitude: 6,
    latitude: 52,
    designStandard: "US2010",
    designMethod: "ASD",
    terrainCategory: "3",
    buildingCategory: 2,
    windSpeed: 79.167, // m/s
    snowPressure: 0, // kN/m²
    elevation: 0, // m
    airDensity: 1.225, // kg/m³
    designLife: 25, // 年
    corrosivityCategory: "C4",

    // 表面处理，当前图纸的所有排布共用。
    moduleFastenerFinish: "30304",
    otherFastenerFinish: "30304",
    postFinish: "20085",
    otherFinish: "10310",
    zamSmallPartFinish: "10310",
    smallPartFinish: "20085",
    pileFinish: "20085",
    roundRodFinish: "20045",

    // 组件尺寸与阵列
    modL: 2382, // 组件长度（沿坡）
    modW: 1134, // 组件宽度（东西向）
    modT: 30, // 组件厚度
    modPower: 670, // 单块组件功率（Wp）
    modWeight: 33.1, // 单块组件重量（kg）
    hole: 1400, // 组件安装孔距（同一组件下两根檩条的间距）
    rows: 3, // 沿坡组件排数

    // 组件固定
    fix: "clamp", // bolt：安装孔螺栓；clamp：中压块 + 边压块
    serratedWasher: false, // 螺栓固定时，每块组件右上角使用锯齿垫圈
    clampL: 60, // 压块长度（沿坡），仅压块固定时生效

    // 安装位置与地形
    pileFoundationType: "b", // 锤入桩
    pilePostSegmented: false, // 桩柱是否分段
    pedestalHeight: 0, // 水泥台高度，0 表示首次选用时按坡度初始化
    tilt: 14, // 组件倾角（°）
    roofType: 0, // 屋面形式：0 单坡，1 人字顶
    innerPostSpacing: 0, // 人字顶内侧柱中心距，0 表示首次启用时按屋脊间隙反算
    h0: 700, // 组件前沿离地高度
    span: 3700, // 前后立柱水平间距
    embed: 1500, // 立柱埋深
    slopeNS: 0, // 南北坡度（%），正值北高南低
    slopeEW: 0, // 东西坡度（%），正值东高西低
    alongSlope: 0, // 只考虑顺坡安装

    // 斜撑布置
    outer: 1, // 是否带外斜撑：0 无，1 有
    braceHF: 250, // 前柱斜撑连接板中心标高，相对 ±0
    braceHR: 350, // 后柱斜撑连接板中心标高，相对 ±0
    braceTopF: 2650, // 前内斜撑上节点距斜梁下端（沿梁）
    braceTopR: 2650, // 后内斜撑上节点距斜梁上端（沿梁）
    braceOutF: 400, // 前外斜撑上节点距斜梁下端（沿梁）
    braceOutR: 400, // 后外斜撑上节点距斜梁上端（沿梁）

    // 拉杆类型，各排布共用
    braceTieEnabled: false, // 斜撑拉杆
    postTieEnabled: true, // 立柱拉杆
    beamTieEnabled: false, // 斜梁拉杆

    layouts: [
      {
        quantity: 1,
        cols: 27,
        purlinCutMode: "auto",
        purlinCutLengths: [],
        pitchEnd: 3000,
        pitch: 3300,
        braceTies: "ends",
        braceTieSpans: [],
        postTieF: "ends",
        postTieR: "ends",
        postTieSpansF: [],
        postTieSpansR: [],
        beamTies: "ends",
        beamTieSpans: [],
        purlinTies: "none",
        purlinTieSpans: [],
        members: {
          postF: { section: "C80*40*15*3.0", material: "S420GD" },
          postR: { section: "C80*40*15*3.0", material: "S420GD" },
          pileF: { section: "C90*45*15*2.0", material: "S420GD" },
          pileR: { section: "C90*45*15*2.0", material: "S420GD" },
          beam: { section: "C80*40*10*2.0", material: "S420GD" },
          purlin: { section: "C90*50*15*1.8", material: "S420GD" },
          braceF: { section: "C59*39*8*1.8", material: "S420GD" },
          braceR: { section: "C59*39*8*1.8", material: "S420GD" },
          braceOF: { section: "C59*39*8*1.8", material: "S420GD" },
          braceOR: { section: "C59*39*8*1.8", material: "S420GD" },
          braceTie: { section: "C50*30*10*1.6", material: "S420GD" },
          postTie: { section: "C59*39*8*1.6", material: "S420GD" },
          beamTie: { section: "M10", material: "Q235B" },
          purlinTie: { section: "L35*35*1.6", material: "S420GD" },
        },
        accessories: {
          purlinClip: { section: "L90*56*5.0*50", material: "Q235B" },
          purlinConnector: { section: "U98*55*3.0*220", material: "Q235B" },
          braceConnector: { section: "280*120*5.75", material: "Q235B" },
          pedestalPlate: { section: "200*200*8.0", material: "Q235B" },
          pedestalWing: { section: "80*50*4.75", material: "Q235B" },
        },
      },
      {
        quantity: 1,
        cols: 14,
        purlinCutMode: "auto",
        purlinCutLengths: [],
        pitchEnd: 3000,
        pitch: 3300,
        braceTies: "ends",
        braceTieSpans: [],
        postTieF: "ends",
        postTieR: "ends",
        postTieSpansF: [],
        postTieSpansR: [],
        beamTies: "ends",
        beamTieSpans: [],
        purlinTies: "none",
        purlinTieSpans: [],
        members: {
          postF: { section: "C80*40*15*3.0", material: "S420GD" },
          postR: { section: "C80*40*15*3.0", material: "S420GD" },
          pileF: { section: "C90*45*15*2.0", material: "S420GD" },
          pileR: { section: "C90*45*15*2.0", material: "S420GD" },
          beam: { section: "C80*40*10*2.0", material: "S420GD" },
          purlin: { section: "C90*50*15*1.8", material: "S420GD" },
          braceF: { section: "C59*39*8*1.8", material: "S420GD" },
          braceR: { section: "C59*39*8*1.8", material: "S420GD" },
          braceOF: { section: "C59*39*8*1.8", material: "S420GD" },
          braceOR: { section: "C59*39*8*1.8", material: "S420GD" },
          braceTie: { section: "C50*30*10*1.6", material: "S420GD" },
          postTie: { section: "C59*39*8*1.6", material: "S420GD" },
          beamTie: { section: "M10", material: "Q235B" },
          purlinTie: { section: "L35*35*1.6", material: "S420GD" },
        },
        accessories: {
          purlinClip: { section: "L90*56*5.0*50", material: "Q235B" },
          purlinConnector: { section: "U98*55*3.0*220", material: "Q235B" },
          braceConnector: { section: "280*120*5.75", material: "Q235B" },
          pedestalPlate: { section: "200*200*8.0", material: "Q235B" },
          pedestalWing: { section: "80*50*4.75", material: "Q235B" },
        },
      },
    ],
  },
  // 图纸三：单立柱、锤入桩。单柱使用 postF、pileF 和 braceHF，前后斜撑从柱向两端展开。
  C: {
    number: "202612220101",
    version: "2",
    name: "能建国际&山西院 Oman RTC",
    customer: "中国能建 CEEC",
    productType: 111,
    tradeTerm: "FOB",
    country: "Oman",
    longitude: 57.7945,
    latitude: 19.04147,
    designStandard: "US2010",
    designMethod: "LRFD",
    terrainCategory: "3",
    buildingCategory: 3,
    windSpeed: 60.5,
    snowPressure: 0,
    elevation: 180,
    airDensity: 1.226,
    designLife: 25,
    corrosivityCategory: "C4",
    moduleFastenerFinish: "30304",
    otherFastenerFinish: "20065",
    postFinish: "20085",
    otherFinish: "10310",
    zamSmallPartFinish: "10310",
    smallPartFinish: "20085",
    pileFinish: "20085",
    roundRodFinish: "20045",

    modL: 2382,
    modW: 1134,
    modT: 30,
    modPower: 640,
    modWeight: 32.5,
    hole: 1400,
    rows: 2,
    fix: "bolt",
    serratedWasher: false,
    clampL: 50,
    pileFoundationType: "b",
    pilePostSegmented: false,
    pedestalHeight: 0,
    tilt: 10,
    roofType: 0,
    innerPostSpacing: 0,
    h0: 800,
    embed: 1500,
    slopeNS: 8.75,
    slopeEW: 8.75,
    alongSlope: 0,
    braceHF: 300,
    braceTopF: 400, // 前斜撑上节点距斜梁下端（沿梁）
    braceTopR: 400, // 后斜撑上节点距斜梁上端（沿梁）
    // 仅在切换至双立柱后使用。
    span: 3000,
    braceHR: 300,
    braceTieEnabled: true,
    postTieEnabled: false,
    beamTieEnabled: false,
    layouts: [
      {
        quantity: 1000,
        cols: 29,
        pitchEnd: 3000,
        pitch: 3200,
        purlinCutMode: "auto",
        purlinCutLengths: [],
        braceTies: "ends",
        braceTieSpans: [], // 自定义各跨：0 不装、1 西高东低、-1 西低东高
        postTieF: "ends",
        postTieR: "ends",
        postTieSpansF: [],
        postTieSpansR: [],
        beamTies: "ends",
        beamTieSpans: [],
        purlinTies: "none",
        purlinTieSpans: [],
        members: {
          postF: { section: "C180*80*25*3.5", material: "Q420" },
          pileF: { section: "C200*100*30*3.5", material: "Q420" },
          beam: { section: "C100*50*10*2.3", material: "S420GD" },
          purlin: { section: "C100*50*15*1.6", material: "S420GD" },
          braceF: { section: "C80*40*15*2.3", material: "S420GD" },
          braceR: { section: "C80*40*15*2.3", material: "S420GD" },
          braceTie: { section: "C50*30*10*1.6", material: "S420GD" },
          postTie: { section: "C59*39*8*1.6", material: "S420GD" },
          beamTie: { section: "M10", material: "Q235B" },
          purlinTie: { section: "L35*35*1.6", material: "S420GD" },
        },
        accessories: {
          purlinClip: { section: "L100*63*6.0*50", material: "Q235B" },
          purlinConnector: { section: "U108*55*3.0*240", material: "Q235B" },
          braceConnector: { section: "160*120*5.75", material: "Q235B" },
          pedestalPlate: { section: "300*200*12.0", material: "Q235B" },
          pedestalWing: { section: "80*50*4.75", material: "Q235B" },
        },
      },
    ],
  },
  // 图纸四：双立柱、水泥台桩，2 排 29 列，前后柱各设独立台座。
  D: {
    number: "202612101001",
    version: "2",
    name: "Nouadhibou PV/BESS项目",
    customer: "Metka",
    productType: 112,
    tradeTerm: "FOB",
    country: "Mauritania",
    longitude: 16.97047,
    latitude: 21.10669,
    designStandard: "Europe",
    designMethod: "LRFD",
    terrainCategory: "2",
    buildingCategory: 2,
    windSpeed: 34,
    snowPressure: 0,
    elevation: 6,
    airDensity: 1.25,
    designLife: 25,
    corrosivityCategory: "C5",
    moduleFastenerFinish: "30316",
    otherFastenerFinish: "30316",
    postFinish: "20120",
    otherFinish: "10450",
    zamSmallPartFinish: "10450",
    smallPartFinish: "20120",
    pileFinish: "", // 水泥台桩不使用钢桩
    roundRodFinish: "20065",

    modL: 2382,
    modW: 1134,
    modT: 30,
    modPower: 665,
    modWeight: 33.5,
    hole: 1400,
    rows: 2,
    fix: "bolt",
    serratedWasher: false,
    clampL: 50,
    pileFoundationType: "c",
    pilePostSegmented: false,
    pedestalHeight: 500,
    tilt: 15,
    roofType: 0,
    innerPostSpacing: 0,
    h0: 1000,
    span: 2950,
    embed: 0,
    slopeNS: 2,
    slopeEW: 2,
    alongSlope: 0,
    outer: 0,
    braceHF: 250,
    braceHR: 250,
    braceTopF: 1750,
    braceTopR: 1750,
    braceOutF: 400,
    braceOutR: 400,
    braceTieEnabled: false,
    postTieEnabled: true,
    beamTieEnabled: false,
    layouts: [
      {
        quantity: 1159,
        cols: 29,
        pitchEnd: 3250,
        pitch: 3600,
        purlinCutMode: "auto",
        purlinCutLengths: [],
        braceTies: "ends",
        braceTieSpans: [],
        postTieF: "ends",
        postTieR: "ends",
        postTieSpansF: [],
        postTieSpansR: [],
        beamTies: "ends",
        beamTieSpans: [],
        purlinTies: "all",
        purlinTieSpans: [],
        members: {
          postF: { section: "C90*50*15*3.0", material: "S420GD" },
          postR: { section: "C90*50*15*3.0", material: "S420GD" },
          pileF: { section: "C99*49*8*2.3", material: "S420GD" },
          pileR: { section: "C99*49*8*2.3", material: "S420GD" },
          beam: { section: "C100*50*20*2.0", material: "S420GD" },
          purlin: { section: "C100*50*20*1.8", material: "S420GD" },
          braceF: { section: "C60*40*10*1.8", material: "S420GD" },
          braceR: { section: "C60*40*10*1.8", material: "S420GD" },
          braceOF: { section: "C80*40*15*2.0", material: "S420GD" },
          braceOR: { section: "C80*40*15*2.0", material: "S420GD" },
          braceTie: { section: "C50*30*10*1.6", material: "S420GD" },
          postTie: { section: "C50*30*10*1.8", material: "S420GD" },
          beamTie: { section: "M10", material: "Q235B" },
          purlinTie: { section: "L35*35*1.6", material: "S420GD" },
        },
        accessories: {
          purlinClip: { section: "L100*63*6.0*50", material: "Q235B" },
          purlinConnector: { section: "U108*55*3.0*240", material: "Q235B" },
          braceConnector: { section: "160*120*5.75", material: "Q235B" },
          pedestalPlate: { section: "200*200*8.0", material: "Q235B" },
          pedestalWing: { section: "80*50*4.75", material: "Q235B" },
        },
      },
    ],
  },
  // 图纸五：双立柱、螺旋桩，圆管立柱插入桩顶，立柱间采用圆钢拉杆。
  E: {
    number: "202612290101",
    version: "4",
    name: "阿曼Mahoot+Duqm1.5GW项目",
    customer: "中国能源建设集团",
    productType: 112,
    tradeTerm: "FOB",
    country: "Oman",
    longitude: 56.27555,
    latitude: 19.95694,
    designStandard: "US2010",
    designMethod: "LRFD",
    terrainCategory: "3",
    buildingCategory: 2,
    windSpeed: 59.41,
    snowPressure: 0,
    elevation: 180,
    airDensity: 1.226,
    designLife: 25,
    corrosivityCategory: "C5",
    moduleFastenerFinish: "30316",
    otherFastenerFinish: "30316",
    postFinish: "10450",
    otherFinish: "10450",
    zamSmallPartFinish: "10450",
    smallPartFinish: "20100",
    pileFinish: "20120",
    roundRodFinish: "20065",

    modL: 2382,
    modW: 1134,
    modT: 30,
    modPower: 650,
    modWeight: 33,
    hole: 1400,
    rows: 2,
    fix: "bolt",
    serratedWasher: false,
    clampL: 50,
    pileFoundationType: "d",
    pilePostSegmented: false,
    pedestalHeight: 0,
    screwLengthF: 1700,
    screwLengthR: 1700,
    screwInsertF: 500,
    screwInsertR: 500,
    tilt: 14,
    roofType: 0,
    innerPostSpacing: 0,
    h0: 800,
    span: 2200,
    embed: 1500,
    slopeNS: 8.75,
    slopeEW: 8.75,
    alongSlope: 0,
    outer: 1,
    braceHF: 300,
    braceHR: 500,
    braceTopF: 1600,
    braceTopR: 1600,
    braceOutF: 300,
    braceOutR: 300,
    braceTieEnabled: false,
    postTieEnabled: true,
    beamTieEnabled: false,
    layouts: [
      {
        quantity: 1000,
        cols: 14,
        pitchEnd: 3400,
        pitch: 3700,
        purlinCutMode: "auto",
        purlinCutLengths: [],
        braceTies: "ends",
        braceTieSpans: [],
        postTieF: "ends",
        postTieR: "ends",
        postTieSpansF: [],
        postTieSpansR: [],
        beamTies: "ends",
        beamTieSpans: [],
        purlinTies: "all",
        purlinTieSpans: [],
        members: {
          postF: { section: "φ60*2.0", material: "S420GD" },
          postR: { section: "φ60*2.0", material: "S420GD" },
          pileF: { section: "φ76*2.5", material: "S350GD" },
          pileR: { section: "φ76*2.5", material: "S350GD" },
          beam: { section: "C90*40*15*2.0", material: "S420GD" },
          purlin: { section: "C100*50*20*1.8", material: "S420GD" },
          braceF: { section: "C50*30*10*1.8", material: "S420GD" },
          braceR: { section: "C50*30*10*1.8", material: "S420GD" },
          braceOF: { section: "C50*30*10*1.8", material: "S420GD" },
          braceOR: { section: "C50*30*10*1.8", material: "S420GD" },
          braceTie: { section: "C50*30*10*1.6", material: "S420GD" },
          postTie: { section: "M10", material: "Q235B" },
          beamTie: { section: "M10", material: "Q235B" },
          purlinTie: { section: "L35*35*1.6", material: "S420GD" },
        },
        accessories: {
          purlinClip: { section: "L100*63*6.0*50", material: "Q235B" },
          purlinConnector: { section: "U108*55*3.0*240", material: "Q235B" },
          hoopA: { section: "AΦ60*3.0*40*185", material: "Q235B" },
          hoopB: { section: "BΦ60*3.0*40*185", material: "Q235B" },
          hingeConnector: { section: "100*86*68*3.0", material: "Q355B" },
          postTieConnector: { section: "L63*40*4*50", material: "Q235B" },
          pileSeal: { section: "Φ60*Φ76*3.0*25", material: "EPDM" },
          pileBlade: { section: "Φ250*80*5.0", material: "Q235B" },
          pilePad: { section: "50*50*3.0", material: "Q235B" },
          pedestalPlate: { section: "200*200*8.0", material: "Q235B" },
          pedestalWing: { section: "80*50*4.75", material: "Q235B" },
        },
      },
    ],
  },
};

export const DEFAULT_PRESET_ID: PresetId = 'A';
export const DEFAULTS = PRESETS[DEFAULT_PRESET_ID];

/** 图纸标注的核对值，单位 mm。缺省的构件不参与该图纸的核对。 */
export interface PresetBenchmark {
  beamLength: number;
  beamOverhang: number;
  frontPostHeight: number;
  rearPostHeight?: number;
  rearPostHeightLabel?: string;
  frontPostLength: number;
  rearPostLength?: number;
  frontBrace: number;
  rearBrace: number;
  frontOuterBrace?: number;
  rearOuterBrace?: number;
  purlinLength: number;
  purlinOverhang: number;
  purlinSpacings: readonly number[];
}

export const PRESET_BENCHMARKS: Record<PresetId, PresetBenchmark> = {
  A: {
    beamLength: 4030,
    beamOverhang: 419,
    frontPostHeight: 798,
    rearPostHeight: 1890,
    rearPostHeightLabel: "后柱顶高（±0 起）",
    frontPostLength: 2298,
    rearPostLength: 3390,
    frontBrace: 1436,
    rearBrace: 1610,
    purlinLength: 34478,
    purlinOverhang: 739,
    purlinSpacings: [1400, 1004, 1400],
  },
  B: {
    beamLength: 6430,
    beamOverhang: 1308,
    frontPostHeight: 1026,
    rearPostHeight: 1948,
    rearPostHeightLabel: "后柱露出地面",
    frontPostLength: 2526,
    rearPostLength: 3448,
    frontBrace: 1631,
    rearBrace: 1750,
    frontOuterBrace: 968,
    rearOuterBrace: 1968,
    purlinLength: 31338,
    purlinOverhang: 1119,
    purlinSpacings: [1400, 1002, 1400, 1002, 1400],
  },
  C: {
    beamLength: 4030,
    beamOverhang: 2015,
    frontPostHeight: 1113,
    frontPostLength: 2613,
    frontBrace: 1570,
    rearBrace: 1823,
    purlinLength: 33546,
    purlinOverhang: 973,
    purlinSpacings: [1400, 1002, 1400],
  },
  D: {
    beamLength: 4030,
    beamOverhang: 488,
    frontPostHeight: 1123,
    rearPostHeight: 1913,
    rearPostHeightLabel: "后柱顶高（±0 起）",
    frontPostLength: 1115,
    rearPostLength: 1964,
    frontBrace: 1639,
    rearBrace: 1739,
    purlinLength: 33546,
    purlinOverhang: 923,
    purlinSpacings: [1400, 1002, 1400],
  },
  E: {
    beamLength: 4030,
    beamOverhang: 881,
    frontPostHeight: 881,
    rearPostHeight: 1429.5,
    rearPostHeightLabel: "后柱顶高（±0 起）",
    frontPostLength: 1181,
    rearPostLength: 1922,
    frontBrace: 1078,
    rearBrace: 1109,
    frontOuterBrace: 784,
    rearOuterBrace: 1290,
    purlinLength: 16236,
    purlinOverhang: 1018,
    purlinSpacings: [1400, 1002, 1400],
  },
};
