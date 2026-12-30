import { FIX, MOUNT_HOLE_RADIUS, TIE_RULES } from '../config/engineering-rules.ts';
import type { MemberHole, ModelParameters } from './design-types.ts';
import type { Solution, EWLayout } from './solve.ts';
import { enabledTieSpans } from './tie-spans.ts';

// 立柱拉杆计算，尺寸单位 mm。对应二维 TopView.vue 的 calculateXY / postBraceFL / postBraceBL。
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
export function postTieLengths(span: number, holeRise: number, slope: number, hoopPitch = 0) {
  const { lengthStep, levelLengthTolerance, roundRodEndAllowance } = TIE_RULES.postTie;
  // 抱箍两侧各扣半个孔距，坡高仍按完整榀距计算。
  const edge = hoopPitch ? roundRodEndAllowance : FIX.postTieEdge;
  const roundLength = (distance: number) => Math.round(distance / lengthStep) * lengthStep + 2 * edge;
  const levelLength = roundLength(Math.hypot(span - hoopPitch, holeRise));
  const horizontalSpan = (span - hoopPitch) / Math.hypot(1, slope);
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
    const pile = solution.screwPiles?.[rear ? 1 : 0];
    const hoop = pile ? { ...pile.hoop, diameter: pile.postSection.d } : null;
    const pitch = hoop?.pitch ?? 0;
    // 每个杆端使用一套独立抱箍和一个角钢连接件，另一只耳仅锁紧。
    const hoops: { frame: number; y: number; z: number; east: boolean; side: number; nutX: number }[] = [];
    const mount = (frame: number, elevation: number, side: number, east: boolean) => {
      const y = elevation + frameZPositions[frame] * ew.sa, z = frameZPositions[frame] * ew.ca;
      if (!hoop) return { frame, elevation, x: x + side * post.d / 2, nutX: x + side * (post.d / 2 - post.t), y, z };
      // B 片朝向拉杆，角钢贴 B 片外侧，两颗螺栓的螺母均在 A 片侧。
      const nutX = x - side * hoop.faceA;
      hoops.push({ frame, y, z, east, side, nutX });
      return {
        frame, elevation, x: x + side * (hoop.faceB + hoop.tieAngle.rodOffset), nutX,
        y, z: z + (east ? pitch : -pitch) / 2,
      };
    };
    const ground = rear ? solution.gR : solution.gF;
    const postTop = rear ? solution.topR : solution.topF;
    const total = postTop - (pile?.postBottom ?? (rear ? solution.botR : solution.botF));
    // 圆管柱长包含插入段，换算到地面时扣除桩外露长度。
    const embed = pile ? parameters.embed - pile.length + pile.insert : solution.pedestal ? 0 : parameters.embed;
    // 人字顶只在柱脚补地面高差。先消去该段再取整，避免两坡上部拉杆孔因下料取整错位。
    const heights = postTieHeights({
      postLength: Math.round(solution.roof ? total + ground : total), embed,
      // 水泥台桩钢柱从底板顶面起算，斜撑标高也换算到同一基准。
      strutHeight: (rear ? parameters.braceHR : parameters.braceHF) - (solution.pedestal?.plateThickness ?? 0),
      slopeHeight: !solution.roof && rear && !parameters.alongSlope ? Math.abs(ground) : 0,
    });
    const top = postTop - heights.topOffset;
    const bottom = top - heights.holeRise;
    const { minEdgeClearance } = TIE_RULES.postTie;
    const mode = parameters.postTieEnabled ? parameters[`postTie${key}`] : 'none';
    const enabled = enabledTieSpans(mode, parameters[`postTieSpans${key}`], frameZPositions.length - 1);
    // 连续跨整跨交替升降，按抱箍与角钢中较高的一件错开，保持杆件坡度和下料长度。
    const spacing = hoop && enabled.some((on, i) => on && enabled[i + 1]) ? Math.max(hoop.height, hoop.tieAngle.height) : 0;
    const below = bottom - Math.max(ground, pile?.top ?? ground) - minEdgeClearance;
    const above = heights.topOffset - minEdgeClearance;
    const valid = above >= 0 && below >= 0 && above + below >= spacing;
    const lift = Math.min(above, Math.max(spacing / 2, spacing - below));
    const rods = [];
    for (let bay = 0; bay < enabled.length; bay++) {
      if (!enabled[bay] || !valid) continue;
      const span = frameZPositions[bay + 1] - frameZPositions[bay];
      // 二维的坡高采用 span × slope，而三维榀位采用 span × sin(atan(slope))。
      // 下料长度保留二维公式；安装孔使用实际榀位，取整余量在两端平分。
      const selectedLengths = postTieLengths(span, heights.holeRise, ew.i, pitch);
      const shift = spacing && (enabled[bay - 1] || enabled[bay + 1]) ? lift - (bay % 2) * spacing : 0;
      // 低柱退化为一根水平杆，交替使用两侧，防止相邻跨的圆钢端头重叠。
      for (const direction of heights.holeRise === 0 ? [hoop && bay % 2 ? -1 : 1] : [1, -1]) {
        const y1 = (direction === 1 ? bottom : top) + shift;
        const y2 = (direction === 1 ? top : bottom) + shift;
        const index = direction === 1 ? 0 : 1;
        const length = selectedLengths.lengths[index];
        const start = mount(bay, y1, direction, true), end = mount(bay + 1, y2, direction, false);
        // 直接用跨距求差，避免离原点越远，同规格拉杆的孔距尾数越不一致。
        const holeDistance = Math.hypot(y2 - y1 + span * ew.sa, span * ew.ca - pitch);
        const edge = (length - holeDistance) / 2;
        const holes: MemberHole[] = hoop ? [] : [edge, length - edge].map(along => ({
          face: tie.type === 'L' ? 'legX' : 'web', along, radius: MOUNT_HOLE_RADIUS[12],
        }));
        rods.push({ bay, direction, length, start, end, holeDistance, edge, holes,
          actualLength: selectedLengths.actualLengths[index], levelLength: selectedLengths.levelLength,
          useLevelLength: selectedLengths.useLevelLength,
        });
      }
    }
    const stack = tie.type === 'roundBar' ? 0 : post.t + tie.t;
    return { rear, x, ...heights, top, bottom, valid, enabled, rods, stack, hoop, hoops };
  });
}

export type PostTieRow = ReturnType<typeof calculatePostTies>[number];
