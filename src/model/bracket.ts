import type { MemberSections, ModelParameters } from '../domain/design-types.ts';
import type { JointSpecs } from './joint-view-types.ts';
import type { PartOptions, ClipSpec, ConnectorSpec, BuildContext } from './part-types.ts';
import type { solve as solveSupport, layoutEW as layoutSupport, EWLayout, Solution } from '../domain/solve.ts';
import { getPurlinConnectorSpec } from '../domain/specs/purlin-connector-spec.ts';
import { getPurlinClipSpec } from '../domain/specs/purlin-clip-spec.ts';
import { BraceConnectorPart } from './parts/brace-connector.ts';
import { PostPart } from './parts/post.ts';
import { PurlinTiePart } from './parts/purlin-tie.ts';
import { calculatePurlinTies } from '../domain/purlin-tie-layout.ts';
import { PostTiePart } from './parts/post-tie.ts';
import { calculatePostTies } from '../domain/post-tie-layout.ts';
import { beamTieMountConflicts, calculateBeamTies } from '../domain/beam-tie-layout.ts';
import { FIX } from '../config/engineering-rules.ts';
import { BeamTiePart } from './parts/beam-tie.ts';
import { BeamPart } from './parts/beam.ts';
import { BracePart } from './parts/brace.ts';
import { PurlinPart } from './parts/purlin.ts';
import { ModulePart } from './parts/module.ts';
import { ClampPart } from './parts/clamp.ts';
import { BoltsPart } from './parts/bolts.ts';
import * as THREE from 'three';
import { V3, MM, ewPlace } from './geometry/core.ts';
import { captureFramePose } from './geometry/frame-projection.ts';

export type SectionRangeLayout = EWLayout & { purlinConnector: ConnectorSpec | null };
type BracketGroups = ReturnType<typeof createBracketGroups>;
type BracketParts = ReturnType<typeof createBracketParts>;

interface BracketDependencies {
  sections: MemberSections;
  partOptions: PartOptions;
  solvers: { solve: typeof solveSupport; layoutEW: typeof layoutSupport };
  sectionRange: (layout: SectionRangeLayout, key: string) => number[];
}

/**
 * 东西坡度：各榀的构件（立柱、斜梁、斜撑、连接板、檩托、M12 螺栓）按离得最近的榀位整体平移到坡上；
 * 顺坡剪切的分组（userData.slope）跳过。
 */
function liftFrames(obj: THREE.Object3D, layout: EWLayout) {
  const { zs, ew } = layout;
  const m = new THREE.Matrix4();
  const p = new V3();
  const lift = (v: THREE.Vector3) => {
    const z = v.z / MM;
    const z0 = zs.reduce((a, q) => (Math.abs(q - z) < Math.abs(a - z) ? q : a));
    v.y += z0 * ew.sa * MM;
    v.z += z0 * (ew.ca - 1) * MM;
  };
  const visit = (o: THREE.Object3D) => {
    if (o.userData.slope) return;
    const level = o instanceof THREE.Mesh ? captureFramePose(o) : null;
    if (o instanceof THREE.InstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        lift(p.setFromMatrixPosition(m));
        o.setMatrixAt(i, m.setPosition(p));
      }
      o.instanceMatrix.needsUpdate = true;
    } else if (o instanceof THREE.Mesh) {
      if (o.matrixAutoUpdate) lift(o.position);
      else {
        lift(p.setFromMatrixPosition(o.matrix));
        o.matrix.setPosition(p);
      }
    }
    if (level) o.userData.frameDisplay = { level, sloped: captureFramePose(o), flat: false };
    for (const ch of o.children) visit(ch);
  };
  visit(obj);
}

/** 创建支架场景分组树，并对顺坡分组应用东西坡度变换。 */
function createBracketGroups(ew: EWLayout['ew']) {
  const g = {
    model: new THREE.Group(),
    buried: new THREE.Group(),
    modules: new THREE.Group(),
    hw: new THREE.Group(), // 连接件：螺栓、连接板、檩托
    purlinTies: new THREE.Group(),
    purlinTieHardware: new THREE.Group(),
    postTieHardware: new THREE.Group(),
    beamTies: new THREE.Group(),
    beamTieHardware: new THREE.Group(),
    caps: [] as THREE.Group[],
    slope: new THREE.Group(), // 顺坡的檩条及其剖切封口
    hwSlope: new THREE.Group(), // 顺坡的连接件：压块、组件螺栓
    postTies: new THREE.Group(), // 已按实际榀位计算的跨间拉杆，不再变换
  };
  g.model.add(g.buried, g.modules, g.hw, g.slope, g.postTies, g.beamTies);
  g.beamTies.add(g.beamTieHardware);
  g.beamTies.userData.slope = true;
  g.postTies.userData.slope = true;
  g.hw.add(g.hwSlope);
  // 东西坡度：各构件先按沿坡坐标搭，再换到坡上（见 ewPlace）
  for (const k of ['modules', 'slope', 'hwSlope'] as const) {
    g[k].userData.slope = true;
    ewPlace(g[k], ew);
  }
  return g;
}

/** 实例化立柱与内外斜撑构件。 */
function createFrameParts(
  P: ModelParameters,
  S: Solution,
  joints: ReturnType<BraceConnectorPart['braceJoint']>[],
  partOptions: PartOptions,
) {
  const concretePile = P.pileFoundationType === 'a'; // 水泥灌注桩
  const frontPost = new PostPart({
    ...partOptions.frontPost,
    splice: S.postSplices?.front,
    postBoltPitch: joints[0].postBoltPitch,
    concreteMaterial: concretePile ? partOptions.frontPost.concreteMaterial : undefined,
    x: S.xf,
    bottom: S.botF,
    top: S.topF,
    ground: S.gy(S.xf),
  });
  const rearPost = new PostPart({
    ...partOptions.rearPost,
    splice: S.postSplices?.rear,
    postBoltPitch: joints[1].postBoltPitch,
    concreteMaterial: concretePile ? partOptions.rearPost.concreteMaterial : undefined,
    x: S.xr,
    bottom: S.botR,
    top: S.topR,
    ground: S.gR,
    pileGrade: S.pileGradeR,
  });

  const frontBrace = new BracePart({ ...partOptions.frontBrace, node: joints[0] });
  const rearBrace = new BracePart({ ...partOptions.rearBrace, node: joints[1] });
  const frontOuterBrace = joints[0].o
    ? new BracePart({ ...partOptions.frontOuterBrace, node: joints[0].o })
    : null;
  const rearOuterBrace = joints[1].o
    ? new BracePart({ ...partOptions.rearOuterBrace, node: joints[1].o })
    : null;

  return { frontPost, rearPost, frontBrace, rearBrace, frontOuterBrace, rearOuterBrace };
}

/**
 * 轴测节点图剖切面的封口：被切开的檩条、组件补画截面，只在剖切时显示。
 * 略往保留的一侧挪 0.5，免得被剖切面自己裁掉；组件的封口放进组件分组，跟着“光伏组件”开关。
 */
function buildSectionCaps(
  layout: SectionRangeLayout,
  purlin: PurlinPart,
  module: ModulePart,
  c: BuildContext,
  g: BracketGroups,
  sectionRange: BracketDependencies['sectionRange'],
) {
  for (const key of ['frame', 'mod', 'side', 'splice', 'clip']) {
    const [lo, hi] = sectionRange(layout, key);
    const pc = new THREE.Group();
    const mc = new THREE.Group();
    pc.userData.section = mc.userData.section = key;
    g.slope.add(pc);
    g.modules.add(mc);
    g.caps.push(pc, mc);
    for (const z of [lo + 0.5, hi - 0.5]) {
      purlin.cap(c, z, pc);
      module.cap(c, z, mc);
    }
  }
}

function createBracketParts(P: ModelParameters, clipSpec: ClipSpec, partOptions: PartOptions) {
  const beam = new BeamPart(partOptions.beam);
  const purlin = new PurlinPart({
    ...partOptions.purlin,
    purlinConnector: { ...partOptions.purlin.purlinConnector, connectorSpec: getPurlinConnectorSpec(P.purlinConnector) },
    purlinClip: { ...partOptions.purlin.purlinClip, CLIP: clipSpec },
  });
  const module = new ModulePart(partOptions.module);
  const clamp = new ClampPart(partOptions.clamp);
  const boltPart = new BoltsPart({ ...partOptions.bolts, CLIP: clipSpec });
  const connector = new BraceConnectorPart(partOptions.braceConnector);
  return { beam, purlin, module, clamp, boltPart, connector };
}

function createMemberLayout(
  P: ModelParameters, S: Solution, frameLayout: EWLayout, clipSpec: ClipSpec,
  { connector, purlin }: BracketParts,
) {
  const outer = S.outer;
  const joints = [
    connector.braceJoint(S.connections[0], S.tFp, outer?.toFp, S.postSplices?.front),
    connector.braceJoint(S.connections[1], S.tRp, outer?.toRp, S.postSplices?.rear),
  ];
  const beamTies = calculateBeamTies(P, S, frameLayout);
  const conflicts = beamTieMountConflicts(beamTies, S, joints);
  if (conflicts.length) frameLayout.warn.push(`斜梁拉杆距梁端 ${FIX.beamTieInset} mm 的孔位与${conflicts.join('、')}重叠，请核对安装位置。`);
  return Object.assign(frameLayout, {
    joints, beamTies,
    purlinTies: calculatePurlinTies({ mode: P.purlinTies, selected: P.purlinTieSpans, purlins: S.purlins, framePositions: frameLayout.zs }),
    purlinConnector: purlin.splice,
    purlinClip: clipSpec,
  });
}

function buildPurlinsAndModules(
  c: BuildContext, g: BracketGroups,
  { purlin, module, clamp }: BracketParts, tieOptions: PartOptions['purlinTie'],
) {
  const { P, S, layout, bolts } = c;
  if (layout.cuts.positions.length) {
    const splice = purlin.splice;
    const section = S.sections.purlin;
    if (!splice) {
      layout.warn.push('请选择有效的檩条连接件规格，接头暂不生成连接件。');
    } else if (splice.innerDepth < section.d) {
      const overlap = (section.d - splice.innerDepth) / 2;
      layout.warn.push(`檩条连接件 ${splice.name} 内净高 ${splice.innerDepth} mm，小于檩条 ${section.name} 的截面高度 ${section.d} mm，上下翼缘各干涉 ${overlap} mm。请调整连接件或檩条规格。`);
    }
  }
  const clip = purlin.build(c);

  g.slope.add(g.purlinTies);
  g.purlinTies.add(g.purlinTieHardware);
  const purlinTie = new PurlinTiePart(tieOptions);
  purlinTie.build({ solution: S, ties: layout.purlinTies, parent: g.purlinTies, u: c.u, n: c.n, bolts });

  module.build(c);
  const clamps = P.fix === 'clamp' ? clamp.build(c) : null;
  return { clip, clamps, purlinTie };
}

// 拉杆孔位已经是世界坐标，在榀位抬高之后单独装配。
function buildPostTies(
  { P, S, layout }: BuildContext, g: BracketGroups,
  boltPart: BoltsPart, tieOptions: PartOptions['postTie'], sections: MemberSections,
) {
  const postTies = calculatePostTies(P, S, layout);
  const tieBolts = boltPart.collector(P.modT);
  g.postTies.add(g.postTieHardware);
  const [frontPostTie, rearPostTie] = postTies.map((row) => {
    if (!row.valid && row.enabled.some(Boolean)) {
      S.warn.push(`${row.rear ? '后' : '前'}排立柱拉杆安装高度不足，未生成拉杆，请调整柱高或斜撑下节点高度`);
    }
    const part = new PostTiePart({ ...tieOptions, postSection: row.rear ? sections.postR : sections.postF });
    part.build({ row, parent: g.postTies, bolts: tieBolts });
    return part;
  });
  const postTieBolts = tieBolts.flush(g.postTieHardware, g.postTieHardware).m12;
  return { postTies, frontPostTie, rearPostTie, postTieBolts };
}

/** 创建一套支架的模型、布置与构件实例，由调用方挂载场景并管理资源。 */
export function createBracket(parameters: ModelParameters, { sections, partOptions, solvers, sectionRange }: BracketDependencies) {
  const P = { ...parameters };
  const clipSpec = getPurlinClipSpec(P.purlinClip);
  if (!clipSpec) throw new Error(`檩托规格不存在：${P.purlinClip}`);

  const { solve, layoutEW } = solvers;
  const S = solve(P, sections);
  const frameLayout = layoutEW(P, sections);
  const parts = createBracketParts(P, clipSpec, partOptions);
  const layout = createMemberLayout(P, S, frameLayout, clipSpec, parts);
  const frameParts = createFrameParts(P, S, layout.joints, partOptions);
  const groups = createBracketGroups(layout.ew);
  // u 沿坡向上，n 垂直斜梁向上。zw、zBeamWeb 分别为立柱腹板和斜梁腹板内表面相对榀位的偏移。
  const zw = sections.postF.f / 2;
  const context: BuildContext = {
    P, S, layout, ...groups, zw, zBeamWeb: zw + sections.beam.t,
    u: new V3(S.c, S.s, 0), n: new V3(-S.s, S.c, 0),
    bolts: parts.boltPart.collector(P.modT),
  };

  frameParts.frontPost.build(context);
  frameParts.rearPost.build(context);
  parts.beam.build(context);
  frameParts.frontBrace.build(context);
  frameParts.rearBrace.build(context);
  frameParts.frontOuterBrace?.build(context);
  frameParts.rearOuterBrace?.build(context);
  for (const z of layout.zs) {
    for (const joint of layout.joints) parts.connector.build(context, joint, z);
  }

  const { clip, clamps, purlinTie } = buildPurlinsAndModules(context, groups, parts, partOptions.purlinTie);
  const bolts = context.bolts.flush(groups.hw, groups.hwSlope, groups.purlinTieHardware);
  buildSectionCaps(layout, parts.purlin, parts.module, context, groups, sectionRange);
  if (layout.ew.i) liftFrames(groups.model, layout);

  const { postTies, frontPostTie, rearPostTie, postTieBolts } =
    buildPostTies(context, groups, parts.boltPart, partOptions.postTie, sections);
  const beamTie = new BeamTiePart(partOptions.beamTie);
  const beamTieEnds = beamTie.build(context, groups.beamTies, groups.beamTieHardware);
  const counts = { clip, clamps, postTieBolts, beamTieEnds, ...bolts, m12: bolts.m12 + postTieBolts };
  const builtLayout: typeof layout & { counts: typeof counts; postTies: typeof postTies; jointSpecs?: JointSpecs } =
    Object.assign(layout, { counts, postTies });
  const instances = { ...frameParts, purlinTie, frontPostTie, rearPostTie, beamTie };
  return { model: groups.model, groups, solution: S, layout: builtLayout, instances };
}
