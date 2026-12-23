import { Matrix4, type Object3D } from 'three';
import type { PartOptions, PostTieRow, BoltCollector } from '../part-types.ts';
import { V, V3, MM } from '../geometry/core.ts';
import { StructuralMemberPart } from './structural-member.ts';

/** 跨间拉杆直接使用已抬高的世界坐标。 */
export class PostTiePart {
  private readonly member;

  constructor(options: PartOptions['postTie']) {
    const { section, material, track } = options;
    this.member = new StructuralMemberPart({
      name: '立柱拉杆', section, material, track, memberCache: options.memberCache,
      // 角钢以安装肢中线对齐螺栓，C 型钢以腹板中线对齐。
      align: section.type === 'L' ? new Matrix4().makeTranslation(-section.d * MM / 2, 0, 0) : undefined,
    });
  }

  build({ row, parent, bolts, warnings }: {
    row: PostTieRow; parent: Object3D; bolts?: BoltCollector; warnings?: string[];
  }) {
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
      for (const { nutX, y, z } of [start, end]) {
        bolts?.add('postTie', V(nutX, y, z), width.clone().negate(), axis, row.stack);
      }
    }
  }
}
