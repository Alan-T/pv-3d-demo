import { Box3, Matrix4, Vector3 } from 'three';
import { SECTION_LABEL } from '../config/catalogs.ts';
import { BOLT_DIMENSIONS, JOINT_FASTENER_RULES, M10_ROD_WASHERS } from '../domain/specs/fastener-spec.ts';
import { BEAM_TIE_GASKET } from '../domain/specs/beam-tie-spec.ts';
import type { MemberSections } from '../domain/design-types.ts';
import type { EWLayout, Solution } from '../domain/solve.ts';
import type { PostTieRow } from '../domain/post-tie-layout.ts';
import type { BraceTieRow } from '../domain/brace-tie-layout.ts';
import type { BeamTies } from '../domain/beam-tie-layout.ts';
import type { PurlinTies } from '../domain/purlin-tie-layout.ts';
import type { TieJointSpec } from '../model/joint-view-types.ts';
import { MM, V, ewMatrix } from '../model/geometry/core.ts';
import { purlinTieMatrix } from '../model/geometry/purlin-placement.ts';
import { jointClipFromBounds } from './joint-clipping.ts';
import { boltLabel, partLabel } from './joint-labels.ts';

type TieLayout = EWLayout & { postTies: PostTieRow[]; braceTies?: BraceTieRow[]; beamTies?: BeamTies; purlinTies: PurlinTies };
type TieSections = Pick<MemberSections, 'postF' | 'postR' | 'postTie' | 'braceF' | 'braceR' | 'braceTie' | 'beam' | 'beamTie' | 'purlinTie' | 'purlin'>;
type FlangeTieRod = (PostTieRow | BraceTieRow)['rods'][number];

const number = (value: number) => String(Math.round(value * 10) / 10);
const tieBolt = (kind: 'postTie' | 'braceTie' | 'purlinTie') => `${boltLabel(kind)} · 双平垫、弹垫`;

function postTieSpec(row: PostTieRow | undefined, sections: TieSections, rearSide: boolean): TieJointSpec | null {
  if (!row?.rods.length) return null;
  const desiredSide = rearSide ? 1 : -1;
  const bay = Math.max(...row.rods.map(rod => rod.bay));
  const rods = row.rods.filter(rod => rod.bay === bay);
  const rod = rods.find(item => item.direction === desiredSide) ?? rods[0];
  if (row.hoop) {
    const { start, end, direction, edge } = rod;
    const { pitch, diameter, height, thickness, spec, tieAngle, tieConnector } = row.hoop;
    // 以杆心为局部原点，局部 +Z 朝 B 片外侧，空耳螺栓头从 B 片外表面向外量。
    const z = Math.abs(end.x - row.x);
    const { washerThickness, headHeight } = BOLT_DIMENSIONS[JOINT_FASTENER_RULES.postHoop.diameter];
    const headZ = -tieAngle.rodOffset + washerThickness + headHeight;
    const dy = (end.y - start.y) / rod.holeDistance;
    const dx = -direction * (end.z - start.z) / rod.holeDistance;
    const matrix = new Matrix4().makeBasis(new Vector3(0, 0, -direction),
      new Vector3(0, 1, 0), new Vector3(direction, 0, 0)).setPosition(V(end.x, end.y, end.z));
    const column = -direction * pitch / 2;
    // 从柱中心量到耳孔，再保留一段可见杆身。避免把相邻拉杆的抱箍边角截进来。
    const rodLength = 85;
    const radius = pitch / 2 + rodLength;
    const bounds = new Box3(V(column - radius, -140, -z - 60), V(column + radius, 140, -z + 90));
    return {
      clip: jointClipFromBounds(bounds.applyMatrix4(matrix), 10),
      matrix, labelSide: -direction, anchorX: -direction * 285, zl: 38,
      isoDirection: [direction * .7, .55, 1], bay, endAllowance: edge,
      leaders: [
        [column, height / 4, 122, partLabel('抱箍 A+B', spec), -z + diameter / 2 + thickness],
        [column * 2, 0, 67, boltLabel('postHoop', 2), headZ],
        [-dx * rodLength, -dy * rodLength, 15, `${partLabel(SECTION_LABEL.postTie, sections.postTie.name)} · 圆钢 · 第${bay + 1}跨东端`, 0],
        [-dx * tieAngle.boltOffset, -16, -42, partLabel('立柱拉杆连接件', tieConnector), 0],
        [column, -90, -100, partLabel(row.rear ? '后立柱' : '立柱', row.rear ? sections.postR.name : sections.postF.name), -z + diameter / 2],
      ],
      lines: [[column, -125, column, 125, -z]],
    };
  }
  if (sections.postTie.type === 'roundBar') return null;
  return flangeTieSpec(rod, {
    kind: 'postTie', tie: sections.postTie, support: row.rear ? sections.postR : sections.postF,
    supportName: row.rear ? '后立柱' : '立柱', up: new Vector3(0, 1, 0), outward: new Vector3(rod.direction, 0, 0),
  });
}

function braceTieSpec(row: BraceTieRow | undefined, sections: TieSections): TieJointSpec | null {
  const rod = row?.rods.at(-1);
  if (!row || !rod) return null;
  // 斜撑上、下翼缘都可能安装拉杆，按这根杆的实际安装面确定视线。
  const up = new Vector3(row.ax, row.ay, 0);
  if (up.y < 0) up.negate();
  return flangeTieSpec(rod, {
    kind: 'braceTie', tie: sections.braceTie, support: row.rear ? sections.braceR : sections.braceF,
    supportName: row.rear ? '后斜撑' : '前斜撑', up,
    outward: new Vector3(-row.ay * rod.flange, row.ax * rod.flange, 0),
  });
}

/** 立柱、斜撑拉杆均从东端翼缘外侧取景。实际孔位已含东西坡度，杆端按两孔方向投影。 */
function flangeTieSpec(rod: FlangeTieRod, { kind, tie, support, supportName, up, outward }: {
  kind: 'postTie' | 'braceTie'; tie: Exclude<TieSections['postTie'], { type: 'roundBar' }>; support: TieSections['postF'];
  supportName: string; up: Vector3; outward: Vector3;
}): TieJointSpec {
  const { bay, edge: allowance, start, end } = rod;
  const origin = V(end.x, end.y, end.z);
  const right = up.clone().cross(outward);
  const matrix = new Matrix4().makeBasis(right, up, outward).setPosition(origin);
  const axis = new Vector3(end.x - start.x, end.y - start.y, end.z - start.z).normalize();
  const ax = axis.dot(right), ay = axis.dot(up);
  const endX = ax * allowance, endY = ay * allowance, endZ = axis.dot(outward) * allowance;
  const halfWidth = Math.max(210, Math.abs(endX) + tie.d / 2 + 18);
  const halfHeight = Math.max(175, Math.abs(endY) + tie.d / 2 + 22);
  const labelSide = Math.sign(ax), anchorX = labelSide * (halfWidth + 15);
  // 标注杆端这一小段的腹板，按杆端在螺栓上方或下方安排引线，避免两条线交叉。
  const rodAboveBolt = endY > 0;
  const dimensionOffset = -labelSide * (tie.d / 2 + 26);
  const bounds = new Box3(V(-halfWidth, -halfHeight, -support.d - 25), V(halfWidth, halfHeight, tie.f + 30));
  return {
    clip: jointClipFromBounds(bounds.applyMatrix4(matrix)),
    matrix, labelSide, anchorX, zl: tie.f,
    // 安装面朝上时从另一侧俯看，避免镜头接近竖直、引线投影挤在同一高度。
    isoDirection: [labelSide * 0.72, outward.y > 0 ? -0.38 : 0.38, 1],
    bay, endAllowance: allowance,
    leaders: [
      [0, halfHeight - 35, halfHeight + (rodAboveBolt ? 10 : -15), `${partLabel(supportName, support.name)} · 第${bay + 1}跨东端`, 0],
      [endX * .65, endY * .65, rodAboveBolt ? 107 : -48, partLabel(SECTION_LABEL[kind], tie.name), tie.t + endZ * .65],
      [0, 0, rodAboveBolt ? 52 : 22, tieBolt(kind), tie.t + 10],
    ],
    lines: [[0, -halfHeight, 0, halfHeight, 0], [-ax * 160, -ay * 160, ax * (allowance + 12), ay * (allowance + 12), 0]],
    dims: [[0, 0, endX, endY, -ay * dimensionOffset, ax * dimensionOffset, number(allowance)]],
  };
}

// 取最西安装跨的西端，从腹板外侧看，避开 C 型钢卷边和相邻跨的另一组杆端。
function beamTieSpec(solution: Solution, layout: TieLayout, sections: TieSections, high: boolean): TieJointSpec | null {
  if (!layout.beamTies?.rods.length) return null;
  const { rods, fitting, webZ } = layout.beamTies;
  const bay = Math.min(...rods.map(rod => rod.bay));
  const rod = rods.find(rod => rod.bay === bay && (rod.start.along > rod.end.along) === high);
  if (!rod) return null;

  const { beam, beamTie } = sections;
  const thread = `M${beamTie.d}`;
  const { start, height, edge, ax, az, toFace: face } = rod;
  const { c, s } = solution;
  const point = solution.along(start.along);
  const up = new Vector3(-s, c, 0);
  const center = V(point.x, point.y, start.z).addScaledVector(up, height * MM);
  // 局部 +X 指向梁低端，+Z 指向西侧。与杆件共用顺坡变换，腹板偏移保持不变。
  const frame = new Matrix4().makeBasis(new Vector3(-c, -s, 0), up, new Vector3(0, 0, -1)).setPosition(center);
  const matrix = ewMatrix(layout.ew).setPosition(0, 0, webZ * MM).multiply(frame);
  const labelSide = high ? 1 : -1;
  const { flatWasher, springWasher } = M10_ROD_WASHERS;
  const flatCenter = face + fitting.flatStart + flatWasher.thickness / 2;
  const springCenter = face + fitting.springStart + springWasher.thickness / 2;
  const nutCenter = face + (fitting.nutStart + fitting.end) / 2;
  // 扇形垫片指向远离杆端的折边，大平垫指向靠近标注侧的外缘，避开相邻引线。
  const shoulder = labelSide * BEAM_TIE_GASKET.radius / 2;
  const flatOffset = labelSide * flatWasher.outerRadius * Math.cos(Math.PI / 8);
  const springOffset = labelSide * springWasher.outerRadius * Math.cos(Math.PI / 6);
  const tip = (face + fitting.end + edge) / 2;
  const top = beam.d / 2 - height;
  // 梁截面随倾角旋转，圆钢杆端还受东西坡度影响。分别取世界边界，避免把空白区域算入剖切范围。
  const bounds = new Box3(V(-95, top - beam.d, -beam.f), V(95, top, face + BEAM_TIE_GASKET.radius))
    .applyMatrix4(matrix);
  bounds.expandByPoint(V(edge * ax, 0, edge * az).applyMatrix4(matrix));
  return {
    clip: jointClipFromBounds(bounds, 15),
    matrix, bay, endAllowance: edge, labelSide, anchorX: labelSide * 95, zl: 12,
    isoDirection: [high ? -.45 : -.55, .85, 1],
    leaders: [
      [labelSide * 42, top - 14, 82, `${partLabel('斜梁', beam.name)} · 第${bay + 1}跨西端`, beam.t / 2],
      [face * ax + shoulder, BEAM_TIE_GASKET.height / 2, 49, partLabel('扇形垫片', BEAM_TIE_GASKET.spec), face * az + BEAM_TIE_GASKET.radius / 2],
      [flatCenter * ax + flatOffset * az, flatWasher.outerRadius * Math.sin(Math.PI / 8), 18, partLabel('大平垫', thread), flatCenter * az - flatOffset * ax],
      [springCenter * ax + springOffset * az, -springWasher.outerRadius / 2, -13, partLabel('弹垫', thread), springCenter * az - springOffset * ax],
      [nutCenter * ax, -fitting.acrossFlats / 2, -44, partLabel('螺母', thread, fitting.nutCount), nutCenter * az],
      [tip * ax, 0, -75, `${partLabel(SECTION_LABEL.beamTie, beamTie.name)} · 圆钢`, tip * az],
    ],
    lines: [],
  };
}

function purlinTieSpec(solution: Solution, layout: TieLayout, sections: TieSections, rear: boolean): TieJointSpec | null {
  const ties = layout.purlinTies;
  if (!ties?.rods.length || !ties.mounts.length) return null;
  const rod = ties.rods.reduce((east, next) => next.z > east.z ? next : east);
  const { station: t, radius } = ties.mounts[rear ? ties.mounts.length - 1 : 0];
  const p = solution.along(t), tie = sections.purlinTie, purlin = sections.purlin;
  const u = new Vector3(solution.c, solution.s, 0), n = new Vector3(-solution.s, solution.c, 0);
  const origin = new Vector3(p.x, p.y, rod.z).multiplyScalar(MM).addScaledVector(n, solution.hBeamTop * MM);
  const matrix = purlinTieMatrix(solution, layout.ew, rod.z)
    .multiply(new Matrix4().makeBasis(u, n, new Vector3(0, 0, 1)).setPosition(origin));
  const endX = rear ? ties.edge : -ties.edge;
  const allowance = Math.abs(endX), depth = tie.type === 'L' ? tie.d : tie.f;
  const flangeZ = (tie.type === 'L' ? tie.f : tie.d) / 2 - tie.t / 2;
  const labelSide = rear ? 1 : -1, anchorX = labelSide * (allowance + 65);
  const bounds = new Box3(V(rear ? -145 : endX, -depth, -125), V(rear ? endX : 145, purlin.d, 125));
  return {
    clip: jointClipFromBounds(bounds.applyMatrix4(matrix), 15),
    matrix, labelSide, anchorX, zl: flangeZ,
    isoDirection: [labelSide * 0.74, -1.65, 0.8],
    bay: rod.bay, endAllowance: allowance,
    leaders: [
      [-purlin.f / 2, purlin.d * .65, purlin.d + 32, `${partLabel('檩条', purlin.name)} · 第${rod.bay + 1}跨`, 55],
      // 正视时螺母被槽边挡住，引线指向檩条上方的头部；从下方轴测时则指向螺母。
      [0, -tie.t - 10, purlin.d * .28, tieBolt('purlinTie'), 0, [0, purlin.t + 6, 0]],
      [endX * .55, -depth * .65, -depth - 20, `${partLabel(SECTION_LABEL.purlinTie, tie.name)} · Ø${radius * 2} 通孔`, flangeZ],
    ],
    lines: [[0, -depth - 12, 0, purlin.d + 8, 0], [rear ? -145 : endX - 10, 0, rear ? endX + 10 : 145, 0, 0]],
    dims: [[0, 0, endX, 0, 0, -depth - 38, number(allowance)]],
  };
}

/**
 * 拉杆节点的局部详图：XY 为标注平面（mm），matrix 将局部米坐标变换到实际模型。
 * 前后侧固定占据 0/1；未安装构件时保留 null，不凭参数生成不存在的连接。
 */
export function createTieJointSpecs(solution: Solution, layout: TieLayout, sections: TieSections) {
  // 单立柱仅有一排，双立柱仍统一查看后排的前后翼缘。
  const postTies = layout.postTies?.find(row => row.rear === !solution.singlePost);
  return {
    postTie: [false, true].map(rearSide => postTieSpec(solution.screwPiles && !solution.singlePost
      ? layout.postTies?.find(row => row.rear === rearSide) : postTies, sections, rearSide)),
    braceTie: [false, true].map(rear => braceTieSpec(layout.braceTies?.find(row => row.rear === rear), sections)),
    beamTie: [false, true].map(high => beamTieSpec(solution, layout, sections, high)),
    purlinTie: [false, true].map(rear => purlinTieSpec(solution, layout, sections, rear)),
  };
}
