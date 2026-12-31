import { Box3, Matrix4, Vector3 } from 'three';
import type { ModelParameters } from '../domain/design-types.ts';
import type { MemberLayout } from '../domain/member-layout.ts';
import type { Solution } from '../domain/solve.ts';
import type { LocalJointSpec, PlanarJointSpec, JointSpecs } from '../model/joint-view-types.ts';
import { BOLT_DIMENSIONS, fastenerLabel, hingeBeamLabel, JOINT_FASTENER_RULES } from '../domain/specs/fastener-spec.ts';
import { FIX, PURLIN_CUT_RULES } from '../config/engineering-rules.ts';
import { CLAMP_PROFILE, type ClampSpec } from '../domain/specs/clamp-spec.ts';
import { EZ, V, ewMatrix } from '../model/geometry/core.ts';
import { purlinMatrix } from '../model/geometry/purlin-placement.ts';
import { jointClipFromBounds } from './joint-clipping.ts';
import { createTieJointSpecs } from './tie-joint-spec.ts';

type Point = { x: number; y: number };
type LeaderPart = [point: Point, label: string, z?: number];
type PlanarDetail = Omit<PlanarJointSpec, 'clip' | 'matrix'> & { bounds: Box3 };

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
    [x + side * post.d / 4, postY, postY + 60, `立柱 ${post.name}`, postWebZ],
    [wingX, plateTop + base.ribHeight * 0.7, postY + 5, `加强筋 ${base.wingSpec} ×3`, z + base.ribThickness / 2],
  ];
  // 取靠近相机一角的真实孔位。截面超限未生成锚栓时不绘制锚栓引线。
  const hole = base.plateHoles.find(h => side * h.x > 0 && h.y > 0);
  if (hole) {
    leaders.push([x + hole.x, plateTop + projection * 0.75, postY - 50,
      `M${diameter} 锚栓 ×${base.plateHoles.length}`, z + hole.y]);
  }
  leaders.push(
    [x + side * halfW, base.topY + base.plateThickness / 2, base.topY + 5, `底板 ${base.plateSpec}`, z + halfD * 0.65],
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
    [x + labelSide * (pileSection.d / 2 + seal.thickness), top + seal.bottomY / 2, top + 18, `EPDM 橡胶垫圈 ${seal.spec}`, z],
  ] : [];
  // 引线指向靠近相机的顶紧栓头和加强板外弧，避开对穿孔。
  const padAngle = labelSide * baseKit.pad.width / 3 / (through.seatRadius - baseKit.pad.thickness / 2);
  return {
    labelSide, anchorX: x + labelSide * 160, zl: z + 75, arrowLength: 6,
    leaders: [
      [x, top + 55, top + 70, `立柱 ${postSection.name}`, z + postSection.d / 2],
      ...sealLeaders,
      [x, set.y, top - 40, `${fastenerLabel('screwSet')} 顶紧螺栓 ×${set.angles.length}`, z + set.seatRadius + set.stack],
      [x + through.seatRadius * Math.sin(padAngle), through.y + baseKit.pad.height / 3, top - 78,
        `加强板 ${baseKit.pad.spec} ×${through.angles.length}`, z + through.seatRadius * Math.cos(padAngle)],
      [x, through.y, top - 108, `${fastenerLabel('screwThrough')} 对穿螺栓及螺母`, z + through.seatRadius],
      [x, through.y - 45, top - 170, `螺旋桩 ${pileSection.name}`, z + pileSection.d / 2],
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
  const { washerThickness, headHeight } = BOLT_DIMENSIONS[JOINT_FASTENER_RULES.postHoop.diameter];
  // 从 B 片外表面到斜梁腹板插值，箭头跟随内、外斜撑的实际倾斜方向。
  const braceLeader = ({ Q, T, ax, ay, section }: Solution['braceMembers'][number],
    distance: number, labelY: number, prefix: string): PlanarDetail['leaders'][number] => {
    const startZ = z - hoop.faceB;
    const along = distance / Math.hypot(T.x - Q.x, T.y - Q.y);
    return [Q.x + ax * distance, Q.y + ay * distance, labelY, `${prefix}斜撑 ${section.name}`,
      startZ + along * (postWebZ - startZ)];
  };
  const leaders: PlanarDetail['leaders'] = [
    braceLeader(joint, 110, y + 144, solution.singlePost ? '前' : ''),
    [x, y + hoop.height / 4, y + 52, `A+B 抱箍 ${hoop.spec}`, z + postSection.d / 2 + hoop.thickness],
    [Q.x, Q.y, y - 18, `${fastenerLabel('postHoop')} 外六角螺栓及螺母 ×2`, z + hoop.faceA + washerThickness + headHeight],
    [x, y - 82, y - 92, `立柱 ${postSection.name}`, z + postSection.d / 2],
  ];
  if (o) leaders.splice(1, 0, braceLeader(o, 85, y + 98, solution.singlePost ? '后' : '外'));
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
  const { postSection: post, section: brace, splice } = joint;
  const postBolts = joint.mounts.filter(mount => mount.role === 'post');
  const [lowerPostBolt, upperPostBolt] = postBolts;
  const boltLabel = splice
    ? `正面共用 ${fastenerLabel('foot')} ×${postBolts.length}，孔距 ${joint.postBoltPitch} mm`
    : `${fastenerLabel('foot')} 外六角螺栓及螺母 ×${joint.mounts.length}`;

  // 分装的两块板、钢桩和侧栓必须完整保留，连接板不一定对称于柱中线。
  const steel = splice?.pileSection ?? post;
  const plateZ = postWebZ + joint.pileWebOffset;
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
      [sideBolt.headX, sideBolt.y, labelY, `侧面 ${fastenerLabel('pilePostSide')}，两侧各 ${joint.sideMounts.length / 2} 颗`, postWebZ + sideBolt.dz],
      [sideBolt.headX, splice.pileTop, labelY - 50, `钢桩 ${splice.pileSection.name}，搭接 ${Math.round(splice.pileTop - splice.postBottom)} mm`, postWebZ + splice.pileWebOffset],
    );
    return spec;
  }

  if (joint.o) {
    // 同一立柱两侧的斜撑共用一个节点。单立柱的第二根是后斜撑。
    const opposite = joint.o;
    const firstBraceLabel = helpers.solution.singlePost ? '前斜撑' : '斜撑';
    const secondBraceLabel = helpers.solution.singlePost ? '后斜撑' : '外斜撑';
    const plateBottomY = joint.yc - joint.hh;
    const anchorX = joint.xc - joint.side * (joint.extent + (helpers.solution.singlePost ? 180 : 60));
    const oppositePlateX = postBolts.at(-1)!.x;
    const labelTop = helpers.solution.singlePost ? joint.yc + (splice ? 185 : 140) : plateBottomY - 50;
    const labelY = (k: number) => labelTop - 48 * k;
    return withPileLeaders({
      labelSide: -joint.side,
      anchorX,
      leaders: [
        [opposite.Q.x + opposite.ax * 170, opposite.Q.y + opposite.ay * 170, labelY(0), `${secondBraceLabel} ${opposite.section.name}`],
        [joint.Q.x + joint.ax * 170, joint.Q.y + joint.ay * 170, labelY(1), `${firstBraceLabel} ${brace.name}`],
        [joint.xc, joint.yTop + 45, labelY(2), `立柱 ${post.name}`],
        [upperPostBolt.x, upperPostBolt.y, labelY(3), boltLabel],
        [oppositePlateX - joint.side * 30, joint.yc - 25, labelY(4), `${joint.split ? '两侧单面斜撑连接板' : '双面斜撑连接板'} ${joint.spec}`],
        [opposite.Q.x, opposite.Q.y, labelY(5), `斜撑孔，孔心到斜撑端头 ${opposite.edge}`],
        [lowerPostBolt.x, lowerPostBolt.y, labelY(6), '两面平垫，螺母侧弹垫；长圆孔'],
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
      [joint.Q.x + joint.ax * 170, joint.Q.y + joint.ay * 170, joint.yc + joint.hh + 70, `斜撑 ${brace.name}`],
      [joint.xc, joint.yc + joint.hh + 45, joint.yc + joint.hh + 15, `立柱 ${post.name}`],
      [upperPostBolt.x, upperPostBolt.y, joint.yc + 40, boltLabel],
      [joint.xc + joint.side * 45, joint.yc + 10, joint.yc - 20, `斜撑连接板 ${joint.spec}`],
      [joint.Q.x, joint.Q.y, joint.yc - 80, `斜撑孔，孔心到斜撑端头 ${joint.edge}`],
      [lowerPostBolt.x, lowerPostBolt.y, joint.yc - 130, '两面平垫，螺母侧弹垫；长圆孔'],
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
    const flange = offsetAlongBeam(beam, hinge.beamOffsets[labelSide < 0 ? 0 : 1], -solution.hBeamTop);
    return {
      labelSide, anchorX, zl: z + 70, arrowLength: 7,
      leaders: [
        [beam.x, beam.y, y + 176, `斜梁 ${solution.sections.beam.name}`, postWebZ],
        [flange.x, flange.y, y + 120, `${hingeBeamLabel(hinge.beamBolt)}螺栓及螺母 ×2`, z],
        [x, y + 30, y + 64, `铰链连接器 ${hinge.spec}`, z + hinge.width / 2],
        [x, y, y + 8, `${fastenerLabel(hinge.postBolt)} 外六角螺栓及螺母`, z + hinge.width / 2 + 10],
        [x, y - 54, y - 55, `立柱 ${post.name}`, z + post.d / 2],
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
      [beamPoint.x, beamPoint.y, firstLabelY, `斜梁 ${solution.sections.beam.name}`],
      [node.x - post.d / 2 + 15, postTopY - 4, firstLabelY - 65, `柱顶平切，孔心距柱顶 ${FIX.postTopHole}`],
      [node.x, node.y, firstLabelY - 130, `${fastenerLabel('top')} 外六角螺栓（平垫 + 弹垫）`],
      [node.x, node.y - 16, firstLabelY - 195, '立柱上竖向长圆孔'],
      [node.x, node.y - 190, firstLabelY - 260, `立柱 ${post.name}`],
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
  const braceLabel = solution.singlePost ? (sideIndex ? '后斜撑' : '前斜撑') : '斜撑';
  const anchorX = braceTop.x + labelSide * 260;
  const firstLabelY = beamHeightAt(braceTop, anchorX, -solution.hBeamTop) - 45;
  const beamPoint = offsetAlongBeam(braceTop, labelSide * 170, 0);

  return {
    labelSide,
    anchorX,
    leaders: [
      [beamPoint.x, beamPoint.y, firstLabelY, `斜梁 ${solution.sections.beam.name}`],
      [end.x, end.y, firstLabelY - 65, `斜撑端头平切，孔心到端头 ${joint.edge}`],
      [braceTop.x, braceTop.y, firstLabelY - 130, `${fastenerLabel('btop')} 外六角螺栓（平垫 + 弹垫）`],
      [braceTop.x - joint.ax * 230, braceTop.y - joint.ay * 230, firstLabelY - 195, `${braceLabel} ${brace.name}`],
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

function buildClipPlanarJointSpec(sideIndex: number, helpers: JointBuildHelpers): PlanarDetail {
  const { solution, parameters, layout, clamp, postWebZ, offsetAlongBeam, beamHeightAt, segment } = helpers;
  const { beam, purlin } = solution.sections;
  const clip = layout.purlinClip;
  const along = solution.purlins[sideIndex ? solution.purlins.length - 1 : 0];
  const purlinOrigin = solution.along(along);
  const anchorX = purlinOrigin.x + 220;
  const { dz, webDu, web, direct } = layout.purlinJoints.clip;
  const boltZ = layout.zs.at(-1)! + dz;
  const bounds = beamBounds(helpers, purlinOrigin, [webDu - clip.base, Math.max(purlin.f / 2, webDu)],
    [-solution.hBeamTop, solution.hBeamTop + Math.max(clip.height, purlin.d)],
    [boltZ - clip.width / 2, boltZ + clip.width / 2]);
  const parts: LeaderPart[] = [
    [offsetAlongBeam(purlinOrigin, 160, solution.hModBot + parameters.modT / 2), `组件 ${parameters.modL}×${parameters.modW}×${parameters.modT}`],
    ...(clamp ? [] : [[offsetAlongBeam(purlinOrigin, 0, solution.hModBot - purlin.t - 4), `${fastenerLabel('module')} 外六角螺栓 + 螺母`]] satisfies LeaderPart[]),
    [offsetAlongBeam(purlinOrigin, -purlin.f / 2, solution.hModBot - 8), `檩条 ${purlin.name}`, layout.zs.at(-1)],
    [offsetAlongBeam(purlinOrigin, webDu - clip.t / 2, solution.hBeamTop + clip.height - 8), `檩托 ${clip.name}`, boltZ],
    [offsetAlongBeam(purlinOrigin, web.du - web.stack, solution.hBeamTop + web.dn), `${fastenerLabel('clipWeb')} 螺栓 ×2（平垫 + 弹垫）`, boltZ],
    ...(direct ? [[offsetAlongBeam(purlinOrigin, direct.du, solution.hBeamTop), `${fastenerLabel('purlinBeam')}：檩条下翼缘—斜梁上翼缘`, boltZ]] satisfies LeaderPart[] : []),
    [solution.along(Math.max(20, along - 220)), `斜梁 ${beam.name}`, postWebZ],
  ];
  const firstLabelY = beamHeightAt(purlinOrigin, anchorX, -solution.hBeamTop) - 35 - 45 * (parts.length - 1);

  return {
    labelSide: 1,
    anchorX,
    leaders: parts.map(([p, text, tipZ], k) => [p.x, p.y, firstLabelY + 45 * (parts.length - 1 - k), text, tipZ]),
    lines: [
      segment(offsetAlongBeam(purlinOrigin, -320, 0), offsetAlongBeam(purlinOrigin, 320, 0)),
      segment(offsetAlongBeam(purlinOrigin, 0, solution.hBeamTop - 30), offsetAlongBeam(purlinOrigin, 0, solution.hModBot + parameters.modT + 60)),
    ],
    bounds,
  };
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
  const washerLabel = sideIndex === 1 && parameters.serratedWasher ? ' + 锯齿垫圈' : '';
  const top = solution.hModBot + parameters.modT;
  const parts: LeaderPart[] = [
    [offsetAlongBeam(purlinOrigin, 60, top), `组件 ${parameters.modL}×${parameters.modW}×${parameters.modT}，缝 ${FIX.modGapEW}`],
    ...(clamp
      ? [
          [offsetAlongBeam(purlinOrigin, 0, top + CLAMP_PROFILE.mid.top), `中压块 ${clamp.mid.name}`, mount.z - clamp.mid.width / 2 - CLAMP_PROFILE.mid.press / 2],
          [offsetAlongBeam(purlinOrigin, 0, head + 8), `${clamp.bolt.name} 内六角螺栓 + 螺母`],
        ] satisfies LeaderPart[]
      : [[offsetAlongBeam(purlinOrigin, 0, head + 4), `${fastenerLabel('module')} 外六角螺栓 + 螺母${washerLabel}`]] satisfies LeaderPart[]),
    [offsetAlongBeam(purlinOrigin, -purlin.f / 2, solution.hBeamTop + 50), `檩条 ${purlin.name}`],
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
    [offsetAlongBeam(purlinOrigin, 60, top), `组件 ${parameters.modL}×${parameters.modW}×${parameters.modT}`, arrayEdgeZ - 60],
    [offsetAlongBeam(purlinOrigin, 0, solution.hModBot + clamp.edge.height), `边压块 ${clamp.edge.name}`, arrayEdgeZ + edgeProfile.wall / 2],
    [offsetAlongBeam(purlinOrigin, 0, head + 8), `${clamp.bolt.name} 内六角螺栓 + 螺母`],
    [offsetAlongBeam(purlinOrigin, -purlin.f / 2, solution.hBeamTop + 50), `檩条 ${purlin.name}，伸出组件 ${layout.purlinExt}`],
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
  const lower = mounts.find(mount => mount.face === 'flangeBottom' && mount.dz > 0)!;
  const { washerThickness, headHeight } = BOLT_DIMENSIONS[JOINT_FASTENER_RULES.splice.diameter];
  const lowerHeadY = lower.dn - lower.stack - washerThickness - headHeight;
  const centerLine = purlin.d / 2 + 40;

  return {
    clip: jointClipFromBounds(bounds, 45, matrix),
    matrix, isoDirection: [0.65, 0.85, 0.7],
    labelSide: 1, anchorX: half + 110, zl: 0,
    leaders: [
      [-half - 15, purlin.d / 3, 110, '檩条 1 ' + purlin.name],
      [0, purlin.d / 8, 55, `檩条接缝 ${PURLIN_CUT_RULES.gap} mm`],
      [half + 15, 0, 0, '檩条 2 ' + purlin.name],
      [half * 0.7, -splice.d / 4, -55, splice.name + ' 连接件', splice.t],
      [lower.dz, lowerHeadY, -110, `${fastenerLabel('splice')} ×${mounts.length}（两面平垫，螺母侧弹垫）`, -lower.du],
    ],
    lines: [[0, -centerLine, 0, centerLine]],
  };
}

/** 生成前后两侧的节点详图规格与默认标注平面（mm）。 */
export function buildJointSpecs(parameters: ModelParameters, solution: Solution, layout: MemberLayout) {
  const clamp = layout.clampSpec;
  const eastFrameZ = layout.zs[layout.zs.length - 1];
  const postWebZ = eastFrameZ + solution.postWebZ;
  const labelPlaneZ = postWebZ + solution.sections.beam.f + 20; // 标注平面：在斜梁翼缘外侧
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
    specs.clip.push(planarSpec(buildClipPlanarJointSpec(sideIndex, helpers), frame, labelPlaneZ));
    specs.mod.push(planarSpec(buildModPlanarJointSpec(sideIndex, helpers), purlin, labelPlaneZ));
    if (clamp) specs.side.push(planarSpec(buildSidePlanarJointSpec(sideIndex, clamp, helpers), purlin, labelPlaneZ));
    if (layout.purlinConnector && layout.cuts.positions.length) {
      specs.splice.push(buildSpliceJointSpec(t, purlin, helpers));
    }
  }

  return { specs, labelPlaneZ };
}
