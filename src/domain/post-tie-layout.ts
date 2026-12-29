import { FIX, MOUNT_HOLE_RADIUS, TIE_RULES } from '../config/engineering-rules.ts';
import type { MemberHole, ModelParameters } from './design-types.ts';
import type { Solution, EWLayout } from './solve.ts';
import { enabledTieSpans } from './tie-spans.ts';

// 立柱拉杆计算，尺寸单位 mm。对应二维 TopView.vue 的 calculateXY / postBraceFL / postBraceBL。
// 当前支架为直埋 C 型立柱，抱箍孔距为 0。
export function postTieHeights({ postLength, embed, strutHeight, slopeHeight = 0 }: {
  postLength: number; embed: number; strutHeight: number; slopeHeight?: number;
}) {
  const { strutClearance, minTopOffset, maxTopOffset, targetTopOffset, holeRiseStep } = TIE_RULES.postTie;
  const available = postLength - embed - strutHeight - slopeHeight - strutClearance;
  const candidates = [];
  if (available < minTopOffset + holeRiseStep) return { topOffset: available, holeRise: 0 };
  for (let rise = holeRiseStep; rise <= available - minTopOffset; rise += holeRiseStep) {
    const offset = available - rise;
    if (offset >= minTopOffset && offset <= maxTopOffset) candidates.push({ topOffset: offset, holeRise: rise });
  }
  if (!candidates.length) {
    const rise = Math.round((available - maxTopOffset) / holeRiseStep) * holeRiseStep;
    return { topOffset: available - rise, holeRise: rise };
  }
  return candidates.reduce((best, next) =>
    Math.abs(next.topOffset - targetTopOffset) < Math.abs(best.topOffset - targetTopOffset) ? next : best);
}

// 每一排、每一跨单独比较一对拉杆。边界±100mm包含在可共用平地料长的范围内。
export function postTieLengths(span: number, holeRise: number, slope: number) {
  const { lengthStep, levelLengthTolerance } = TIE_RULES.postTie;
  const roundLength = (distance: number) => Math.round(distance / lengthStep) * lengthStep + 2 * FIX.postTieEdge;
  const levelLength = roundLength(Math.hypot(span, holeRise));
  const horizontalSpan = span / Math.hypot(1, slope);
  const actualLengths = [1, -1].map(direction =>
    roundLength(Math.hypot(horizontalSpan, direction * holeRise + span * slope)));
  const useLevelLength = actualLengths.every(length => Math.abs(length - levelLength) <= levelLengthTolerance);
  return { levelLength, actualLengths, useLevelLength,
    lengths: useLevelLength ? [levelLength, levelLength] : actualLengths };
}

export function calculatePostTies(parameters: ModelParameters, solution: Solution, layout: EWLayout) {
  const { zs: frameZPositions, ew } = layout;
  const rows = solution.singlePost ? [false] : [false, true];
  return rows.map(rear => {
    const key = rear ? 'R' : 'F';
    const x = rear ? solution.xr : solution.xf;
    const post = rear ? solution.sections.postR : solution.sections.postF;
    const tie = solution.sections.postTie;
    const mount = (frame: number, elevation: number, side: number) => ({
      frame, elevation, x: x + side * post.d / 2, nutX: x + side * (post.d / 2 - post.t),
      y: elevation + frameZPositions[frame] * ew.sa, z: frameZPositions[frame] * ew.ca,
    });
    const ground = rear ? solution.gR : solution.gF;
    const postTop = rear ? solution.topR : solution.topF;
    const total = postTop - (rear ? solution.botR : solution.botF);
    // 人字顶只在柱脚补地面高差。先消去该段再取整，避免两坡上部拉杆孔因下料取整错位。
    const heights = postTieHeights({
      postLength: Math.round(solution.roof ? total + ground : total), embed: solution.pedestal ? 0 : parameters.embed,
      // 水泥台桩钢柱从底板顶面起算，斜撑标高也换算到同一基准。
      strutHeight: (rear ? parameters.braceHR : parameters.braceHF) - (solution.pedestal?.plateThickness ?? 0),
      slopeHeight: !solution.roof && rear && !parameters.alongSlope ? Math.abs(ground) : 0,
    });
    const top = postTop - heights.topOffset;
    const bottom = top - heights.holeRise;
    const { minEdgeClearance } = TIE_RULES.postTie;
    const valid = heights.topOffset >= minEdgeClearance && bottom >= ground + minEdgeClearance;
    const mode = parameters.postTieEnabled ? parameters[`postTie${key}`] : 'none';
    const enabled = enabledTieSpans(mode, parameters[`postTieSpans${key}`], frameZPositions.length - 1);
    const rods = [];
    for (let bay = 0; bay < enabled.length; bay++) {
      if (!enabled[bay] || !valid) continue;
      const span = frameZPositions[bay + 1] - frameZPositions[bay];
      // 二维的坡高采用 span × slope，而三维榀位采用 span × sin(atan(slope))。
      // 下料长度保留二维公式；安装孔使用实际榀位，取整余量在两端平分。
      const selectedLengths = postTieLengths(span, heights.holeRise, ew.i);
      for (const direction of heights.holeRise === 0 ? [1] : [1, -1]) {
        const y1 = direction === 1 ? bottom : top;
        const y2 = direction === 1 ? top : bottom;
        const index = direction === 1 ? 0 : 1;
        const length = selectedLengths.lengths[index];
        const start = mount(bay, y1, direction), end = mount(bay + 1, y2, direction);
        // 直接用跨距求差，避免离原点越远，同规格拉杆的孔距尾数越不一致。
        const holeDistance = Math.hypot(y2 - y1 + span * ew.sa, span * ew.ca);
        const edge = (length - holeDistance) / 2;
        const holes: MemberHole[] = [edge, length - edge].map(along => ({
          face: tie.type === 'L' ? 'legX' : 'web', along, radius: MOUNT_HOLE_RADIUS[12],
        }));
        rods.push({ bay, direction, length, start, end, holeDistance, edge, holes,
          actualLength: selectedLengths.actualLengths[index], levelLength: selectedLengths.levelLength,
          useLevelLength: selectedLengths.useLevelLength,
        });
      }
    }
    return { rear, x, ...heights, top, bottom, valid, enabled, rods, stack: post.t + tie.t };
  });
}

export type PostTieRow = ReturnType<typeof calculatePostTies>[number];
