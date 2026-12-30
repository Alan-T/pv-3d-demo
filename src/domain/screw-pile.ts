import { FIX } from '../config/engineering-rules.ts';
import type { MemberSections, ModelParameters } from './design-types.ts';
import type { solveBeamAndPosts } from './roof-layout.ts';
import { screwPostKit } from './specs/tube-hoop-spec.ts';
import { screwBaseKit } from './specs/screw-base-spec.ts';
import { BOLT_DIMENSIONS, fastenerLabel, JOINT_FASTENER_RULES } from './specs/fastener-spec.ts';

/** 圆管沿 Z 轴对穿，方位角从 +Z 向 +X 量取。 */
export const TUBE_THROUGH_ANGLES = [0, Math.PI] as const;

/** 每个桩口一颗对穿螺栓，两端各一块加强板。顶紧螺栓和焊接螺母沿桩壁均布。 */
function screwBaseMount(top: number, postRadius: number, pileRadius: number, padThickness: number) {
  const { setBoltCount, setDepth, throughDepth } = FIX.screwPile;
  if (!Number.isSafeInteger(setBoltCount) || setBoltCount < 1) throw new Error('螺旋桩顶紧螺栓数量须为正整数');
  const setBolt = JOINT_FASTENER_RULES.screwSet;
  const nutRadius = pileRadius + BOLT_DIMENSIONS[setBolt.diameter].nutHeight;
  const padRadius = pileRadius + padThickness;
  return {
    set: {
      y: top - setDepth,
      angles: Array.from({ length: setBoltCount }, (_, i) => i * 2 * Math.PI / setBoltCount),
      seatRadius: nutRadius, stack: setBolt.length + postRadius - nutRadius,
    },
    through: {
      y: top - throughDepth, angles: TUBE_THROUGH_ANGLES,
      seatRadius: padRadius, stack: 2 * padRadius,
    },
  };
}

/** 桩长包含锥尖。沿坡只移动桩体，立柱按各自桩口标高和插入深度下料。 */
export function solveScrewPiles(p: ModelParameters, frame: ReturnType<typeof solveBeamAndPosts>,
  sections: MemberSections, warnings: string[]) {
  if (p.pileFoundationType !== 'd') return null;
  return (p.singlePost ? [false] : [false, true]).map(rear => {
    const x = rear ? frame.xr : frame.xf;
    const ground = rear ? frame.embedLevelR : frame.gF;
    const length = rear ? p.screwLengthR : p.screwLengthF;
    const insert = rear ? p.screwInsertR : p.screwInsertF;
    const postSection = rear ? sections.postR : sections.postF;
    const pileSection = rear ? sections.pileR : sections.pileF;
    const postTop = rear ? frame.topR : frame.topF;
    const postBottom = rear ? frame.botR : frame.botF;
    // Deal3 柱顶标高用整毫米下料长度加柱底标高，建模仍保留铰轴的精确位置。
    const topLevel = Math.round((postBottom + Math.round(postTop - postBottom)) * 100) / 100;
    const bottom = ground - p.embed, top = bottom + length;
    const { hoop, hinge } = screwPostKit(postSection.d);
    const baseKit = screwBaseKit(postSection.d, pileSection.d);
    const baseMount = screwBaseMount(top, postSection.d / 2, pileSection.d / 2, baseKit.pad.thickness);
    const label = p.singlePost ? '' : rear ? '后' : '前';
    const tipHeight = Math.min(length, FIX.screwPile.tipHeight);
    const tipRadius = FIX.screwPile.tipRadius[pileSection.d as keyof typeof FIX.screwPile.tipRadius];
    if (!tipRadius) throw new Error(`未配置 Φ${pileSection.d} 螺旋桩的锥尖半径`);
    // 从锥尖上端起沿直管均布。先用净长判断能放几片，避免坡地标高相减影响临界值。
    const { blade } = baseKit;
    const rule = FIX.screwPile.bladeCount;
    const requiredBlades = length > rule.standardMaxLength ? rule.long : rule.standard;
    const available = length - tipHeight, bladeHeight = blade.pitch + blade.thickness;
    const bladeCount = Math.min(requiredBlades, Math.floor(available / bladeHeight));
    const bladeStarts = Array.from({ length: bladeCount }, (_, i) => bottom + tipHeight + i * available / bladeCount);
    if (bladeCount < requiredBlades) {
      warnings.push(`${label}螺旋桩扣除锥尖后直管长 ${available} mm，每片叶片需 ${bladeHeight} mm，应装 ${requiredBlades} 片，实际可装 ${bladeCount} 片，请增加桩长。`);
    }
    const pin = JOINT_FASTENER_RULES[hinge.postBolt];
    const { washerThickness, spring, nutHeight } = BOLT_DIMENSIONS[pin.diameter];
    const stack = hinge.width + 2 * washerThickness + spring.thickness + nutHeight;
    if (stack > pin.length)
      warnings.push(`${label}立柱的铰链连接器 ${fastenerLabel(hinge.postBolt)} 螺栓长度不足，按当前耳板及垫片需 ${stack.toFixed(1)} mm，请复核。`);
    if (pileSection.d - 2 * pileSection.t <= postSection.d)
      warnings.push(`${label}螺旋桩内径不足，无法套入${label}立柱。`);
    else if (!baseKit.seal)
      warnings.push(`${label}立柱 Φ${postSection.d} 与螺旋桩 Φ${pileSection.d} 未匹配到桩口橡胶垫圈。`);
    if (top < ground) warnings.push(`${label}螺旋桩桩口低于地面，请检查桩长和入地深度。`);
    if (top >= postTop || postBottom >= postTop)
      warnings.push(`${label}螺旋桩桩口超出柱顶，请检查桩长和入地深度。`);
    if (insert <= FIX.screwPile.throughDepth || insert >= length)
      warnings.push(`${label}立柱插入深度应超过对穿螺栓中心深度 ${FIX.screwPile.throughDepth} mm，且小于桩长。`);
    const clampY = rear ? p.braceHR : p.braceHF;
    if (clampY - hoop.height / 2 <= top || clampY + hoop.height / 2 >= postTop)
      warnings.push(`${label}斜撑抱箍超出桩口至柱顶的可用范围，请调整斜撑高度或桩长。`);
    return { rear, x, ground, length, insert, top, bottom, postTop, postBottom, topLevel,
      postSection, pileSection, hoop, hinge, baseKit, baseMount, tipHeight, tipRadius, bladeStarts };
  });
}
