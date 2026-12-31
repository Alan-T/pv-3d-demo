import { Matrix4, type Object3D, type Vector3 } from 'three';
import type { EWLayout, Solution } from '../../domain/solve.ts';
import type { PartOptions, PurlinTies, BoltCollector } from '../part-types.ts';
import { V, EZ, MM } from '../geometry/core.ts';
import { placeRoofMember } from '../geometry/frame-projection.ts';
import { purlinTieMatrix } from '../geometry/purlin-placement.ts';
import { StructuralMemberPart } from './structural-member.ts';

export class PurlinTiePart {
  private readonly member;

  constructor(private readonly options: PartOptions['purlinTie']) {
    const { section, material, track } = options;
    this.member = new StructuralMemberPart({
      name: '檩条拉杆', section, material, track, memberCache: options.memberCache,
      // 安装面统一位于局部 x=0，C 型钢腹板向上、槽口向下。
      align: section.type === 'L' ? undefined : new Matrix4().makeRotationZ(-Math.PI / 2),
    });
  }

  build({ solution, ew, ties, parent, u, n, bolts, warnings }: {
    solution: Solution; ew?: EWLayout['ew']; ties: PurlinTies; parent: Object3D; u: Vector3; n: Vector3;
    bolts?: BoltCollector; warnings?: string[];
  }) {
    if (!ties.count) return;
    const { section } = this.options;
    const { offset, holes, stack } = ties;
    const start = solution.along(ties.start);
    const mountingPoints = ties.mounts.map(({ station }) => solution.along(station));
    for (const rod of ties.rods) {
      const frame = ew?.sa ? purlinTieMatrix(solution, ew, rod.z) : undefined;
      const member = this.member.place(parent, {
        origin: V(start.x, start.y, rod.z + offset).addScaledVector(n, solution.hBeamTop * MM),
        xAxis: n.clone().negate(), yAxis: EZ.clone().negate(), axis: u, length: ties.length, holes, warnings,
        userData: { purlinTie: { bay: rod.bay, length: ties.length } },
      });
      placeRoofMember(member, frame);
      for (const { x, y } of mountingPoints) {
        const nutFace = V(x, y, rod.z).addScaledVector(n, (solution.hBeamTop - section.t) * MM);
        bolts?.add('purlinTie', nutFace, n.clone().negate(), u, stack, frame);
      }
    }
  }
}
