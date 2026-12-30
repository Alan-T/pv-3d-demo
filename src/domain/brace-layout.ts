import { FIX, MOUNT_HOLE_RADIUS } from '../config/engineering-rules.ts';
import type { MemberHole, MemberSections } from './design-types.ts';
import { BRACE_JOINT, needsSplitBraceConnector } from './specs/brace-connector-spec.ts';

export interface FramePoint { x: number; y: number }
interface ConnectionOptions extends FramePoint {
  side: number; postWidth: number; paired: boolean; singlePost?: boolean; split?: boolean;
  boltOffset?: number; singleBack?: number; rise?: number;
}

/** 单柱两侧斜撑和双柱内外斜撑共用同一套连接板孔位，尺寸和坐标均为 mm。 */
export function braceConnection({
  x, y, side, postWidth, paired, singlePost = false, split = needsSplitBraceConnector(paired, postWidth),
  boltOffset = BRACE_JOINT.boltU, singleBack = BRACE_JOINT.singleBack, rise = BRACE_JOINT.rise,
}: ConnectionOptions) {
  // 分装时保持两块单面板背边不重叠，宽柱继续沿用各自柱边到孔心 50 mm 的布置。
  const plateShift = split ? Math.max(singleBack, postWidth / 2 - 50)
    : paired ? 0 : Math.max(0, Math.ceil((postWidth - 120) / 20)) * 10;
  const offset = boltOffset + plateShift;
  return {
    xc: x, yc: y, side, offset,
    plateShift, split, singlePost,
    Q: { x: x + side * offset, y: y + rise },
    Qo: paired ? { x: x - side * offset, y: y + rise } : null,
  };
}

/** 分段时下孔贴钢桩。轴向端距沿真实斜撑量取，详图和模型共用投影后的端点。 */
export function braceMember(
  Q: FramePoint, T: FramePoint & { along: number }, section: MemberSections['braceF'],
  beamThickness: number, lowerWebOffset = 0, roundPost = false,
) {
  const edge = roundPost ? FIX.screwPile.braceEdge : FIX.braceEdge;
  const projectedLength = Math.hypot(T.x - Q.x, T.y - Q.y);
  if (projectedLength <= 0) throw new RangeError('斜撑上下安装孔不能重合');
  const holeLength = Math.hypot(projectedLength, lowerWebOffset);
  const ax = (T.x - Q.x) / projectedLength, ay = (T.y - Q.y) / projectedLength;
  const projectedEdge = edge * (projectedLength / holeLength);
  const dz = edge * lowerWebOffset / holeLength;
  const E = { x: Q.x - ax * projectedEdge, y: Q.y - ay * projectedEdge, dz: lowerWebOffset + dz };
  const end = { x: T.x + ax * projectedEdge, y: T.y + ay * projectedEdge, dz: -dz };
  const len = holeLength + 2 * edge;
  // Deal3 的抱箍斜撑按榀面投影下料。模型仍用两安装面间的三维实长以对准孔位。
  const cutLength = roundPost ? projectedLength + 2 * edge : len;
  const holes: MemberHole[] = [edge, len - edge].map(along => ({ face: 'web', along, radius: MOUNT_HOLE_RADIUS[12] }));
  const upper = { ...T, dz: -section.t, stack: section.t + beamThickness };
  return { section, Q, T: upper, E, end, ax, ay, edge, holes, len, cutLength };
}
