import type { MemberSections, ModelParameters } from './design-types.ts';
import { BRACE_JOINT, needsSplitBraceConnector } from './specs/brace-connector-spec.ts';
import { braceConnection, braceMember, type FramePoint } from './brace-layout.ts';
import { cutPurlin } from './purlin-cut.ts';
import { FIX, SOLVE_RULES } from '../config/engineering-rules.ts';
import { solvePostSplices } from './pile-post-splice.ts';

const DEGREES_TO_RADIANS = Math.PI / 180;

/** 框架截面坐标以组件下沿的水平投影为 x 原点，以前柱地面为 y=0，长度为 mm。 */
function solveBeamAndPosts(parameters: ModelParameters, sections: Pick<MemberSections, 'beam' | 'purlin'>) {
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
  const frontPostX = frontPostToModuleEdge * cosTilt + moduleBottomOffset * sinTilt;
  const rearPostX = frontPostX + span;
  const frontHoleHeight = parameters.h0 + frontPostToModuleEdge * sinTilt - moduleBottomOffset * cosTilt;
  const rearHoleHeight = frontHoleHeight + span * sinTilt / cosTilt;
  const frontPostTop = frontHoleHeight + FIX.postTopHole;
  const rearPostTop = rearHoleHeight + FIX.postTopHole;

  // 顺坡安装以平地作为另一侧基线，双向安装以反向坡作为另一侧基线。
  const slopeNS = parameters.singlePost ? 0 : parameters.slopeNS / 100;
  const groundHeightAt = (x: number) => slopeNS * (x - frontPostX);
  const rearGroundHeight = groundHeightAt(rearPostX);
  const oppositeRearGround = parameters.alongSlope ? 0 : -rearGroundHeight;
  const embedLevelR = Math.min(rearGroundHeight, oppositeRearGround);
  const pileGradeR = Math.max(rearGroundHeight, oppositeRearGround);
  const frontPostBottom = -parameters.embed, rearPostBottom = embedLevelR - parameters.embed;
  const along = (distanceFromBeamStart: number) => ({
    x: frontPostX + (distanceFromBeamStart - overhang) * cosTilt,
    y: frontHoleHeight + (distanceFromBeamStart - overhang) * sinTilt,
  });
  return {
    singlePost: parameters.singlePost, firstHoleOffset, c: cosTilt, s: sinTilt, beamLen: beamLength, ovh: overhang, extLow: lowerExtension,
    hBeamTop: beamTopOffset, hModBot: moduleBottomOffset, xf: frontPostX, xr: rearPostX,
    nodeF: frontHoleHeight, nodeR: rearHoleHeight, topF: frontPostTop, topR: rearPostTop,
    holeF: frontHoleHeight, holeR: rearHoleHeight, botF: frontPostBottom, botR: rearPostBottom,
    along, sp: slopeNS, gy: groundHeightAt, gR: rearGroundHeight, embedLevelR, pileGradeR,
  };
}

/** 模型与排布材料表按实际安装面选板，分段不可用时二者一同回到连续柱。 */
export function solveBraceMount(parameters: ModelParameters, sections: Pick<MemberSections, 'beam' | 'purlin' | 'postF' | 'postR' | 'pileF' | 'pileR'>,
  frame = solveBeamAndPosts(parameters, sections), warnings: string[] = []) {
  const postSplices = solvePostSplices(parameters, sections, frame, warnings);
  const frontWidth = postSplices?.front.pileSection.d ?? sections.postF.d;
  const rearWidth = parameters.singlePost ? frontWidth : postSplices?.rear.pileSection.d ?? sections.postR.d;
  const split = needsSplitBraceConnector(parameters.singlePost || !!parameters.outer, frontWidth, rearWidth);
  return { postSplices, frontWidth, rearWidth, split };
}

function solveBraces(parameters: ModelParameters, sections: MemberSections, frame: ReturnType<typeof solveBeamAndPosts>,
  { frontWidth, rearWidth, split, postSplices }: ReturnType<typeof solveBraceMount>, warnings: string[]) {
  const { beamLen: beamLength, xf: frontPostX, xr: rearPostX, along, ovh: overhang } = frame;
  const { braceTopMinSpacing, bracePostClearance } = SOLVE_RULES;
  if (frame.singlePost) {
    // 两根斜撑下孔位于同一柱两侧，前撑向梁低端、后撑向梁高端。
    const connection = braceConnection({ x: frontPostX, y: parameters.braceHF, side: -1, postWidth: frontWidth, paired: true, singlePost: true, split });
    const limit = overhang - bracePostClearance;
    const tF = Math.min(parameters.braceTopF, limit);
    const tR = beamLength - Math.min(parameters.braceTopR, limit);
    if (Math.max(parameters.braceTopF, parameters.braceTopR) > limit) warnings.push('斜撑上孔过于靠近立柱，已移至对应梁端一侧');
    if (split && connection.plateShift + BRACE_JOINT.slotW / 2 > sections.postF.d / 2) {
      warnings.push('斜撑连接板安装孔超出立柱边缘，请调整立柱或桩截面');
    }
    const offset = postSplices?.front.pileWebOffset;
    const braceMembers = [
      braceMember(connection.Q, { ...along(tF), along: tF }, sections.braceF, sections.beam.t, offset),
      braceMember(connection.Qo!, { ...along(tR), along: tR }, sections.braceR, sections.beam.t, offset),
    ];
    return { tF, tR, braceF: braceMembers[0].len, braceR: braceMembers[1].len,
      outer: null, connections: [connection], braceMembers };
  }
  let frontTopOffset = parameters.braceTopF, rearTopOffset = beamLength - parameters.braceTopR;
  if (rearTopOffset - frontTopOffset < braceTopMinSpacing) {
    frontTopOffset = beamLength / 2 - braceTopMinSpacing / 2;
    rearTopOffset = beamLength / 2 + braceTopMinSpacing / 2;
    warnings.push('立柱间距太小：两根斜撑的上节点会重叠，暂时移到斜梁中部');
  }
  const connector = { paired: !!parameters.outer, split };
  const connections = [
    braceConnection({ ...connector, x: frontPostX, y: parameters.braceHF, side: 1, postWidth: frontWidth }),
    braceConnection({ ...connector, x: rearPostX, y: parameters.braceHR, side: -1, postWidth: rearWidth }),
  ];
  for (const joint of connections) {
    const front = joint.side > 0;
    // 共享的正面螺栓也须穿过内柱，校核较小的内柱腹板。
    const width = front ? sections.postF.d : sections.postR.d;
    if (joint.split && joint.plateShift + BRACE_JOINT.slotW / 2 > width / 2) {
      warnings.push(`${front ? '前' : '后'}立柱截面宽 ${width} mm，共用斜撑连接板分装时 Ø${BRACE_JOINT.slotW} 安装孔超出柱边，请调整立柱截面`);
    }
  }
  const brace = (base: FramePoint, station: number, section: MemberSections['braceF'], offset?: number) =>
    braceMember(base, { ...along(station), along: station }, section, sections.beam.t, offset);
  const braceMembers = [
    brace(connections[0].Q, frontTopOffset, sections.braceF, postSplices?.front.pileWebOffset),
    brace(connections[1].Q, rearTopOffset, sections.braceR, postSplices?.rear.pileWebOffset),
  ];

  // 外斜撑在立柱外侧与内斜撑共用连接板，上端连接到悬挑段。
  let outer = null;
  const frontOuterBase = connections[0].Qo, rearOuterBase = connections[1].Qo;
  if (frontOuterBase && rearOuterBase) {
    if (!sections.braceOF || !sections.braceOR || parameters.braceOutF == null || parameters.braceOutR == null) {
      throw new Error('双立柱启用外斜撑时需要配置前后外斜撑截面和上节点端距');
    }
    const maxEndOffset = overhang - bracePostClearance;
    const frontOffset = Math.min(parameters.braceOutF, maxEndOffset);
    const rearOffset = beamLength - Math.min(parameters.braceOutR, maxEndOffset);
    if (parameters.braceOutF > maxEndOffset || parameters.braceOutR > maxEndOffset) {
      warnings.push('外斜撑上节点要落在立柱外侧的斜梁悬挑段上，已临时压回悬挑段');
    }
    const members = [
      brace(frontOuterBase, frontOffset, sections.braceOF, postSplices?.front.pileWebOffset),
      brace(rearOuterBase, rearOffset, sections.braceOR, postSplices?.rear.pileWebOffset),
    ];
    outer = {
      toF: frontOffset, toR: rearOffset,
      members, braceOF: members[0].len, braceOR: members[1].len,
    };
  }

  return {
    tF: frontTopOffset, tR: rearTopOffset,
    braceF: braceMembers[0].len, braceR: braceMembers[1].len, outer, connections, braceMembers,
  };
}

export function solve(parameters: ModelParameters, sections: MemberSections) {
  const frame = solveBeamAndPosts(parameters, sections);
  const { firstHoleOffset } = frame;
  const warnings: string[] = [];
  if (frame.ovh < SOLVE_RULES.warnings.minBeamOverhang) warnings.push(`立柱间距太大：斜梁两端悬挑只剩 ${Math.round(frame.ovh)}`);
  if (!frame.singlePost && !parameters.outer && frame.ovh > SOLVE_RULES.warnings.suggestOuterBraceOverhang) warnings.push(`斜梁两端悬挑 ${Math.round(frame.ovh)}，比较长，建议加外斜撑或加大立柱间距`);
  const mount = solveBraceMount(parameters, sections, frame, warnings);
  const { postSplices } = mount;
  const braces = solveBraces(parameters, sections, frame, mount, warnings);
  const lenF = postSplices?.front.postLength ?? frame.topF - frame.botF;
  const lenR = postSplices?.rear.postLength ?? frame.topR - frame.botR;

  const modStarts = Array.from({ length: parameters.rows }, (_, row) => -frame.extLow + row * (parameters.modL + FIX.modGap));
  const purlins = modStarts.flatMap(start => [start + firstHoleOffset, start + firstHoleOffset + parameters.hole]);
  const halfFlange = sections.purlin.f / 2;
  if (purlins[0] - halfFlange < 0 || purlins[purlins.length - 1] + halfFlange > frame.beamLen) {
    warnings.push(`檩条（按组件安装孔距 ${parameters.hole} 布置）超出了斜梁端部`);
  }
  const clearEdge = parameters.h0 - frame.gy(0);
  const clearBraceR = (frame.singlePost ? parameters.braceHF : parameters.braceHR) - frame.gR;
  if (!frame.singlePost && clearBraceR < SOLVE_RULES.warnings.minRearBraceGroundClearance) warnings.push(`后斜撑下端离地只有 ${Math.round(clearBraceR)}`);
  if (clearEdge < SOLVE_RULES.warnings.minModuleEdgeGroundClearance) warnings.push(`组件前沿实际离地只有 ${Math.round(clearEdge)}`);

  const postWebZ = sections.postF.f / 2;
  const concretePile = parameters.pileFoundationType === 'a';
  return { sections, ...frame, ...braces, postWebZ, postSplices, concretePile, lenF, lenR, modStarts, purlins, clearEdge, clearBraceR, warn: warnings };
}

export function getPurlinDimensions({ cols, modW, fix }: Pick<ModelParameters, 'cols' | 'modW' | 'fix'>) {
  const pitchEW = modW + FIX.modGapEW;
  const arrW = cols * pitchEW - FIX.modGapEW;
  const purlinExt = FIX.purlinExt[fix];
  return { pitchEW, arrW, purlinExt, purlinLen: arrW + 2 * purlinExt };
}

// 逐榀增加支撑，直到两端悬挑满足要求。只有一跨时，首末跨是同一跨。
function placeFrames(purlinLen: number, flange: number, pitchEnd: number, pitch: number, warnings: string[]) {
  function spanOf(frames: number) {
    if (frames === 1) return 0;
    if (frames === 2) return pitchEnd;
    return 2 * pitchEnd + (frames - 3) * pitch;
  }
  const maxEndOverhang = SOLVE_RULES.ew.maxEndOverhangRatio * pitchEnd;
  let frames = 1;
  while ((purlinLen - spanOf(frames)) / 2 > maxEndOverhang) frames++;
  if (frames > 1 && spanOf(frames) > purlinLen - flange) {
    frames--;
    warnings.push(`组件列数太少：檩条两端悬挑 ${Math.round((purlinLen - spanOf(frames)) / 2)}，再加一榀又放不下`);
  }
  const bays = Array.from({ length: frames - 1 }, (_, i) => i === 0 || i === frames - 2 ? pitchEnd : pitch);
  const spanEW = spanOf(frames);
  const frameZPositions = [-spanEW / 2];
  for (const bayLength of bays) frameZPositions.push(frameZPositions[frameZPositions.length - 1] + bayLength);
  return { frames, bays, spanEW, zs: frameZPositions };
}

// 檩条-组件节点优先取最东一跨中离榀位最远的一道组件缝。只有一列时取阵列东边。
function selectModuleGap(cols: number, arrW: number, pitchEW: number, frameZPositions: number[]) {
  const gaps = [];
  for (let column = 1; column < cols; column++) gaps.push(-arrW / 2 + column * pitchEW - FIX.modGapEW / 2);
  const eastFrame = frameZPositions[frameZPositions.length - 1], westFrame = frameZPositions[frameZPositions.length - 2] ?? -Infinity;
  const inBay = gaps.filter(gap => gap > westFrame && gap < eastFrame);
  let selected = arrW / 2 + FIX.modGapEW / 2;
  let bestClearance = -Infinity;
  for (const gap of inBay.length ? inBay : gaps) {
    const clearance = Math.min(...frameZPositions.map(z => Math.abs(gap - z)));
    if (clearance > bestClearance) {
      bestClearance = clearance;
      selected = gap;
    }
  }
  return selected;
}

export function layoutEW(parameters: ModelParameters, sections: MemberSections) {
  const dimensions = getPurlinDimensions(parameters);
  const { purlinLen, arrW, pitchEW } = dimensions;
  const warnings: string[] = [];
  const frames = placeFrames(purlinLen, sections.purlin.f, parameters.pitchEnd, parameters.pitch, warnings);
  const gapZ = selectModuleGap(parameters.cols, arrW, pitchEW, frames.zs);
  // 东西坡度：上面东西向的 z 都是沿檩条（沿坡）量的，榀距 = 两榀之间的檩条长度。
  // 换成世界坐标时沿坡 z 处水平位置 z·cos、抬高 z·sin（阵列中心不动），见 ewMatrix
  const slopeEW = (parameters.slopeEW || 0) / 100;
  const cosSlope = 1 / Math.hypot(1, slopeEW);
  const ew = { i: slopeEW, ca: cosSlope, sa: slopeEW * cosSlope };
  const cuts = cutPurlin(parameters, purlinLen, frames.zs, arrW);
  if (!cuts.valid) {
    warnings.push(cuts.error ? `檩条自定义分段无效，暂显示通长檩条。${cuts.error}` : `按当前 ${parameters.maxPurlin} mm 上限无法自动分段，暂显示通长檩条。请调整榀距。`);
  }
  return { ...dimensions, ...frames, cols: parameters.cols, gapZ, ew, cuts, warn: warnings };
}

/**
 * 南北框架截面的求解结果。x 为南向北的水平距离，y 为相对前柱地面的标高（mm）。
 * along(t) 将从斜梁下端量取的轴向距离（mm）转换为截面坐标。c/s 为倾角的余弦/正弦，sp 为地面坡比。
 */
export type Solution = ReturnType<typeof solve>;
/**
 * 东西布置以阵列中心为原点。zs、gapZ、spanEW 和切割坐标均为沿檩条的距离（mm）。
 * ew.i 为坡比，沿坡距离乘 ew.ca 得水平距离，乘 ew.sa 得世界坐标的高度差。
 */
export type EWLayout = ReturnType<typeof layoutEW>;
