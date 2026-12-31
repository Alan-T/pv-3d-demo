import type { MemberSections, ModelParameters } from '../domain/design-types.ts';
import type { RoofSide } from '../domain/roof-layout.ts';
import type { JointSpecs } from './joint-view-types.ts';
import type { PartOptions, BuildContext } from './part-types.ts';
import type { solve as solveSupport, layoutEW as layoutSupport, EWLayout, Solution } from '../domain/solve.ts';
import { createMemberLayout, type MemberLayout } from '../domain/member-layout.ts';
import { BraceConnectorPart } from './parts/brace-connector.ts';
import { PostPart } from './parts/post.ts';
import { PurlinTiePart } from './parts/purlin-tie.ts';
import { PostTiePart } from './parts/post-tie.ts';
import { BeamTiePart } from './parts/beam-tie.ts';
import { BeamPart } from './parts/beam.ts';
import { BracePart } from './parts/brace.ts';
import { BraceTiePart } from './parts/brace-tie.ts';
import { PurlinPart } from './parts/purlin.ts';
import { ModulePart } from './parts/module.ts';
import { ClampPart } from './parts/clamp.ts';
import { BoltsPart } from './parts/bolts.ts';
import * as THREE from 'three';
import { V3, MM } from './geometry/core.ts';
import { captureFramePose } from './geometry/frame-projection.ts';
import { purlinMatrix } from './geometry/purlin-placement.ts';

type BracketGroups = ReturnType<typeof createBracketGroups>;
type BracketParts = ReturnType<typeof createBracketParts>;

export interface BracketDependencies {
  sections: MemberSections;
  partOptions: PartOptions;
  solvers: { solve: typeof solveSupport; layoutEW: typeof layoutSupport };
}

/**
 * 东西坡度：各榀的构件（立柱、斜梁、斜撑、连接板、檩托、M12 螺栓）按离得最近的榀位整体平移到坡上；
 * 已独立定位的顺坡分组（userData.slope）跳过。
 */
function liftFrames(obj: THREE.Object3D, layout: EWLayout) {
  const { zs, ew } = layout;
  const m = new THREE.Matrix4();
  const p = new V3();
  const lift = (v: THREE.Vector3) => {
    const z = v.z / MM;
    // 榀位已从西向东排序，在相邻榀中点分界。正好等距时仍归西侧。
    let lo = 0, hi = zs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (z <= (zs[mid] + zs[mid + 1]) / 2) hi = mid;
      else lo = mid + 1;
    }
    const z0 = zs[lo];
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

/** 创建支架场景分组树。 */
function createBracketGroups() {
  const g = {
    model: new THREE.Group(),
    buried: new THREE.Group(),
    modules: new THREE.Group(),
    hw: new THREE.Group(), // 全部连接件
    purlinHardware: new THREE.Group(), // 檩托和檩条上的连接件
    purlinTies: new THREE.Group(),
    purlinTieHardware: new THREE.Group(),
    postTieHardware: new THREE.Group(),
    braceTies: new THREE.Group(),
    braceTieHardware: new THREE.Group(),
    beamTies: new THREE.Group(),
    beamTieHardware: new THREE.Group(),
    slope: new THREE.Group(), // 顺坡的檩条
    hwSlope: new THREE.Group(), // 顺坡的连接件：压块、组件螺栓
    postTies: new THREE.Group(), // 已按实际榀位计算的跨间拉杆，不再变换
  };
  g.model.add(g.buried, g.modules, g.hw, g.slope, g.postTies, g.beamTies, g.braceTies);
  g.braceTies.add(g.braceTieHardware);
  g.braceTies.userData.slope = true;
  g.beamTies.add(g.beamTieHardware);
  g.beamTies.userData.slope = true;
  g.postTies.userData.slope = true;
  g.hw.add(g.purlinHardware);
  g.purlinHardware.add(g.hwSlope);
  // 每道檩条绕自己的安装线旋转，整组不再做东西向剪切。
  for (const k of ['modules', 'slope', 'hwSlope'] as const) {
    g[k].userData.slope = true;
    g[k].matrixAutoUpdate = false;
  }
  return g;
}

/** 实例化立柱与内外斜撑构件。 */
function createFrameParts(joints: MemberLayout['joints'], solution: Solution, partOptions: PartOptions) {
  const frontPost = new PostPart({ ...partOptions.post, joint: joints[0] });
  const rearPost = solution.singlePost ? null : new PostPart({ ...partOptions.post, joint: joints[1] });
  const frontBrace = new BracePart({ ...partOptions.brace, node: solution.braceMembers[0] });
  const rearBrace = new BracePart({ ...partOptions.brace, node: solution.braceMembers[1] });
  const frontOuterBrace = solution.outer
    ? new BracePart({ ...partOptions.brace, node: solution.outer.members[0] })
    : null;
  const rearOuterBrace = solution.outer
    ? new BracePart({ ...partOptions.brace, node: solution.outer.members[1] })
    : null;

  return { frontPost, rearPost, frontBrace, rearBrace, frontOuterBrace, rearOuterBrace };
}

function createBracketParts({ purlinClip: clipSpec, purlinConnector }: MemberLayout, partOptions: PartOptions) {
  const beam = new BeamPart(partOptions.beam);
  const purlin = new PurlinPart({
    ...partOptions.purlin,
    purlinConnector: { ...partOptions.purlin.purlinConnector, connectorSpec: purlinConnector },
    purlinClip: { ...partOptions.purlin.purlinClip, CLIP: clipSpec },
  });
  const module = new ModulePart(partOptions.module);
  const clamp = new ClampPart(partOptions.clamp);
  const boltPart = new BoltsPart(partOptions.bolts);
  const connector = new BraceConnectorPart(partOptions.braceConnector);
  return { beam, purlin, module, clamp, boltPart, connector };
}

function buildPurlinsAndModules(
  c: BuildContext, g: BracketGroups,
  { purlin, module, clamp }: BracketParts, tieOptions: PartOptions['purlinTie'],
) {
  const { S, layout, bolts } = c;
  const clip = purlin.build(c);

  g.slope.add(g.purlinTies);
  g.purlinTies.add(g.purlinTieHardware);
  const purlinTie = new PurlinTiePart(tieOptions);
  purlinTie.build({ solution: S, ew: layout.ew, ties: layout.purlinTies, parent: g.purlinTies, u: c.u, n: c.n, bolts, warnings: layout.warn });

  module.build(c);
  const clamps = clamp.build(c);
  return { clip, clamps, purlinTie };
}

// 拉杆孔位已经是世界坐标，在榀位抬高之后单独装配。
function buildPostTies(
  { layout, S }: BuildContext, g: BracketGroups,
  boltPart: BoltsPart, tieOptions: PartOptions['postTie'],
) {
  const { postTies } = layout;
  const tieBolts = boltPart.collector();
  g.postTies.add(g.postTieHardware);
  const [frontPostTie, rearPostTie] = postTies.map((row) => {
    const part = new PostTiePart({ ...tieOptions, section: S.sections.postTie });
    part.build({ row, parent: g.postTies, hardware: g.postTieHardware, bolts: tieBolts, warnings: layout.warn });
    return part;
  });
  const m12 = tieBolts.flush(g.postTieHardware, g.postTieHardware).m12;
  const postTieHoops = postTies.reduce((sum, row) => sum + row.hoops.length, 0);
  const postTieEnds = postTies.reduce((sum, row) => sum + (row.hoop ? 2 * row.rods.length : 0), 0);
  return { frontPostTie, rearPostTie, m12, postTieBolts: m12 - postTieHoops * 2, postTieHoops, postTieEnds };
}

/** 装配一个坡面。两坡沿用同一份东西向榀位和切段，柱脚与安装孔分别求解。 */
export function createBracket(parameters: ModelParameters, { sections, partOptions, solvers }: BracketDependencies,
  frame = solvers.layoutEW(parameters, sections), side: RoofSide = 'left') {
  const P = { ...parameters };
  const S = solvers.solve(P, sections, side);
  const layout = createMemberLayout(P, S, frame, partOptions.braceConnector.plates);
  const parts = createBracketParts(layout, partOptions);
  const frameParts = createFrameParts(layout.joints, S, partOptions);
  const groups = createBracketGroups();
  const context: BuildContext = {
    P, S, layout, ...groups, zw: S.postWebZ,
    purlinFrames: layout.ew.sa ? new Map(S.purlins.map(t => [t, purlinMatrix(S, layout.ew, t)])) : undefined,
    u: new V3(S.c, S.s, 0), n: new V3(-S.s, S.c, 0),
    bolts: parts.boltPart.collector(layout.clampSpec),
  };

  frameParts.frontPost.build(context);
  frameParts.rearPost?.build(context);
  parts.beam.build(context);
  frameParts.frontBrace.build(context);
  frameParts.rearBrace.build(context);
  frameParts.frontOuterBrace?.build(context);
  frameParts.rearOuterBrace?.build(context);
  for (const z of layout.zs) {
    for (const joint of layout.joints) parts.connector.build(context, joint, z);
  }

  // 分开装配钢架和檩条的紧固件，查看梁柱节点时可连同檩托一起隐藏。两批共用几何和计数。
  context.bolts.flush(groups.hw, groups.hwSlope);
  const upper = { ...context, hw: groups.purlinHardware };
  const { clip, clamps, purlinTie } = buildPurlinsAndModules(upper, groups, parts, partOptions.purlinTie);
  const bolts = context.bolts.flush(upper.hw, upper.hwSlope, groups.purlinTieHardware);
  if (layout.ew.i) liftFrames(groups.model, layout);

  const { frontPostTie, rearPostTie, m12: postTieM12, postTieBolts, postTieHoops, postTieEnds } =
    buildPostTies(context, groups, parts.boltPart, partOptions.postTie);
  const tieBolts = parts.boltPart.collector();
  const braceTie = new BraceTiePart(partOptions.braceTie);
  for (const row of layout.braceTies) {
    braceTie.build({ row, parent: groups.braceTies, bolts: tieBolts, warnings: layout.warn });
  }
  const braceTieBolts = tieBolts.flush(groups.braceTieHardware, groups.braceTieHardware).m12;
  const beamTie = new BeamTiePart(partOptions.beamTie);
  const beamTieEnds = beamTie.build(context, groups.beamTies, groups.beamTieHardware);
  const counts = { clip, clamps, postTieBolts, postTieHoops, postTieEnds, braceTieBolts, beamTieEnds, ...bolts,
    m12: bolts.m12 + postTieM12 + braceTieBolts };
  const builtLayout: typeof layout & { counts: typeof counts; jointSpecs?: JointSpecs } =
    Object.assign(layout, { counts });
  const instances = { ...frameParts, purlinTie, frontPostTie, rearPostTie, braceTie, beamTie };
  return { model: groups.model, groups, solution: S, layout: builtLayout, instances };
}
