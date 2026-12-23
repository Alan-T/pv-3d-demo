import type { PartOptions, BuildContext } from '../part-types.ts';
import type { braceMember } from '../../domain/brace-layout.ts';
import { NZ, V, V3 } from '../geometry/core.ts';
import { StructuralMemberPart } from './structural-member.ts';

export class BracePart {
  private readonly member;
  private readonly node;

  constructor({ material, node, memberCache, track }: PartOptions['brace'] & { node: ReturnType<typeof braceMember> }) {
    this.member = new StructuralMemberPart({ name: '斜撑', section: node.section, material, memberCache, track });
    this.node = node;
  }

  build({ layout, zw, u, model, bolts }: BuildContext) {
    const { E, end, T, ax, ay, holes, len } = this.node;
    const axis = new V3(end.x - E.x, end.y - E.y, end.dz - E.dz).normalize();
    const xAxis = new V3(-ay, ax, 0);
    const yAxis = axis.clone().cross(xAxis).negate();
    for (const z of layout.zs) {
      const origin = V(E.x, E.y, z + zw + E.dz);
      this.member.place(model, { origin, xAxis, yAxis, axis, length: len, holes, warnings: layout.warn });
      bolts.add('btop', V(T.x, T.y, z + zw + T.dz), NZ, u, T.stack);
    }
  }
}
