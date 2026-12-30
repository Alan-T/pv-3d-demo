import { Matrix4, type Object3D, type Vector3 } from 'three';
import { MOUNT_HOLE_RADIUS, TIE_RULES } from '../../config/engineering-rules.ts';
import { M10_ROD_WASHERS } from '../../domain/specs/fastener-spec.ts';
import type { PartOptions, PostTieRow, BoltCollector } from '../part-types.ts';
import { addMember, EX, EY, EZ, NZ, V, V3, MM } from '../geometry/core.ts';
import { createTubeHoopPair } from '../geometry/tube-hoop.ts';
import { createPlateAssembly } from '../geometry/plate-geometry.ts';
import { FastenerBatcher, type RodEndSpec } from '../geometry/fastener-batcher.ts';
import { StructuralMemberPart } from './structural-member.ts';

// 原点在抱箍耳板外侧孔心。短肢贴耳板，长肢朝柱外伸出，局部 +Z 沿圆钢指向跨内。
function rodAngleGeometry({ long, short, thickness, height, rodOffset, boltOffset }: NonNullable<PostTieRow['hoop']>['tieAngle']) {
  const seat = boltOffset - thickness;
  return createPlateAssembly([{
    outline: { width: long, height }, thickness,
    holes: [{ x: rodOffset, y: height / 2, radius: TIE_RULES.postTie.connectorHoleRadius }],
    transform: new Matrix4().makeTranslation(0, -height / 2 * MM, seat * MM),
  }, {
    outline: { width: short - thickness, height }, thickness,
    holes: [{ x: seat, y: height / 2, radius: MOUNT_HOLE_RADIUS[12] }],
    transform: new Matrix4().makeBasis(NZ, EY, EX).setPosition(0, -height / 2 * MM, seat * MM),
  }]);
}

/** 跨间拉杆直接使用已抬高的世界坐标。 */
export class PostTiePart {
  private readonly member;

  constructor(private readonly options: PartOptions['postTie']) {
    const { section, material, track } = options;
    this.member = new StructuralMemberPart({
      name: '立柱拉杆', section, material, track, memberCache: options.memberCache,
      // 角钢以安装肢中线对齐螺栓，C 型钢以腹板中线对齐。
      align: section.type === 'L' ? new Matrix4().makeTranslation(-section.d * MM / 2, 0, 0) : undefined,
    });
  }

  private buildHoops(row: PostTieRow, parent: Object3D, hardware: Object3D, bolts?: BoltCollector) {
    if (!row.hoop || !row.hoops.length) return;
    const { diameter, pitch, grip, tieAngle, tieConnector } = row.hoop;
    const { section, material, track, hoopMaterials = { A: material, B: material }, connectorMaterial = material,
      washerMaterial = material, nutMaterial = material, springMaterial = material } = this.options;
    const halves = createTubeHoopPair(diameter, track);
    for (const { frame, y, z, east, side, nutX } of row.hoops) {
      const origin = V(row.x, y, z);
      // 换向时两片一起绕柱轴转 180°，B 片始终与角钢同侧。
      for (const half of ['A', 'B'] as const) {
        const sign = half === 'B' ? side : -side;
        const outward = new V3(sign, 0, 0);
        const mesh = addMember(parent, halves[half], hoopMaterials[half], origin, sign > 0 ? NZ : EZ, EY, outward);
        mesh.name = `立柱拉杆抱箍 ${half}`;
        mesh.userData.postTieHoop = { rear: row.rear, frame, sign };
      }
      // 两耳均穿过 A、B 和中间的净空，朝跨内的一耳另夹角钢。
      const dz = (east ? pitch : -pitch) / 2;
      const axis = new V3(-side, 0, 0);
      bolts?.add('postHoop', V(nutX, y, z + dz), axis, EY, grip + tieAngle.thickness);
      bolts?.add('postHoop', V(nutX, y, z - dz), axis, EY, grip);
    }
    const angle = track(rodAngleGeometry(tieAngle));
    const fasteners = new FastenerBatcher({
      steel: material, washer: washerMaterial, spring: springMaterial, nut: nutMaterial,
    }, track);
    const endSpec: RodEndSpec = { kind: 'rodEnd', diameter: section.d, ...M10_ROD_WASHERS, nutCount: 1 };
    const { boltOffset, thickness: angleT, rodOffset } = tieAngle;
    return (rod: PostTieRow['rods'][number], a: Vector3, b: Vector3, axis: Vector3, width: Vector3) => {
      for (const side of [-1, 1]) {
        const point = side < 0 ? a : b;
        const intoBay = axis.clone().multiplyScalar(-side);
        const origin = point.clone().addScaledVector(width, -rodOffset * MM);
        const mesh = addMember(parent, angle, connectorMaterial, origin, width, intoBay.clone().cross(width), intoBay);
        const end = { rear: row.rear, bay: rod.bay, direction: rod.direction, side };
        mesh.name = `立柱拉杆连接件 ${tieConnector}`;
        mesh.userData.postTieEnd = { ...end, part: 'angle' };
        // 套件在角钢的两个承压面各装一组 M10 大平垫、弹垫和螺母。
        for (const face of [-1, 1]) {
          const position = point.clone().addScaledVector(intoBay, (face < 0 ? boltOffset - angleT : boltOffset) * MM);
          const outward = intoBay.clone().multiplyScalar(face);
          for (const { name, mesh } of fasteners.place(hardware, endSpec, { position, axis: outward, up: EY })) {
            mesh.userData.postTieEnd = { ...end, part: name, face };
          }
        }
      }
    };
  }

  build({ row, parent, hardware = parent, bolts, warnings }: {
    row: PostTieRow; parent: Object3D; hardware?: Object3D; bolts?: BoltCollector; warnings?: string[];
  }) {
    const placeEnds = this.buildHoops(row, parent, hardware, bolts);
    for (const rod of row.rods) {
      const { start, end, edge, holes } = rod;
      const a = V(start.x, start.y, start.z), b = V(end.x, end.y, end.z);
      const axis = b.clone().sub(a).normalize();
      const width = new V3(rod.direction, 0, 0);
      const height = width.clone().cross(axis);
      this.member.place(parent, {
        origin: a.clone().addScaledVector(axis, -edge * MM), xAxis: height, yAxis: width, axis,
        length: rod.length, holes, warnings,
        userData: { postTie: { rear: row.rear, bay: rod.bay, length: rod.length } },
      });
      if (placeEnds) placeEnds(rod, a, b, axis, width);
      else {
        for (const { nutX, y, z } of [start, end]) {
          bolts?.add('postTie', V(nutX, y, z), width.clone().negate(), axis, row.stack);
        }
      }
    }
  }
}
