import { FIX } from '../config/engineering-rules.ts';
import { beamTieMountConflicts, calculateBeamTies } from './beam-tie-layout.ts';
import { calculateBraceTies } from './brace-tie-layout.ts';
import type { ModelParameters } from './design-types.ts';
import { calculateFrameJoints } from './frame-joints.ts';
import { calculateModuleMounts } from './module-mounts.ts';
import { calculatePostTies } from './post-tie-layout.ts';
import { calculatePurlinJoints } from './purlin-joints.ts';
import { calculatePurlinTies } from './purlin-tie-layout.ts';
import type { EWLayout, Solution } from './solve.ts';
import { braceConnectorPlates } from './specs/brace-connector-spec.ts';
import { getClampSpec } from './specs/clamp-spec.ts';
import { getPurlinClipSpec } from './specs/purlin-clip-spec.ts';
import { getPurlinConnectorSpec } from './specs/purlin-connector-spec.ts';

/** 在创建任何网格前完成节点布置。所有距离为 mm，保留榀坐标和沿坡展开坐标。 */
export function createMemberLayout(p: ModelParameters, s: Solution, frame: EWLayout, plates = braceConnectorPlates) {
  const purlinClip = getPurlinClipSpec(p.purlinClip);
  if (!purlinClip) throw new Error(`檩托规格不存在：${p.purlinClip}`);
  const purlinConnector = getPurlinConnectorSpec(p.purlinConnector);
  const clampSpec = p.fix === 'clamp' ? getClampSpec(p.modT, p.clampL) : null;
  const moduleMounts = calculateModuleMounts(p, frame, s.sections.purlin.t, clampSpec);
  // 组件节点指向选中缝的中压块或西侧组件的右框螺栓。单列时取东侧安装点。
  const moduleJoint = moduleMounts.filter(m => m.side === 1)
    .reduce((a, b) => Math.abs(a.z - frame.gapZ) <= Math.abs(b.z - frame.gapZ) ? a : b);
  const postTies = calculatePostTies(p, s, frame);
  const braceTies = s.singlePost ? calculateBraceTies(p, s, frame) : [];
  const beamTies = calculateBeamTies(p, s, frame);
  const purlinTies = calculatePurlinTies({
    mode: p.purlinTies, selected: p.purlinTieSpans, purlins: s.purlins, framePositions: frame.zs, sections: s.sections,
  });
  const purlinJoints = calculatePurlinJoints(s, frame, purlinClip, purlinConnector, moduleMounts, purlinTies);
  const { joints, beamHoles } = calculateFrameJoints(s, frame.zs, postTies, beamTies, purlinJoints.beamHoles, plates);
  const warn = [...frame.warn, ...purlinJoints.warnings];
  for (const [index, { pedestal: base }] of joints.entries()) {
    if (!base) continue;
    const post = s.singlePost ? '立柱' : index ? '后立柱' : '前立柱';
    if (!base.wingsFit) warn.push(`${post}的柱脚加强筋超出底板 ${base.plateSpec}，请核对立柱截面。`);
    if (!base.plateHoles.length) warn.push(`${post}的锚栓孔超出底板，未生成该柱脚的锚栓。`);
  }
  const base = joints[0].pedestal;
  if (base && base.depth < base.plateDepth) {
    warn.push(`水泥台宽度 ${base.depth} mm 小于底板宽度 ${base.plateDepth} mm，请调整水泥台高度。`);
  }
  for (const row of braceTies) if (row.warning) warn.push(row.warning);
  for (const row of postTies) {
    if (!row.valid && row.enabled.some(Boolean)) {
      warn.push(`${s.singlePost ? '' : row.rear ? '后排' : '前排'}立柱拉杆安装高度不足，未生成拉杆，请调整柱高或斜撑下节点高度`);
    }
  }
  if (beamTies.warning) warn.push(beamTies.warning);
  const conflicts = beamTieMountConflicts(beamTies, s, joints);
  if (conflicts.length) warn.push(`斜梁拉杆距梁端 ${FIX.beamTieInset} mm 的孔位与${conflicts.join('、')}重叠，请核对安装位置。`);
  return {
    ...frame, warn, joints, beamHoles, postTies, braceTies, beamTies, purlinTies,
    clampSpec, moduleMounts, moduleJoint, purlinJoints, purlinConnector, purlinClip,
  };
}

export type MemberLayout = ReturnType<typeof createMemberLayout>;
