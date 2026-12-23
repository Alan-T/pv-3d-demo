import { Matrix4, MathUtils, Vector2 } from 'three';
import { SIDE_BOLT_X, SIDE_STEM_OUTER } from '../../domain/module-mounts.ts';
import { CLAMP_PROFILE, type ClampSpec } from '../../domain/specs/clamp-spec.ts';
import { MM } from './core.ts';
import type { PlateSegmentSpec } from './plate-geometry.ts';

type Point = [number, number];
type Corner = [number, number, number?];
const { teeth: TEETH, mid: MID, side: SIDE } = CLAMP_PROFILE;

/** 从 x0 到 x1 排齿，齿根在 yb、齿尖在 yt。 */
function teeth(x0: number, x1: number, yb: number, yt: number): Point[] {
  const count = Math.max(1, Math.round(Math.abs(x1 - x0) / TEETH.pitch));
  const step = (x1 - x0) / count;
  const pts: Point[] = [];
  for (let i = 0; i < count; i++) {
    pts.push([x0 + step * i, yb], [x0 + step * (i + 0.5), yt]);
  }
  pts.push([x1, yb]);
  return pts;
}

/** 顶点第三分量为圆角半径，切点重合时只保留一个顶点。 */
function fillet(pts: Corner[]) {
  const out: Point[] = [];
  const n = pts.length;
  pts.forEach(([x, y, r], i) => {
    if (!r) return out.push([x, y]);
    const p = new Vector2(x, y);
    const direction = ([px, py]: Corner) => new Vector2(px - x, py - y).normalize();
    const a = direction(pts[(i + n - 1) % n]), b = direction(pts[(i + 1) % n]);
    const half = Math.acos(MathUtils.clamp(a.dot(b), -1, 1)) / 2;
    const d = r / Math.tan(half);
    const center = a.clone().add(b).normalize().multiplyScalar(r / Math.sin(half)).add(p);
    const start = Math.atan2(p.y + a.y * d - center.y, p.x + a.x * d - center.x);
    const end = Math.atan2(p.y + b.y * d - center.y, p.x + b.x * d - center.x);
    const delta = Math.atan2(Math.sin(end - start), Math.cos(end - start));
    for (let k = 0; k <= 4; k++) {
      const angle = start + delta * k / 4;
      out.push([center.x + r * Math.cos(angle), center.y + r * Math.sin(angle)]);
    }
  });
  return out.filter(([x, y], i) => {
    const [px, py] = out[(i + out.length - 1) % out.length];
    return Math.hypot(x - px, y - py) > 1e-6;
  });
}

/** 中压块的槽底平直段止于圆角切点，两侧压翼互为镜像。 */
function midWings(width: number) {
  const g = width / 2, wall = g - MID.wall, tip = g + MID.press;
  const radius = 0.8, join = wall - radius, bottom = -MID.floor - MID.plate;
  const right = fillet([
    [join, -MID.floor], [wall, -MID.floor, radius], [wall, MID.top, 0.6],
    [g + 3, MID.top], [tip, MID.tip, 0.6], [tip, TEETH.h],
    ...teeth(tip - 0.5, g + 1, TEETH.h, 0),
    [g, TEETH.h, 0.4], [g, bottom, 1.5], [join, bottom],
  ]);
  const left = right.map(([x, y]): Point => [-x, y]);
  return { left, right };
}

/** 边压块内侧压翼扣住组件，外侧的倒 T 形脚垫落在檩条上。 */
function sideWings(modT: number, height: number) {
  const padTop = -modT + TEETH.h + SIDE.pad;
  const top = height - modT, bottom = -SIDE.floor - SIDE.plate;
  const foot = SIDE.w - SIDE.foot, stem = SIDE_STEM_OUTER - SIDE.stem;
  const wallRadius = 0.8, footRadius = 0.4;
  const leftJoin = SIDE.wall + wallRadius, rightJoin = foot - footRadius;
  const left = fillet([
    [leftJoin, -SIDE.floor], [SIDE.wall, -SIDE.floor, wallRadius],
    [SIDE.wall, top, 1.2], [-1, top], [-SIDE.press, SIDE.tip, 0.6], [-SIDE.press, TEETH.h],
    ...teeth(-SIDE.press + 0.5, -1, TEETH.h, 0),
    [0, TEETH.h, 0.4], [0, bottom, 1.5], [leftJoin, bottom],
  ]);
  // 30 mm 组件的脚垫与底板在高度上重叠，沿两者合并后的外缘画截面。
  const innerFoot: Corner[] = padTop >= bottom
    ? [[foot, bottom, footRadius]]
    : [[foot, padTop, 0.8], [stem, padTop, 0.6], [stem, bottom, 0.8]];
  const right = fillet([
    [rightJoin, -SIDE.floor], [SIDE_STEM_OUTER, -SIDE.floor, 2], [SIDE_STEM_OUTER, padTop, 0.8],
    [SIDE.w, padTop, 0.8], [SIDE.w, -modT + TEETH.h],
    ...teeth(SIDE.w - 0.4, foot + 0.4, -modT + TEETH.h, -modT),
    [foot, -modT + TEETH.h], ...innerFoot, [rightJoin, bottom],
  ]);
  return { left, right };
}

/** 原点为螺栓头承压面孔心。两翼沿 Z 拉伸，连接两翼的槽底沿 -Y 开孔。 */
export function clampPlates(spec: ClampSpec['mid'] | ClampSpec['edge'], modT: number): PlateSegmentSpec[] {
  const mid = 'width' in spec;
  const { left, right } = mid ? midWings(spec.width) : sideWings(modT, spec.height);
  const { floor, plate } = mid ? MID : SIDE;
  const holeX = mid ? 0 : SIDE_BOLT_X;
  const x0 = left[0][0], x1 = right[0][0], half = spec.length / 2;
  const transform = new Matrix4().makeTranslation(-holeX * MM, floor * MM, -half * MM);
  return [
    { outline: left, thickness: spec.length, transform },
    { outline: right, thickness: spec.length, transform },
    {
      outline: { width: x1 - x0, height: spec.length }, thickness: plate,
      holes: [{ x: holeX - x0, y: half, radius: spec.holeDiameter / 2 }],
      transform: new Matrix4().makeRotationX(Math.PI / 2).setPosition((x0 - holeX) * MM, 0, -half * MM),
    },
  ];
}
