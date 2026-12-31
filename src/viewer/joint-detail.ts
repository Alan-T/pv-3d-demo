import { Box3, Matrix4, Vector3 } from 'three';
import type { ModelParameters } from '../domain/design-types.ts';
import type { MemberLayout } from '../domain/member-layout.ts';
import type { Solution } from '../domain/solve.ts';
import type { LocalJointSpec, PlanarJointSpec, JointSpecs } from '../model/joint-view-types.ts';
import {
  BOLT_DIMENSIONS, JOINT_FASTENER_RULES, M8_SOCKET_HEAD, SERRATED_WASHER,
} from '../domain/specs/fastener-spec.ts';
import { FIX, PURLIN_CUT_RULES } from '../config/engineering-rules.ts';
import { CLAMP_PROFILE, type ClampSpec } from '../domain/specs/clamp-spec.ts';
import { EZ, MM, V, ewMatrix } from '../model/geometry/core.ts';
import { moduleMatrix, purlinMatrix } from '../model/geometry/purlin-placement.ts';
import { jointClipBounds, jointClipFromBounds } from './joint-clipping.ts';
import { createTieJointSpecs } from './tie-joint-spec.ts';
import { boltLabel, partLabel } from './joint-labels.ts';

function moduleLabel(parameters: ModelParameters) {
  return partLabel('组件', [parameters.modL, parameters.modW, parameters.modT].join('*'));
}

type Point = { x: number; y: number };
type LeaderPart = [point: Point, label: string, z?: number];
type PlanarDetail = Omit<PlanarJointSpec, 'clip' | 'matrix'> & { bounds: Box3 };

// 沿螺栓轴从夹持面量至可见端面，和装配时的垫片、夹持厚度保持一致。
function headOffset(kind: 'foot' | 'clipWeb' | 'purlinBeam' | 'postHoop' | 'screwSet' | 'splice') {
  const rule = JOINT_FASTENER_RULES[kind];
  const size = BOLT_DIMENSIONS[rule.diameter];
  return size.headHeight + (rule.headWasher ? size.washerThickness : 0);
}

function boltProjection(kind: 'top' | 'btop' | 'hingePost' | 'hingePostLarge' | 'screwThrough', stack: number) {
  const rule = JOINT_FASTENER_RULES[kind];
  return rule.length - stack - BOLT_DIMENSIONS[rule.diameter].washerThickness;
}

/** 斜撑腹板会在桩柱搭接或抱箍位置偏移，按两端实际坐标插值。负距离从上孔向下量。 */
function braceLeader(
  { Q, T, E, end, ax, ay, section }: Solution['braceMembers'][number],
  postWebZ: number, distance: number, labelY: number, prefix = '',
): PlanarDetail['leaders'][number] {
  const origin = distance < 0 ? T : Q;
  const x = origin.x + ax * distance, y = origin.y + ay * distance;
  const ratio = ((x - E.x) * ax + (y - E.y) * ay) / Math.hypot(end.x - E.x, end.y - E.y);
  return [x, y, labelY, partLabel(`${prefix}斜撑`, section.name), postWebZ + E.dz + (end.dz - E.dz) * ratio];
}

/** 包住连接件和引线落点。文字、引线终点及中心线仅参与相机取景。 */
function planarSpec({ bounds, ...detail }: PlanarDetail, transform: Matrix4, labelZ: number): PlanarJointSpec {
  for (const [x, y, , , z = detail.zl ?? labelZ] of detail.leaders) bounds.expandByPoint(V(x, y, z));
  return { ...detail, matrix: transform, clip: jointClipFromBounds(bounds.applyMatrix4(transform), 45) };
}

interface JointBuildHelpers {
  solution: Solution;
  parameters: ModelParameters;
  layout: MemberLayout;
  clamp: ClampSpec | null;
  postWebZ: number;
  offsetAlongBeam: (p: Point, du: number, dn: number) => Point;
  beamHeightAt: (p: Point, x: number, h: number) => number;
  segment: (a: Point, b: Point) => [number, number, number, number];
}

/** 构件沿斜梁方向、梁法向、东西向的范围转换到未施加东西坡度的模型坐标。 */
function beamBounds(
  { offsetAlongBeam }: JointBuildHelpers, origin: Point,
  along: [number, number], normal: [number, number], east: [number, number],
) {
  const bounds = new Box3();
  for (const du of along) for (const dn of normal) {
    const { x, y } = offsetAlongBeam(origin, du, dn);
    for (const z of east) bounds.expandByPoint(V(x, y, z));
  }
  return bounds;
}

/** 柱脚按底板取景，只截取台顶附近的混凝土，台高变化不缩小连接细节。 */
function buildPedestalPlanarJointSpec(sideIndex: number, { solution, layout, postWebZ }: JointBuildHelpers): PlanarDetail | null {
  const { pedestal: base, postSection: post, top: { x } } = layout.joints[sideIndex];
  if (!base) return null;

  const side = !solution.singlePost && sideIndex === 0 ? -1 : 1;
  const z = postWebZ + base.centerZ;
  const halfW = base.plateWidth / 2, halfD = base.plateDepth / 2;
  const plateTop = base.topY + base.plateThickness;
  const { diameter, projection } = FIX.pedestal.anchor;
  const wingX = x + side * (post.d / 2 + base.ribTopWidth * 0.75);
  const extentX = Math.max(halfW, post.d / 2 + base.ribBottomWidth);
  const extentZ = Math.max(halfD, post.f / 2 + base.ribBottomWidth);
  const postY = plateTop + Math.max(base.ribHeight, projection) + 32;
  const leaders: PlanarDetail['leaders'] = [
    [x + side * post.d / 4, postY, postY + 60, partLabel('立柱', post.name), postWebZ],
    [wingX, plateTop + base.ribHeight * 0.7, postY + 5, partLabel('加强筋', base.wingSpec, 3), z + base.ribThickness / 2],
  ];
  // 取靠近相机一角的真实孔位。截面超限未生成锚栓时不绘制锚栓引线。
  const hole = base.plateHoles.find(h => side * h.x > 0 && h.y > 0);
  if (hole) {
    leaders.push([x + hole.x, plateTop + projection * 0.75, postY - 50,
      `M${diameter} 锚栓 ×${base.plateHoles.length}`, z + hole.y]);
  }
  leaders.push(
    [x + side * halfW, base.topY + base.plateThickness / 2, base.topY + 5, partLabel('底板', base.plateSpec), z + halfD * 0.65],
    [x + side * (halfW + 15), base.topY, base.topY - 55, `水泥台高度 ${base.height} mm`, z + Math.min(halfD, base.depth / 2) * 0.9],
  );
  return {
    // 轴测时按正方体的宽边外移文字，避免宽底板的标注压住台座。
    labelSide: side, anchorX: x + side * (extentX + 115), zl: z - Math.max(extentX, extentZ),
    leaders,
    lines: [[x, base.topY - 35, x, postY + 15, postWebZ]],
    bounds: new Box3(
      V(x - extentX - 15, base.topY - base.ribHeight - 20, z - extentZ),
      V(x + extentX + 15, postY, z + extentZ),
    ),
  };
}

/** 桩口节点围绕顶紧栓和对穿栓取景，长桩及入土深度不影响放大比例。 */
function screwJoint(sideIndex: number, { solution, layout }: JointBuildHelpers): PlanarDetail {
  const { x, top, pileSection, postSection, baseKit, baseMount } = solution.screwPiles![sideIndex];
  const z = layout.zs.at(-1)!;
  const { set, through } = baseMount;
  const { seal } = baseKit;
  const labelSide = sideIndex ? -1 : 1;
  const sealLeaders: PlanarDetail['leaders'] = seal ? [
    [x + labelSide * (pileSection.d / 2 + seal.thickness), top + seal.bottomY / 2, top + 18, partLabel('橡胶垫圈', seal.spec) + ' · EPDM', z],
  ] : [];
  // 引线指向靠近相机的顶紧栓头和加强板外弧，避开对穿孔。
  const padAngle = labelSide * baseKit.pad.width / 3 / (through.seatRadius - baseKit.pad.thickness / 2);
  return {
    labelSide, anchorX: x + labelSide * 160, zl: z + 75,
    leaders: [
      [x, top + 55, top + 70, partLabel('立柱', postSection.name), z + postSection.d / 2],
      ...sealLeaders,
      [x, set.y, top - 40, boltLabel('screwSet', set.angles.length), z + set.seatRadius + set.stack + headOffset('screwSet')],
      [x + through.seatRadius * Math.sin(padAngle), through.y + baseKit.pad.height / 3, top - 78,
        partLabel('加强板', baseKit.pad.spec, through.angles.length), z + through.seatRadius * Math.cos(padAngle)],
      [x, through.y, top - 108, boltLabel('screwThrough'), z + through.seatRadius + boltProjection('screwThrough', through.stack)],
      [x, through.y - 45, top - 170, partLabel('螺旋桩', pileSection.name), z + pileSection.d / 2],
    ],
    lines: [[x, through.y - 65, x, top + 75, z]],
    bounds: new Box3(V(x - 75, through.y - 55, z - 80), V(x + 75, top + 60, z + 80)),
  };
}

function hoopJoint(sideIndex: number, { solution, layout, postWebZ }: JointBuildHelpers): PlanarDetail {
  const joint = layout.joints[sideIndex];
  const { xc: x, yc: y, side, postSection, Q, o } = joint;
  const { hoop } = solution.screwPiles![sideIndex];
  const z = layout.zs.at(-1)!;
  const leaders: PlanarDetail['leaders'] = [
    braceLeader(joint, postWebZ, 110, y + 144, solution.singlePost ? '前' : ''),
    [x, y + hoop.height / 4, y + 52, partLabel('抱箍 A+B', hoop.spec), z + postSection.d / 2 + hoop.thickness],
    [Q.x, Q.y, y - 18, boltLabel('postHoop', 2), z + hoop.faceA + headOffset('postHoop')],
    [x, y - 82, y - 92, partLabel('立柱', postSection.name), z + postSection.d / 2],
  ];
  if (o) leaders.splice(1, 0, braceLeader(o, postWebZ, 85, y + 98, solution.singlePost ? '后' : '外'));
  return {
    labelSide: -side, anchorX: x - side * 230, zl: z + 55, leaders,
    lines: [[x, y - 120, x, y + 155, z]],
    dims: [[x - hoop.pitch / 2, y, x + hoop.pitch / 2, y, 0, -55, String(hoop.pitch)]],
    bounds: new Box3(V(x - 175, y - 100, z - 75), V(x + 175, y + 145, z + 75)),
  };
}

function buildFootPlanarJointSpec(sideIndex: number, helpers: JointBuildHelpers): PlanarDetail {
  if (helpers.solution.screwPiles) return hoopJoint(sideIndex, helpers);
  const { layout, postWebZ } = helpers;
  const joint = layout.joints[sideIndex];
  const { postSection: post, splice } = joint;
  const postBolts = joint.mounts.filter(mount => mount.role === 'post');
  const [lowerPostBolt, upperPostBolt] = postBolts;
  const postBoltLabel = splice
    ? `${boltLabel('foot', postBolts.length)} · 共用孔距 ${joint.postBoltPitch} mm`
    : boltLabel('foot', joint.mounts.length);

  // 分装的两块板、钢桩和侧栓必须完整保留，连接板不一定对称于柱中线。
  const steel = splice?.pileSection ?? post;
  const plateZ = postWebZ + joint.pileWebOffset;
  const plateFaceZ = plateZ + joint.segments[0].thickness;
  const boltFaceZ = plateFaceZ + headOffset('foot');
  const bounds = new Box3(
    V(joint.top.x - steel.d / 2, splice?.postBottom ?? joint.yc - joint.hh, plateZ - steel.f),
    V(joint.top.x + steel.d / 2, splice?.pileTop ?? joint.yTop, plateZ),
  );
  for (const plate of joint.segments) {
    for (const [x, y] of plate.outline) bounds.expandByPoint(V(x, y, plateZ + plate.thickness));
  }

  function withPileLeaders(spec: PlanarDetail): PlanarDetail {
    if (!splice) return spec;
    const sideBolt = joint.sideMounts.find(mount => mount.side === spec.labelSide)!;
    const labelY = spec.leaders[spec.leaders.length - 1][2] - 50;
    spec.leaders.push(
      [sideBolt.headX, sideBolt.y, labelY, `侧面 ${boltLabel('pilePostSide', joint.sideMounts.length)} · 每侧 ${joint.sideMounts.length / 2} 颗`, postWebZ + sideBolt.dz],
      [sideBolt.headX, splice.pileTop, labelY - 50, `${partLabel('钢桩', splice.pileSection.name)} · 搭接 ${Math.round(splice.pileTop - splice.postBottom)} mm`, postWebZ + splice.pileWebOffset],
    );
    return spec;
  }

  if (joint.o) {
    // 同一立柱两侧的斜撑共用一个节点。单立柱的第二根是后斜撑。
    const opposite = joint.o;
    const plateBottomY = joint.yc - joint.hh;
    const anchorX = joint.xc - joint.side * (joint.extent + (helpers.solution.singlePost ? 180 : 60));
    const oppositePlateX = postBolts.at(-1)!.x;
    const labelTop = helpers.solution.singlePost ? joint.yc + (splice ? 185 : 140) : plateBottomY - 50;
    const labelY = (k: number) => labelTop - 48 * k;
    return withPileLeaders({
      labelSide: -joint.side,
      anchorX,
      leaders: [
        braceLeader(opposite, postWebZ, 170, labelY(0), helpers.solution.singlePost ? '后' : '外'),
        braceLeader(joint, postWebZ, 170, labelY(1), helpers.solution.singlePost ? '前' : ''),
        [joint.top.x, joint.yTop + 45, labelY(2), partLabel('立柱', post.name), postWebZ],
        [upperPostBolt.x, upperPostBolt.y, labelY(3), postBoltLabel, boltFaceZ],
        [oppositePlateX - joint.side * 30, joint.yc - 25, labelY(4),
          partLabel(joint.split ? '单面斜撑连接板' : '双面斜撑连接板', joint.spec, joint.plateCount), plateFaceZ],
        [opposite.Q.x, opposite.Q.y, labelY(5), `斜撑孔 · 孔心距端头 ${opposite.edge} mm`, plateFaceZ],
        [lowerPostBolt.x, lowerPostBolt.y, labelY(6), '长圆孔 · 双平垫、弹垫', boltFaceZ],
      ],
      lines: [
        [joint.xc, plateBottomY - 70, joint.xc, joint.yTop + 130],
        [joint.E.x - joint.ax * 40, joint.E.y - joint.ay * 40, joint.Q.x + joint.ax * 260, joint.Q.y + joint.ay * 260],
        [opposite.E.x - opposite.ax * 40, opposite.E.y - opposite.ay * 40, opposite.Q.x + opposite.ax * 260, opposite.Q.y + opposite.ay * 260],
      ],
      bounds,
    });
  }

  // 单面连接板：文字放在立柱另一侧
  return withPileLeaders({
    labelSide: -joint.side,
    anchorX: joint.xc - joint.side * (post.d / 2 + 50),
    leaders: [
      braceLeader(joint, postWebZ, 170, joint.yc + joint.hh + 70),
      [joint.top.x, joint.yc + joint.hh + 45, joint.yc + joint.hh + 15, partLabel('立柱', post.name), postWebZ],
      [upperPostBolt.x, upperPostBolt.y, joint.yc + 40, postBoltLabel, boltFaceZ],
      [joint.xc + joint.side * 45, joint.yc + 10, joint.yc - 20, partLabel('斜撑连接板', joint.spec), plateFaceZ],
      [joint.Q.x, joint.Q.y, joint.yc - 80, `斜撑孔 · 孔心距端头 ${joint.edge} mm`, plateFaceZ],
      [lowerPostBolt.x, lowerPostBolt.y, joint.yc - 130, '长圆孔 · 双平垫、弹垫', boltFaceZ],
    ],
    lines: [
      [joint.xc, joint.yc - joint.hh - 70, joint.xc, joint.yc + joint.hh + 130],
      [joint.E.x - joint.ax * 40, joint.E.y - joint.ay * 40, joint.Q.x + joint.ax * 260, joint.Q.y + joint.ay * 260],
    ],
    bounds,
  });
}

function buildTopPlanarJointSpec(sideIndex: number, helpers: JointBuildHelpers): PlanarDetail {
  const { solution, layout, postWebZ, offsetAlongBeam, beamHeightAt, segment } = helpers;
  const { postSection: post, top: node, postTop: postTopY } = layout.joints[sideIndex];
  const labelSide = sideIndex ? 1 : -1;
  const anchorX = node.x + labelSide * (post.d / 2 + 140);
  if (solution.screwPiles) {
    const z = layout.zs.at(-1)!;
    const { x, y, along } = node;
    const beam = solution.along(along);
    const { hinge } = solution.screwPiles[sideIndex];
    const beamBolt = JOINT_FASTENER_RULES[hinge.beamBolt];
    const headToTip = beamBolt.length - beamBolt.flatWasher.thickness - hinge.thickness;
    const flange = offsetAlongBeam(beam, hinge.beamOffsets[labelSide < 0 ? 0 : 1], headToTip - solution.hBeamTop);
    return {
      labelSide, anchorX, zl: z + 70,
      leaders: [
        [beam.x, beam.y, y + 176, partLabel('斜梁', solution.sections.beam.name), postWebZ + solution.sections.beam.t],
        [flange.x, flange.y, y + 120, boltLabel(hinge.beamBolt, 2), z],
        [x, y + 30, y + 64, partLabel('铰链连接器', hinge.spec), z + hinge.width / 2],
        [x, y, y + 8, boltLabel(hinge.postBolt), z + node.dz + boltProjection(hinge.postBolt, node.stack)],
        [x, y - 54, y - 55, partLabel('立柱', post.name), z + post.d / 2],
      ],
      lines: [[x, y - 105, x, postTopY + 35, z]],
      bounds: beamBounds(helpers, beam, [-145, 145], [-solution.hBeamTop - 145, solution.hBeamTop], [z - 75, z + 75]),
    };
  }
  const firstLabelY = beamHeightAt(node, anchorX, -solution.hBeamTop) - 45;
  const beamPoint = offsetAlongBeam(node, labelSide * 130, 0);

  return {
    labelSide,
    anchorX,
    leaders: [
      [beamPoint.x, beamPoint.y, firstLabelY, partLabel('斜梁', solution.sections.beam.name), postWebZ + node.dz],
      [node.x - post.d / 2 + 15, postTopY - 4, firstLabelY - 65, `柱顶平切 · 孔心距柱顶 ${FIX.postTopHole} mm`, postWebZ],
      [node.x, node.y, firstLabelY - 130, boltLabel('top') + ' · 双平垫、弹垫', postWebZ + node.dz + boltProjection('top', node.stack)],
      [node.x, node.y - 16, firstLabelY - 195, '立柱竖向长圆孔', postWebZ],
      [node.x, node.y - 190, firstLabelY - 260, partLabel('立柱', post.name), postWebZ],
    ],
    lines: [[node.x, node.y - 280, node.x, postTopY + 70], segment(offsetAlongBeam(node, -320, 0), offsetAlongBeam(node, 320, 0))],
    dims: [[node.x, postTopY, node.x, node.y, -labelSide * (post.d / 2 + 60), 0, `${FIX.postTopHole}`]],
    bounds: new Box3(
      V(node.x - 150, node.y - solution.hBeamTop, postWebZ - post.f),
      V(node.x + 150, Math.max(postTopY, node.y + solution.hBeamTop), postWebZ + solution.sections.beam.f),
    ),
  };
}

function buildBraceTopPlanarJointSpec(sideIndex: number, helpers: JointBuildHelpers): PlanarDetail {
  const { solution, layout, postWebZ, offsetAlongBeam, beamHeightAt, segment } = helpers;
  // 斜撑上端按前后两根构件定位，单立柱只有一个柱脚节点。
  const joint = solution.braceMembers[sideIndex];
  const { section: brace, T: braceTop, end } = joint;
  const labelSide = solution.singlePost ? (sideIndex ? 1 : -1) : layout.joints[sideIndex].side;
  const bracePrefix = solution.singlePost ? (sideIndex ? '后' : '前') : '';
  const anchorX = braceTop.x + labelSide * 260;
  const firstLabelY = beamHeightAt(braceTop, anchorX, -solution.hBeamTop) - 45;
  const beamPoint = offsetAlongBeam(braceTop, labelSide * 170, 0);

  return {
    labelSide,
    anchorX,
    leaders: [
      [beamPoint.x, beamPoint.y, firstLabelY, partLabel('斜梁', solution.sections.beam.name), postWebZ + solution.sections.beam.t],
      [end.x, end.y, firstLabelY - 65, `斜撑端头平切 · 孔心距端头 ${joint.edge} mm`, postWebZ + end.dz],
      [braceTop.x, braceTop.y, firstLabelY - 130, boltLabel('btop') + ' · 双平垫、弹垫', postWebZ + braceTop.dz - boltProjection('btop', braceTop.stack)],
      braceLeader(joint, postWebZ, -230, firstLabelY - 195, bracePrefix),
    ],
    lines: [
      segment(offsetAlongBeam(braceTop, -340, 0), offsetAlongBeam(braceTop, 340, 0)),
      [braceTop.x + joint.ax * 80, braceTop.y + joint.ay * 80, braceTop.x - joint.ax * 380, braceTop.y - joint.ay * 380],
    ],
    bounds: new Box3(
      V(braceTop.x - 170, braceTop.y - solution.hBeamTop, postWebZ - brace.f),
      V(braceTop.x + 170, braceTop.y + solution.hBeamTop, postWebZ + solution.sections.beam.f),
    ),
  };
}

function moduleHeadWasher(serrated: boolean) {
  return serrated ? 3 * SERRATED_WASHER.thickness : BOLT_DIMENSIONS[8].washerThickness;
}

const clampHeadOffset = BOLT_DIMENSIONS[8].washerThickness + M8_SOCKET_HEAD.height - M8_SOCKET_HEAD.recessDepth;

function buildClipPlanarJointSpec(
  sideIndex: number, helpers: JointBuildHelpers, frame: Matrix4, rail: Matrix4, labelPlaneZ: number,
): PlanarJointSpec {
  const { solution, parameters, layout, clamp, postWebZ, offsetAlongBeam, beamHeightAt, segment } = helpers;
  const { beam, purlin } = solution.sections;
  const clip = layout.purlinClip;
  const along = solution.purlins[sideIndex ? solution.purlins.length - 1 : 0];
  const purlinOrigin = solution.along(along);
  const anchorX = purlinOrigin.x + 220;
  const { dz, webDu, web, direct } = layout.purlinJoints.clip;
  const east = layout.zs.at(-1)!;
  const boltZ = east + dz;
  const bounds = beamBounds(helpers, purlinOrigin, [webDu - clip.base, Math.max(purlin.f / 2, webDu)],
    [-solution.hBeamTop, solution.hBeamTop + Math.max(clip.height, purlin.d)],
    [boltZ - clip.width / 2, boltZ + clip.width / 2]);
  // 檩托在榀上，檩条和组件则各自顺坡。把它们的实际落点换回同一榀的标注坐标。
  const inverse = frame.clone().invert();
  const inFrame = (p: Point, placement: Matrix4, z = east) =>
    V(p.x, p.y, z).applyMatrix4(placement).applyMatrix4(inverse).multiplyScalar(1 / MM);
  const column = Math.round((east + layout.arrW / 2 - parameters.modW / 2) / layout.pitchEW);
  const panelStart = -layout.arrW / 2 + Math.max(0, Math.min(layout.cols - 1, column)) * layout.pitchEW;
  const panelZ = Math.max(panelStart, Math.min(panelStart + parameters.modW, east));
  const panel = inFrame(offsetAlongBeam(purlinOrigin, 160, solution.hModBot + parameters.modT), moduleMatrix(solution, layout.ew), panelZ);
  const webPoint = inFrame(offsetAlongBeam(purlinOrigin, -purlin.f / 2, solution.hModBot - 8), rail);
  const parts: LeaderPart[] = [
    [panel, moduleLabel(parameters), panel.z],
    [webPoint, partLabel('檩条', purlin.name), webPoint.z],
    [offsetAlongBeam(purlinOrigin, webDu - clip.t / 2, solution.hBeamTop + clip.height - 8), partLabel('檩托', clip.name), boltZ],
    [offsetAlongBeam(purlinOrigin, web.du - web.stack - headOffset('clipWeb'), solution.hBeamTop + web.dn), boltLabel('clipWeb', 2) + ' · 双平垫、弹垫', boltZ],
    ...(direct ? [[offsetAlongBeam(purlinOrigin, direct.du, solution.hBeamTop + direct.dn + direct.stack + headOffset('purlinBeam')), boltLabel('purlinBeam') + ' · 翼缘连接', boltZ]] satisfies LeaderPart[] : []),
    [solution.along(Math.max(20, along - 220)), partLabel('斜梁', beam.name), postWebZ + beam.t],
  ];
  const firstLabelY = beamHeightAt(purlinOrigin, anchorX, -solution.hBeamTop) - 35;

  const spec = planarSpec({
    labelSide: 1,
    anchorX,
    leaders: parts.map(([p, text, tipZ], k) => [p.x, p.y, firstLabelY - 45 * (!clamp && k > 0 ? k + 1 : k), text, tipZ]),
    lines: [
      segment(offsetAlongBeam(purlinOrigin, -320, 0), offsetAlongBeam(purlinOrigin, 320, 0)),
      segment(offsetAlongBeam(purlinOrigin, 0, solution.hBeamTop - 30), offsetAlongBeam(purlinOrigin, 0, solution.hModBot + parameters.modT + 60)),
    ],
    bounds,
  }, frame, labelPlaneZ);
  // 安装孔跟随组件边框，可能离檩托较远。只标注裁切范围内最近的螺栓，不扩大节点。
  if (!clamp) {
    const clipBounds = jointClipBounds(spec.clip);
    let nearest: Vector3 | undefined;
    for (const mount of layout.moduleMounts) {
      const serrated = sideIndex === 1 && !!parameters.serratedWasher && mount.side === 1;
      const projection = JOINT_FASTENER_RULES.module.length - mount.stack - moduleHeadWasher(serrated);
      const p = offsetAlongBeam(purlinOrigin, 0, solution.hModBot - purlin.t - projection);
      const tip = V(p.x, p.y, mount.z).applyMatrix4(rail);
      if (!clipBounds.containsPoint(tip)) continue;
      if (!nearest || tip.distanceToSquared(spec.clip.center) < nearest.distanceToSquared(spec.clip.center)) nearest = tip;
    }
    if (nearest) {
      const tip = nearest.applyMatrix4(inverse).multiplyScalar(1 / MM);
      spec.leaders.splice(1, 0, [tip.x, tip.y, firstLabelY - 45, boltLabel('module'), tip.z]);
    }
  }
  return spec;
}

function buildModPlanarJointSpec(sideIndex: number, helpers: JointBuildHelpers): PlanarDetail {
  const { solution, parameters, layout, clamp, offsetAlongBeam, beamHeightAt, segment } = helpers;
  const mount = layout.moduleJoint;
  if (clamp && mount.kind === 'clampSide') return buildSidePlanarJointSpec(sideIndex, clamp, helpers);
  const { purlin } = solution.sections;
  const purlinOrigin = solution.along(solution.purlins[sideIndex ? solution.purlins.length - 1 : 0]);
  const anchorX = purlinOrigin.x + 70;
  const firstLabelY = beamHeightAt(purlinOrigin, anchorX, solution.hBeamTop) - 35 - 45 * (clamp ? 3 : 2);
  const head = solution.hModBot - purlin.t + mount.stack;
  const serrated = sideIndex === 1 && !!parameters.serratedWasher && mount.side === 1;
  const washerLabel = serrated ? ' · 锯齿垫圈' : '';
  const headTip = head + (clamp ? clampHeadOffset : moduleHeadWasher(serrated) + BOLT_DIMENSIONS[8].headHeight);
  const top = solution.hModBot + parameters.modT;
  const panelZ = mount.z - (clamp ? clamp.mid.width / 2 + CLAMP_PROFILE.mid.press : 0);
  const parts: LeaderPart[] = [
    [offsetAlongBeam(purlinOrigin, 60, top), `${moduleLabel(parameters)} · 间隙 ${FIX.modGapEW} mm`, panelZ],
    ...(clamp
      ? [
          [offsetAlongBeam(purlinOrigin, 0, top + CLAMP_PROFILE.mid.top), partLabel('中压块', clamp.mid.name), mount.z - clamp.mid.width / 2 - CLAMP_PROFILE.mid.press / 2],
          [offsetAlongBeam(purlinOrigin, 0, headTip), `${clamp.bolt.name} 内六角螺栓`],
        ] satisfies LeaderPart[]
      : [[offsetAlongBeam(purlinOrigin, 0, headTip), boltLabel('module') + washerLabel]] satisfies LeaderPart[]),
    [offsetAlongBeam(purlinOrigin, -purlin.f / 2, solution.hBeamTop + purlin.d / 2), partLabel('檩条', purlin.name)],
  ];

  return {
    labelSide: 1,
    anchorX,
    zl: mount.z,
    leaders: parts.map(([p, text, tipZ], k) => [p.x, p.y, firstLabelY + 45 * (parts.length - 1 - k), text, tipZ]),
    lines: [segment(offsetAlongBeam(purlinOrigin, 0, solution.hBeamTop - 30), offsetAlongBeam(purlinOrigin, 0, solution.hModBot + parameters.modT + 60))],
    bounds: beamBounds(helpers, purlinOrigin, [-purlin.f / 2, purlin.f / 2],
      [solution.hBeamTop, top], [mount.z - 60, mount.z + 60]),
  };
}

function buildSidePlanarJointSpec(sideIndex: number, clamp: ClampSpec, helpers: JointBuildHelpers): PlanarDetail {
  const { solution, parameters, layout, offsetAlongBeam, beamHeightAt, segment } = helpers;
  const { purlin } = solution.sections;
  const purlinOrigin = solution.along(solution.purlins[sideIndex ? solution.purlins.length - 1 : 0]);
  const anchorX = purlinOrigin.x + 70;
  const firstLabelY = beamHeightAt(purlinOrigin, anchorX, solution.hBeamTop) - 35 - 45 * 3;
  const edgeProfile = CLAMP_PROFILE.side;
  const arrayEdgeZ = layout.arrW / 2;
  const top = solution.hModBot + parameters.modT;
  const { z: boltZ, stack } = layout.moduleMounts.find(mount => mount.kind === 'clampSide' && mount.side === 1)!;
  const head = solution.hModBot - purlin.t + stack;
  const parts: LeaderPart[] = [
    [offsetAlongBeam(purlinOrigin, 60, top), moduleLabel(parameters), arrayEdgeZ - 60],
    [offsetAlongBeam(purlinOrigin, 0, solution.hModBot + clamp.edge.height), partLabel('边压块', clamp.edge.name), arrayEdgeZ + edgeProfile.wall / 2],
    [offsetAlongBeam(purlinOrigin, 0, head + clampHeadOffset), `${clamp.bolt.name} 内六角螺栓`],
    [offsetAlongBeam(purlinOrigin, -purlin.f / 2, solution.hBeamTop + purlin.d / 2), `${partLabel('檩条', purlin.name)} · 伸出组件 ${layout.purlinExt} mm`],
  ];

  return {
    labelSide: 1,
    anchorX,
    zl: boltZ,
    leaders: parts.map(([p, text, tipZ], k) => [p.x, p.y, firstLabelY + 45 * (parts.length - 1 - k), text, tipZ]),
    lines: [segment(offsetAlongBeam(purlinOrigin, 0, solution.hBeamTop - 30), offsetAlongBeam(purlinOrigin, 0, top + 60))],
    bounds: beamBounds(helpers, purlinOrigin, [-purlin.f / 2, purlin.f / 2],
      [solution.hBeamTop, solution.hModBot + clamp.edge.height], [arrayEdgeZ - 60, layout.purlinLen / 2]),
  };
}

function buildSpliceJointSpec(t: number, placement: Matrix4, { solution, layout, offsetAlongBeam }: JointBuildHelpers): LocalJointSpec {
  const { purlin } = solution.sections;
  const splice = layout.purlinConnector!;
  const z = layout.cuts.positions.at(-1)!;
  const { c, s } = solution;
  const webCenter = offsetAlongBeam(solution.along(t), -purlin.f / 2, solution.hBeamTop + purlin.d / 2);
  // 接缝腹板中心为原点，+X 沿檩条向东，+Y 沿腹板向上，+Z 指向腹板外侧。
  const matrix = new Matrix4().makeBasis(EZ, new Vector3(-s, c, 0), new Vector3(-c, -s, 0))
    .setPosition(V(webCenter.x, webCenter.y, z)).premultiply(placement);
  const half = splice.length / 2, height = Math.max(splice.d, purlin.d) / 2;
  const bounds = new Box3(V(-half, -height, -Math.max(purlin.f, splice.f - splice.t)), V(half, height, splice.t));
  const mounts = layout.purlinJoints.splice;
  // 轴测和正视都能看到腹板外侧的螺栓头，下翼缘螺栓容易被连接件遮挡。
  const web = mounts.find(mount => mount.face === 'web' && mount.dz > 0)!;
  const headZ = web.stack - web.du + headOffset('splice');
  const centerLine = purlin.d / 2 + 40;

  return {
    clip: jointClipFromBounds(bounds, 45, matrix),
    matrix, isoDirection: [0.52, 0.52, 1],
    labelSide: 1, anchorX: half + 110, zl: 0,
    leaders: [
      [-half - 15, purlin.d / 3, 110, partLabel('檩条 1', purlin.name)],
      [0, purlin.d / 8, 55, `檩条接缝 ${PURLIN_CUT_RULES.gap} mm`],
      [half + 15, 0, 0, partLabel('檩条 2', purlin.name)],
      [half * 0.7, -splice.d / 4, -55, partLabel('檩条连接件', splice.name), splice.t],
      [web.dz, web.dn, -110, boltLabel('splice', mounts.length) + ' · 双平垫、弹垫', headZ],
    ],
    lines: [[0, -centerLine, 0, centerLine]],
  };
}

/** 生成前后两侧的节点详图规格与默认标注平面（mm）。 */
export function buildJointSpecs(parameters: ModelParameters, solution: Solution, layout: MemberLayout) {
  const clamp = layout.clampSpec;
  const eastFrameZ = layout.zs[layout.zs.length - 1];
  const postWebZ = eastFrameZ + solution.postWebZ;
  const labelPlaneZ = postWebZ; // 默认中心线与榀的连接腹板共面
  const cosTilt = solution.c;
  const tanTilt = solution.s / cosTilt;

  const helpers: JointBuildHelpers = {
    solution,
    parameters,
    layout,
    clamp,
    postWebZ,
    offsetAlongBeam: (p, du, dn) => ({ x: p.x + solution.c * du - solution.s * dn, y: p.y + solution.s * du + solution.c * dn }),
    beamHeightAt: (p, x, h) => p.y + (x - p.x) * tanTilt + h / cosTilt,
    segment: (a, b) => [a.x, a.y, b.x, b.y],
  };

  const specs: JointSpecs = {
    pedestal: [],
    screw: [],
    foot: [],
    top: [],
    btop: [],
    clip: [],
    mod: [],
    side: [],
    splice: [],
    ...createTieJointSpecs(solution, layout, solution.sections),
  };

  // 支架节点随东榀整体平移，压块及接头随通长檩条顺坡，和构件安装使用同一变换。
  const frame = ewMatrix(layout.ew, eastFrameZ);
  for (const sideIndex of [0, 1]) {
    const t = solution.purlins[sideIndex ? solution.purlins.length - 1 : 0];
    const purlin = purlinMatrix(solution, layout.ew, t);
    if (solution.singlePost && sideIndex === 1) {
      // 从其它节点切换过来时可能保留后侧选择，柱顶、柱脚都指向同一根柱。
      if (specs.pedestal.length) specs.pedestal.push(specs.pedestal[0]);
      if (specs.screw.length) specs.screw.push(specs.screw[0]);
      specs.foot.push(specs.foot[0]);
      specs.top.push(specs.top[0]);
    } else {
      const pedestal = buildPedestalPlanarJointSpec(sideIndex, helpers);
      if (pedestal) specs.pedestal.push(planarSpec(pedestal, frame, labelPlaneZ));
      if (solution.screwPiles) specs.screw.push(planarSpec(screwJoint(sideIndex, helpers), frame, labelPlaneZ));
      specs.foot.push(planarSpec(buildFootPlanarJointSpec(sideIndex, helpers), frame, labelPlaneZ));
      specs.top.push(planarSpec(buildTopPlanarJointSpec(sideIndex, helpers), frame, labelPlaneZ));
    }
    specs.btop.push(planarSpec(buildBraceTopPlanarJointSpec(sideIndex, helpers), frame, labelPlaneZ));
    specs.clip.push(buildClipPlanarJointSpec(sideIndex, helpers, frame, purlin, labelPlaneZ));
    specs.mod.push(planarSpec(buildModPlanarJointSpec(sideIndex, helpers), purlin, labelPlaneZ));
    if (clamp) specs.side.push(planarSpec(buildSidePlanarJointSpec(sideIndex, clamp, helpers), purlin, labelPlaneZ));
    if (layout.purlinConnector && layout.cuts.positions.length) {
      specs.splice.push(buildSpliceJointSpec(t, purlin, helpers));
    }
  }

  return { specs, labelPlaneZ };
}
