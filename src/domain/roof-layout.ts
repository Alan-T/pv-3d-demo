import { FIX, SOLVE_RULES } from '../config/engineering-rules.ts';
import type { MemberSections, ModelParameters, SharedParameters } from './design-types.ts';
import { getPedestalSpec, resolvePedestalHeight } from './concrete-pedestal.ts';

type RoofSections = Pick<MemberSections, 'beam' | 'purlin'>;
export type RoofSide = 'left' | 'right';
const DEGREES_TO_RADIANS = Math.PI / 180;

/** 局部 x 从组件低端向高端，y 相对左坡外柱处地面。两坡共用这组梁柱上部坐标，单位 mm。 */
function beamProfile(parameters: SharedParameters, sections: RoofSections) {
  const tilt = parameters.tilt * DEGREES_TO_RADIANS;
  const cosTilt = Math.cos(tilt), sinTilt = Math.sin(tilt);
  // 安装孔在组件上居中，斜梁取整后的余量平分到两端。
  const purlinSpan = (parameters.rows - 1) * (parameters.modL + FIX.modGap) + parameters.hole;
  const minimumBeamLength = purlinSpan + FIX.beamEndOffsets.low + FIX.beamEndOffsets.high;
  const { beamLengthStep } = SOLVE_RULES;
  const beamLength = Math.ceil(minimumBeamLength / beamLengthStep) * beamLengthStep;
  const endAllowance = (beamLength - minimumBeamLength) / 2;
  // 单柱的支点在斜梁中点，两个方向共用同一柱位和地面基准。
  const span = parameters.singlePost ? 0 : parameters.span;
  const overhang = (beamLength - span / cosTilt) / 2;
  const firstHoleOffset = (parameters.modL - parameters.hole) / 2;
  const lowerExtension = firstHoleOffset - FIX.beamEndOffsets.low - endAllowance;
  const frontPostToModuleEdge = overhang + lowerExtension; // 沿斜梁方向量取
  const beamTopOffset = sections.beam.d / 2;
  const moduleBottomOffset = beamTopOffset + sections.purlin.d;
  // 圆管柱以铰链连接器的轴孔定位。Deal3 先沿梁修正支点，再沿竖向降至柱孔。
  const screw = parameters.pileFoundationType === 'd';
  const hingeDepth = screw ? beamTopOffset + FIX.screwPile.hingeHeight : 0;
  const shift = hingeDepth * sinTilt;
  const frontPostX = (frontPostToModuleEdge + shift) * cosTilt + moduleBottomOffset * sinTilt;
  const rearPostX = frontPostX + span;
  const beamY = parameters.h0 + (frontPostToModuleEdge + shift) * sinTilt - moduleBottomOffset * cosTilt;
  const rise = span * sinTilt / cosTilt;
  const frontHoleHeight = beamY - hingeDepth / cosTilt;
  const rearHoleHeight = frontHoleHeight + rise;
  const end = screw ? FIX.screwPile.postTopHole : FIX.postTopHole;
  const frontPostTop = frontHoleHeight + end;
  const rearPostTop = rearHoleHeight + end;
  const along = (distanceFromBeamStart: number) => ({
    x: frontPostX + (distanceFromBeamStart - overhang - shift) * cosTilt,
    y: beamY + (distanceFromBeamStart - overhang - shift) * sinTilt,
  });
  return {
    singlePost: parameters.singlePost, firstHoleOffset, c: cosTilt, s: sinTilt, beamLen: beamLength, ovh: overhang, extLow: lowerExtension,
    hBeamTop: beamTopOffset, hModBot: moduleBottomOffset, xf: frontPostX, xr: rearPostX,
    nodeF: beamY, nodeR: beamY + rise, topF: frontPostTop, topR: rearPostTop,
    hingeStationOffset: shift - hingeDepth * sinTilt / cosTilt,
    holeF: frontHoleHeight, holeR: rearHoleHeight, along,
  };
}

function spacingForProfile(parameters: SharedParameters, frame: ReturnType<typeof beamProfile>) {
  const { rows, modL, innerPostSpacing } = parameters;
  const moduleEndX = (rows * modL + (rows - 1) * FIX.modGap) * frame.c;
  // 斜梁高端下翼缘比梁轴端点更靠近屋脊，按实际最外缘防止两梁相交。
  const beamEndX = frame.along(frame.beamLen).x + frame.hBeamTop * frame.s;
  // 单立柱 xf、xr 重合，双立柱 xr 为高端内侧立柱。镜像轴在 mirrorX / 2 处。
  const moduleLimit = 2 * (moduleEndX - frame.xr);
  const beamLimit = 2 * (beamEndX - frame.xr);
  const minSpacing = Math.max(1, Math.ceil(moduleLimit), Math.floor(beamLimit) + 1);
  return {
    minSpacing,
    suggestedSpacing: Math.max(minSpacing, Math.round(moduleLimit + SOLVE_RULES.targetRidgeGap)),
    mirrorX: 2 * frame.xr + innerPostSpacing,
    moduleEndX,
    ridgeGap: innerPostSpacing - moduleLimit,
    beamGap: innerPostSpacing - beamLimit,
  };
}

/** 供首次启用人字顶及跨排布校验使用，间隙保留真实值，仅在显示时取整。 */
export function roofSpacing(parameters: SharedParameters, sections: RoofSections) {
  return spacingForProfile(parameters, beamProfile(parameters, sections));
}

/** 与 Deal3 的下料标注一致，镜像侧在左侧整数料长上补高差。几何与孔位仍使用原始浮点值。 */
export function postCutLength(length: number, leftLength = length) {
  const extra = length - leftLength;
  return Math.round(Math.round(leftLength) + extra);
}

export function solveBeamAndPosts(parameters: ModelParameters, sections: RoofSections, side: RoofSide = 'left') {
  const frame = beamProfile(parameters, sections);
  const roof = parameters.roofType === 1 ? { ...spacingForProfile(parameters, frame), side } : null;
  const pedestal = parameters.pileFoundationType === 'c'
    ? { ...getPedestalSpec(parameters.singlePost, parameters.pedestalPlate), height: resolvePedestalHeight(parameters) }
    : null;
  // 人字顶的地面从左外柱连续向右下降，右坡局部坐标方向相反，零标高仍在左外柱。
  const groundOrigin = roof?.side === 'right' ? roof.mirrorX - frame.xf : frame.xf;
  const inputSlope = roof
    ? (side === 'right' ? 1 : -1) * Math.abs(parameters.slopeNS) / 100
    : parameters.singlePost ? 0 : parameters.slopeNS / 100;
  // 水泥台桩按柱底所用的低侧包络放置地面，防止后柱底板和地面错层。标注仍展示输入坡向。
  const screw = parameters.pileFoundationType === 'd';
  const sp = (pedestal || screw) && !roof
    ? Math.min(inputSlope, parameters.alongSlope ? 0 : -inputSlope)
    : inputSlope;
  const gy = (x: number) => sp === 0 || x === groundOrigin ? 0 : sp * (x - groundOrigin);
  const gF = gy(frame.xf), gR = gy(frame.xr);

  // 单坡按原来的双向或顺坡包络取埋深，人字顶每根柱仅使用所在位置的地面标高。
  const oppositeRearGround = roof ? gR : parameters.alongSlope ? 0 : -gR;
  const embedLevelR = Math.min(gR, oppositeRearGround);
  const pileGradeR = Math.max(gR, oppositeRearGround);
  // 螺旋桩底按埋深落地。圆管立柱下端由桩口标高减去插入深度确定。
  const bottomOffset = pedestal?.plateThickness ?? -parameters.embed;
  const botF = gF + bottomOffset + (screw ? parameters.screwLengthF - parameters.screwInsertF : 0);
  const botR = embedLevelR + bottomOffset + (screw ? parameters.screwLengthR - parameters.screwInsertR : 0);
  return {
    ...frame, roof, pedestal, inputSlope, sp, gy, gF, gR, embedLevelR, pileGradeR,
    botF, botR: frame.singlePost ? botF : botR,
  };
}
