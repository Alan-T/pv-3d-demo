import type { PartOptions, BuildContext } from '../part-types.ts';
import type { braceMember } from '../../domain/brace-layout.ts';
import { NZ, V, V3 } from '../geometry/core.ts';
import { StructuralMemberPart } from './structural-member.ts';

export class BracePart {
  private readonly member;
  private readonly node;

  constructor({ material, node, memberCache, track }: PartOptions['brace'] & { node: ReturnType<typeof braceMember> }) {
    this.member = new StructuralMemberPart({ name: '斜撑', jointRole: 'brace', section: node.section, material, memberCache, track });
    this.node = node;
  }

  build({ S, layout, zw, u, model, bolts }: BuildContext) {
    const { E, end, T, ax, ay, holes, len } = this.node;
    const axis = new V3(end.x - E.x, end.y - E.y, end.dz - E.dz).normalize();
    const xAxis = new V3(-ay, ax, 0);
    const yAxis = axis.clone().cross(xAxis).negate();
    const tieHoles = layout.braceTies[S.braceMembers.indexOf(this.node)]?.holesByFrame;
    for (const [frame, z] of layout.zs.entries()) {
      const origin = V(E.x, E.y, z + zw + E.dz);
      const extra = tieHoles?.[frame];
      this.member.place(model, { origin, xAxis, yAxis, axis, length: len,
        holes: extra?.length ? holes.concat(extra) : holes, warnings: layout.warn });
      bolts.add('btop', V(T.x, T.y, z + zw + T.dz), NZ, u, T.stack);
    }
  }
}
