import { FIX, TIE_RULES } from '../config/engineering-rules.ts';
import type { ModelParameters } from './design-types.ts';
import type { EWLayout, Solution } from './solve.ts';
import { BEAM_TIE_GASKET, getBeamTieEnd } from './specs/beam-tie-spec.ts';
import { M10_ROD_WASHERS } from './specs/fastener-spec.ts';
import { enabledTieSpans } from './tie-spans.ts';

// 对应 deal3_vite 的 TopView.girderBraceLs。按展开面的孔心距取整百料长，
// 在允许范围内选最接近目标的总余量，等距时选短料，再平分到两端。
export function beamTieSize(beamLength: number, span: number) {
  const { lengthStep, minAllowance, maxAllowance, targetAllowance } = TIE_RULES.beamTie;
  const holeDistance = Math.hypot(beamLength - 2 * FIX.beamTieInset, span);
  const first = Math.ceil((holeDistance + minAllowance) / lengthStep) * lengthStep;
  const target = holeDistance + targetAllowance;
  let length = first;
  for (let next = first + lengthStep; next <= holeDistance + maxAllowance; next += lengthStep) {
    if (Math.abs(next - target) < Math.abs(length - target)) length = next;
  }
  return { length, holeDistance, edge: (length - holeDistance) / 2 };
}

export function calculateBeamTies(parameters: ModelParameters, { beamLen, sections, postWebZ }: Pick<Solution, 'beamLen' | 'sections' | 'postWebZ'>,
  { bays, zs, ew }: Pick<EWLayout, 'bays' | 'zs'> & Partial<Pick<EWLayout, 'ew'>>) {
  const mode = parameters.beamTieEnabled ? parameters.beamTies : 'none';
  const enabled = enabledTieSpans(mode, parameters.beamTieSpans, bays.length);
  const low = FIX.beamTieInset, high = beamLen - low;
  const { beam, beamTie } = sections;
  const { minAxisHeight, axisSpacing, lipClearance } = TIE_RULES.beamTie;
  const { flatWasher } = M10_ROD_WASHERS;
  // 两根都从下部穿过腹板。方向相反的杆上下错孔，连排时共用榀上的两组杆端也能错开。
  const height = Math.max(minAxisHeight, beam.l + beamTie.d / 2 + lipClearance) - beam.d / 2;
  const halfHeight = Math.max(BEAM_TIE_GASKET.height / 2, flatWasher.outerRadius);
  const fits = height + axisSpacing + halfHeight <= beam.d / 2 - beam.t;
  const valid = high > low && fits;
  const warning = high <= low ? `斜梁长度不足，两端各预留 ${low} mm 后无法安装斜梁拉杆。`
    : !fits ? '斜梁腹板高度不足，无法错开安装两根圆钢拉杆及扇形垫片。' : '';
  const end = beamTieSize(beamLen, parameters.pitchEnd);
  const middle = beamTieSize(beamLen, parameters.pitch);
  const rods = [];
  for (const [bay, installed] of enabled.entries()) {
    if (!installed || !valid) continue;
    const size = beamTieSize(beamLen, bays[bay]);
    const az = (zs[bay + 1] - zs[bay]) / size.holeDistance;
    const rise = (high - low) / size.holeDistance;
    // 杆端从腹板中面沿杆轴量至外表面。长圆孔总长包含圆钢斜穿和腹板厚度的投影。
    const toFace = beam.t / (2 * (ew?.ca ?? 1) * az);
    const radius = TIE_RULES.beamTie.holeRadius;
    const slotLength = (2 * radius + beam.t * rise) / az;
    for (const direction of [1, -1]) {
      const ax = direction * rise;
      rods.push({
        bay, direction, ...size, ax, az, angle: Math.atan2(ax, az), toFace, radius, slotLength,
        height: direction === 1 ? height : height + axisSpacing,
        start: { along: direction === 1 ? low : high, z: zs[bay] },
        end: { along: direction === 1 ? high : low, z: zs[bay + 1] },
      });
    }
  }
  return { enabled, valid, webZ: postWebZ + beam.t / 2, warning: enabled.some(Boolean) ? warning : '', fitting: getBeamTieEnd(beamTie.d),
    endLength: end.length, middleLength: middle.length, rods, count: rods.length };
}

export type BeamTies = ReturnType<typeof calculateBeamTies>;

type Brace = Solution['braceMembers'][number];

/** 同一排布各榀共用框架截面，检查圆钢孔心在腹板上的投影是否落入柱、撑的贴合面。 */
export function beamTieMountConflicts(ties: BeamTies, s: Solution, joints: (Brace & { o: Brace | null })[]) {
  const conflicts = new Set<string>();
  // 一对杆的四个孔位覆盖两个梁端和两种安装高度。
  for (const rod of ties.rods.slice(0, 2)) {
    for (const { along } of [rod.start, rod.end]) {
      const p = s.along(along);
      const x = p.x - rod.height * s.s, y = p.y + rod.height * s.c;
      if (Math.abs(x - s.xf) <= s.sections.postF.d / 2 && y >= s.botF && y <= s.topF) conflicts.add(s.singlePost ? '立柱' : '前立柱');
      if (!s.singlePost && Math.abs(x - s.xr) <= s.sections.postR.d / 2 && y >= s.botR && y <= s.topR) conflicts.add('后立柱');
      const overlaps = ({ E, end, ax, ay }: Brace, width: number) => {
        const dx = x - E.x, dy = y - E.y;
        const station = dx * ax + dy * ay;
        return station >= 0 && station <= Math.hypot(end.x - E.x, end.y - E.y) && Math.abs(dx * ay - dy * ax) <= width / 2;
      };
      for (const [i, brace] of joints.entries()) {
        const side = i ? '后' : '前';
        if (overlaps(brace, i ? s.sections.braceR.d : s.sections.braceF.d)) conflicts.add(side + '斜撑');
        if (brace.o && overlaps(brace.o, brace.o.section.d)) conflicts.add(s.singlePost ? '后斜撑' : side + '外斜撑');
      }
    }
  }
  return [...conflicts];
}
