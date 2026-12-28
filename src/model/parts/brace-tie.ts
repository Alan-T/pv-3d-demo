import type { Object3D } from 'three';
import type { BraceTieRow } from '../../domain/brace-tie-layout.ts';
import type { BoltCollector, PartOptions } from '../part-types.ts';
import { MM, V, V3 } from '../geometry/core.ts';
import { StructuralMemberPart } from './structural-member.ts';

/** 斜撑拉杆的腹板贴斜撑翼缘，安装孔及螺栓沿翼缘法线贯通。 */
export class BraceTiePart {
  private readonly member;

  constructor(options: PartOptions['braceTie']) {
    this.member = new StructuralMemberPart({ name: '斜撑拉杆', ...options });
  }

  build({ row, parent, bolts, warnings }: {
    row: BraceTieRow; parent: Object3D; bolts?: BoltCollector; warnings?: string[];
  }) {
    for (const { bay, flange, start, end, length, edge, holes } of row.rods) {
      const a = V(start.x, start.y, start.z), b = V(end.x, end.y, end.z);
      const axis = b.sub(a).normalize();
      const normal = new V3(-row.ay * flange, row.ax * flange, 0);
      // 相邻榀有高差时，沿翼缘法线保留螺栓方向，杆轴由实际两孔确定。
      const width = normal.clone().cross(axis).normalize();
      this.member.place(parent, {
        origin: a.addScaledVector(axis, -edge * MM), xAxis: width, yAxis: normal, axis,
        length, holes, warnings, userData: { braceTie: { rear: row.rear, bay, length } },
      });
      for (const { nutX, nutY, z } of [start, end]) {
        bolts?.add('braceTie', V(nutX, nutY, z), normal.clone().negate(), width, row.stack);
      }
    }
  }
}
