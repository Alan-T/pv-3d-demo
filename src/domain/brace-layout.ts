import { BRACE_JOINT, needsSplitBraceConnector } from './specs/brace-connector-spec.ts';

export interface FramePoint { x: number; y: number }
interface ConnectionOptions extends FramePoint {
  side: number; postWidth: number; outer: boolean | number; split?: boolean;
  boltOffset?: number; singleBack?: number; rise?: number;
}

/** 二维 112 双立柱的连接孔布局；尺寸和坐标均为 mm，不依赖页面状态。 */
export function braceConnection({
  x, y, side, postWidth, outer, split = needsSplitBraceConnector(outer, postWidth),
  boltOffset = BRACE_JOINT.boltU, singleBack = BRACE_JOINT.singleBack, rise = BRACE_JOINT.rise,
}: ConnectionOptions) {
  // 分装时保持两块单面板背边不重叠，宽柱继续沿用各自柱边到孔心 50 mm 的布置。
  const plateShift = split ? Math.max(singleBack, postWidth / 2 - 50)
    : outer ? 0 : Math.max(0, Math.ceil((postWidth - 120) / 20)) * 10;
  const offset = boltOffset + plateShift;
  return {
    xc: x, yc: y, side, offset,
    plateShift, split,
    Q: { x: x + side * offset, y: y + rise },
    Qo: outer ? { x: x - side * offset, y: y + rise } : null,
  };
}

/** 两端孔心各外伸 edge；保留几何精度，显示/出料时再四舍五入。 */
export function braceMember(Q: FramePoint, T: FramePoint, edge: number, lowerWebOffset = 0) {
  const projectedLength = Math.hypot(T.x - Q.x, T.y - Q.y);
  if (projectedLength <= 0) throw new RangeError('斜撑上下安装孔不能重合');
  const holeLength = Math.hypot(projectedLength, lowerWebOffset);
  const ax = (T.x - Q.x) / projectedLength, ay = (T.y - Q.y) / projectedLength;
  const projectedEdge = edge * (projectedLength / holeLength);
  const E = { x: Q.x - ax * projectedEdge, y: Q.y - ay * projectedEdge };
  const end = { x: T.x + ax * projectedEdge, y: T.y + ay * projectedEdge };
  return { Q, T, E, end, ax, ay, eTop: edge, lowerWebOffset, len: holeLength + 2 * edge };
}
