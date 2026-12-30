import { FIX, MOUNT_HOLE_RADIUS, TIE_RULES } from '../config/engineering-rules.ts';
import type { MemberHole, ModelParameters } from './design-types.ts';
import type { EWLayout, Solution } from './solve.ts';

/** Deal3 TopView.structBraceLs：前、后斜撑按各自整毫米料长计算，跨距取沿坡长度。 */
export function braceTieLength(braceLength: number, span: number) {
  const run = Math.round(braceLength) - 2 * FIX.braceTieInset;
  const { lengthStep } = TIE_RULES.braceTie;
  return Math.round(Math.hypot(run, span) / lengthStep) * lengthStep + 2 * FIX.braceTieEdge;
}

/** 同一跨前、后各一根。1 表示西端在斜撑上部，-1 反向，首末跨向中间收拢。 */
export function braceTieDirections(mode: string, selected: number[], count: number) {
  return Array.from({ length: count }, (_, bay) => {
    if (mode === 'custom') {
      const value = selected[bay];
      return value === 1 || value === -1 ? value : 0;
    }
    if (mode === 'all' || (mode === 'ends' && (bay === 0 || bay === count - 1))) {
      return bay < count / 2 ? 1 : -1;
    }
    return 0;
  });
}

export function calculateBraceTies(
  p: ModelParameters, { braceMembers, sections, postWebZ }: Solution, { bays, zs, ew }: EWLayout,
) {
  const mode = p.singlePost && p.braceTieEnabled ? p.braceTies : 'none';
  const directions = braceTieDirections(mode, p.braceTieSpans, bays.length);
  const enabled = directions.map(Boolean);
  const inset = FIX.braceTieInset, radius = MOUNT_HOLE_RADIUS[12];
  return braceMembers.map(({ E, end, len, ax, ay, section }, index) => {
    const rear = index === 1, label = rear ? '后斜撑' : '前斜撑';
    const lowerFlange = rear ? -1 : 1;
    const lowerFace = lowerFlange > 0 ? 'flangeTop' : 'flangeBottom';
    const endLength = braceTieLength(len, p.pitchEnd), middleLength = braceTieLength(len, p.pitch);
    const holesByFrame = zs.map((): MemberHole[] => []);
    // 斜撑局部坐标和 BracePart 一致。分段桩时上下孔有前后错位，翼缘中心也随之偏移。
    const dx = (end.x - E.x) / len, dy = (end.y - E.y) / len, dz = (end.dz - E.dz) / len;
    const mid = section.f / 2;
    const mount = (frame: number, along: number, flange: number) => {
      const nx = -ay * flange, ny = ax * flange;
      const x = E.x + dx * along + ax * dz * mid + nx * section.d / 2;
      const y = E.y + dy * along + ay * dz * mid + ny * section.d / 2 + zs[frame] * ew.sa;
      const z = postWebZ + E.dz + dz * along - Math.hypot(dx, dy) * mid + zs[frame] * ew.ca;
      return { frame, along, x, y, z, nutX: x - nx * section.t, nutY: y - ny * section.t };
    };

    const rods = [];
    let warning = '';
    for (const [bay, direction] of directions.entries()) {
      if (!direction) continue;
      if (len <= 2 * inset) {
        warning = `${label}长度不足，两端各预留 ${inset} mm 后无法安装斜撑拉杆。`;
        break;
      }
      // 优先装在朝下的翼缘。相邻两跨同一端共点时换到对侧翼缘，避免两根杆端重叠。
      const station = direction === 1 ? len - inset : inset;
      const occupied = holesByFrame[bay].some(hole => hole.face === lowerFace && hole.along === station);
      const flange = occupied ? -lowerFlange : lowerFlange;
      const start = mount(bay, station, flange);
      const finish = mount(bay + 1, direction === 1 ? inset : len - inset, flange);
      // 料长按二维规则，安装孔跟随实际榀高，两端平分剩余长度。
      const span = bays[bay], run = finish.along - start.along;
      const holeDistance = Math.hypot(dx * run, dy * run + span * ew.sa, dz * run + span * ew.ca);
      const length = braceTieLength(len, span), edge = (length - holeDistance) / 2;
      if (edge <= radius) {
        warning = `${label}拉杆长度不足以覆盖实际安装孔距，请调整东西坡度或拉杆方向。`;
        continue;
      }
      for (const { frame, along } of [start, finish]) {
        holesByFrame[frame].push({ face: flange > 0 ? 'flangeTop' : 'flangeBottom', along, radius });
      }
      const holes: MemberHole[] = [edge, length - edge].map(along => ({ face: 'web', along, radius }));
      rods.push({ bay, direction, flange, length, edge, holeDistance, holes, start, end: finish });
    }
    return { rear, enabled, directions, endLength, middleLength, warning, rods, holesByFrame,
      ax, ay, stack: section.t + sections.braceTie.t };
  });
}

export type BraceTieRow = ReturnType<typeof calculateBraceTies>[number];
