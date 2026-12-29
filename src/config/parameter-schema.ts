import type { ParameterFieldConfig } from '../domain/design-types.ts';
import { PEDESTAL_SPECS, PILE_FOUNDATION_TYPES, PURLIN_CLIP_SPECS, PURLIN_CONNECTOR_SPECS, ROOF_TYPES } from './catalogs.ts';
import { FIX, MODULE_MOUNTING, PURLIN_CUT_RULES, SOLVE_RULES } from './engineering-rules.ts';

export const TIE_TYPE_FIELDS = [
  { key: 'braceTieEnabled', label: '斜撑拉杆', type: 'bool' },
  { key: 'postTieEnabled', label: '立柱拉杆', type: 'bool' },
  { key: 'beamTieEnabled', label: '斜梁拉杆', type: 'bool' },
] as const;

// 面板里放常用的几个；其余蓝字参数在尺寸标注上点击修改，取值范围在 EXTRA_LIMITS
export const PARAMETER_FIELDS: ParameterFieldConfig[] = [
  { key: 'purlinClip', label: '檩托规格', type: 'select',
    options: PURLIN_CLIP_SPECS,
    hint: '立边高 × 底边宽 × 厚度 × 长度（mm）' },
  { key: 'purlinTies', label: '檩条拉杆布置', type: 'select', options: [['none', '无'], ['all', '全部跨'], ['inner', '剔除首末跨'], ['custom', '自定义']],
    hint: `每跨中间一套，贯通所有檩条，两端各伸出 ${FIX.purlinTieEdge} mm；自定义可逐跨勾选` },
  { key: 'braceTies', label: '斜撑拉杆', type: 'select', options: [['none', '无'], ['ends', '首末跨'], ['all', '全部跨'], ['custom', '自定义']],
    hint: '每个选中跨的前后斜撑各安装一根拉杆。自定义时从西向东逐跨选择方向，高端靠近斜梁，低端靠近立柱。' },
  { key: 'beamTies', label: '斜梁拉杆', type: 'select', options: [['none', '无'], ['ends', '首末跨'], ['all', '全部跨'], ['custom', '自定义']],
    hint: `每跨两根圆钢交叉布置，穿过斜梁下部腹板，距梁端各 ${FIX.beamTieInset} mm。每端依次安装扇形垫片、大平垫、弹垫和两颗 M10 螺母。` },
  { key: 'pileFoundationType', label: '桩基础类型', type: 'select', options: PILE_FOUNDATION_TYPES },
  { key: 'pedestalPlate', label: '底板', type: 'select', options: Object.values(PEDESTAL_SPECS.plate),
    hint: '长 * 宽 * 厚（mm）。板厚从立柱净长中扣除。', showWhen: { key: 'pileFoundationType', values: ['c'] } },
  { key: 'pilePostSegmented', label: '桩柱是否分段', type: 'bool',
    showWhen: { key: 'pileFoundationType', values: ['a', 'b'] } },
  { key: 'pedestalHeight', label: '水泥台高度', type: 'number', unit: 'mm', min: 1, step: 1,
    hint: '每根立柱下设置独立水泥台，台宽与台高相同。调整台高只改变台底位置，不改变立柱长度。',
    showWhen: { key: 'pileFoundationType', values: ['c'] } },
  { key: 'tilt',   label: '组件倾角',        unit: '°',  min: 5,    max: 60,   step: 0.5 },
  { key: 'roofType', label: '屋面形式', type: 'select', options: ROOF_TYPES,
    hint: '人字顶两坡共用倾角、组件排数和构件规格，组件排数按单坡填写。南北坡度按绝对值从左向右下坡。' },
  { key: 'innerPostSpacing', label: '内侧立柱间距', type: 'number', unit: 'mm', min: 1, step: 1,
    hint: `两坡靠近屋脊的立柱中心水平间距，所有排布共用。首次启用按 ${SOLVE_RULES.targetRidgeGap} mm 屋脊间隙反算，后续保留输入值。`,
    showWhen: { key: 'roofType', values: [1] } },
  { key: 'span',   label: '前后立柱间距',    unit: 'mm', min: 2000, max: 4500, step: 50 },
  { key: 'h0',     label: '组件前沿离地高度', unit: 'mm', min: 300,  max: 1500, step: 10 },
  { keys: ['modL', 'modW', 'modT'], label: '组件尺寸', type: 'size', unit: 'mm',
    hint: `长（沿坡）× 宽（东西向）× 厚；沿坡间隙 ${FIX.modGap} mm，东西向间隙 ${FIX.modGapEW} mm` },
  { key: 'modPower', label: '组件功率', type: 'number', unit: 'Wp', min: 1, step: 1 },
  { key: 'modWeight', label: '组件重量', type: 'number', unit: 'kg', min: 0.1, step: 0.1 },
  { key: 'fix',   label: '固定方式',        type: 'select', options: [['bolt', '螺栓固定'], ['clamp', '压块']],
    hint: `使用安装孔时配 M${MODULE_MOUNTING.installationBolt.diameter}×${MODULE_MOUNTING.installationBolt.length} 螺栓，檩条两端各伸出组件 ${FIX.purlinExt.bolt} mm。使用压块时，组件缝装中压块，两端装边压块，内六角螺栓按组件厚度选型，檩条两端各伸出 ${FIX.purlinExt.clamp} mm。` },
  { key: 'serratedWasher', label: '包含锯齿垫圈', type: 'bool', showWhen: { key: 'fix', values: ['bolt'] },
    hint: '每块组件右上角的螺栓头下使用锯齿垫圈，其余三个角使用普通平垫。螺母侧均使用大平垫和弹垫。' },
  { key: 'clampL', label: '压块长度', type: 'select', unit: 'mm', showWhen: { key: 'fix', values: ['clamp'] },
    numericOptions: 'clampLengths' },
  { key: 'purlinCutMode', label: '分段方式', type: 'select', options: [['auto', '自动'], ['custom', '自定义']],
    hint: `DDP 取 ${PURLIN_CUT_RULES.maxLength.ddp} mm。其他交易方式按「其他大件」表面处理计算，含 HDG 取 ${PURLIN_CUT_RULES.maxLength.hdg} mm，其余取 ${PURLIN_CUT_RULES.maxLength.other} mm。` },
  { key: 'purlinConnector', label: '檩条连接件', type: 'select',
    options: PURLIN_CONNECTOR_SPECS,
    hint: '手动选择 U 型连接件规格（高度*翼缘宽*板厚*长度），不随檩条截面自动切换' },
  { key: 'rows', label: '组件排数（沿坡）', type: 'select', unit: '排', numericOptions: [2, 3] },
  { key: 'outer',  label: '外斜撑',          type: 'bool', hint: '立柱外侧再加一根斜撑，撑住斜梁悬挑段（与内斜撑共用连接板）' },
  ...TIE_TYPE_FIELDS,
  { key: 'cols',   label: '组件列数', unit: '列', min: 1,  max: 60,   step: 1,
    hint: `榀数由列数算出：檩条两端悬挑不超过首末跨榀距 ${SOLVE_RULES.ew.maxEndOverhangRatio} 倍的最少榀数` },
  { key: 'pitch',  label: '中间跨榀距',      unit: 'mm', min: 2000, max: 4500, step: 100 },
  { key: 'pitchEnd', label: '首末跨榀距',    unit: 'mm', min: 1500, max: 4500, step: 100,
    hint: '第 1–2 榀、倒数第 2–1 榀之间的距离' },
  { key: 'slopeNS',  label: '地面南北坡度',    unit: '%',  min: -60,  max: 60,   step: 0.01,
    hint: '人字顶按坡度绝对值从左向右下坡。单坡正值表示北高南低，单立柱以柱脚处地面为 ±0，南北坡度不改变柱长。双立柱以前柱处地面为 ±0。勾选“只考虑顺坡安装”时，后柱埋深从输入坡面与水平基线的较低处起算。未勾选时，按正反两个坡向中较低的地面起算。' },
  { key: 'alongSlope', label: '只考虑顺坡安装', type: 'bool' },
  { key: 'slopeEW', label: '地面东西坡度',  unit: '%',  min: -10,  max: 10,   step: 0.01,
    hint: '正 = 东高西低，负 = 东低西高。各榀立柱竖直、跟着地面抬高，檩条顺坡；榀距、阵列宽、檩条长都是沿檩条量的长度，水平距离 = 长度 ÷ √(1 + 坡度²)' },
];
export const EXTRA_LIMITS: Record<string, [number, number]> = {
  braceHF: [100, 800], braceHR: [100, 1200], braceTopF: [600, 5000], braceTopR: [600, 5000],
  braceOutF: [100, 3000], braceOutR: [100, 3000],
  embed: [800, 3000], modL: [1600, 2600], modW: [900, 1400], hole: [600, 2400],
};
export const SINGLE_POST_BRACE_TOP_LIMITS = [100, 3000] as const;

export const DISPLAY_DEFAULTS = { dims: true, buried: true, modules: true, bolts: true, drawingColors: true, braceTies: true, postTies: true, beamTies: true, purlinTies: true, shadows: true };
