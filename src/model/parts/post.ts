import { CylinderGeometry, Mesh } from 'three';
import type { FrameJoints } from '../../domain/frame-joints.ts';
import type { PartOptions, BuildContext } from '../part-types.ts';
import { NZ, EY, EX, V, MM } from '../geometry/core.ts';
import { StructuralMemberPart } from './structural-member.ts';

type PostOptions = PartOptions['post'] & {
  joint: FrameJoints['joints'][number];
};

/** 同一排的立柱与可选钢桩。地面只是显示分界，安装标高始终以榀为基准。 */
export class PostPart {
  private readonly concretePile;
  private readonly segments;
  private readonly joint;

  constructor({ material, buriedMaterial, pileMaterial, concreteMaterial, joint, memberCache, track }: PostOptions) {
    this.joint = joint;
    const { splice, concretePile } = joint;
    const post = new StructuralMemberPart({ name: '立柱', section: joint.postSection, material, memberCache, track });
    const pile = splice && new StructuralMemberPart({
      name: '钢桩', section: splice.pileSection, material: pileMaterial, memberCache, track,
    });
    this.segments = joint.pieces.map(piece => ({
      ...piece, member: piece.pile ? pile! : post,
      material: piece.buried && !piece.pile ? buriedMaterial : undefined,
    }));
    if (concretePile) {
      const { radius, height, centerY, centerZ } = concretePile;
      this.concretePile = {
        geometry: track(new CylinderGeometry(radius * MM, radius * MM, height * MM, 32)),
        material: concreteMaterial, centerY, centerZ,
      };
    }
  }

  build({ layout, zw, model, buried, bolts }: BuildContext) {
    const { x } = this.joint.top;
    for (const [frame, z] of layout.zs.entries()) {
      for (const piece of this.segments) {
        const { member, bottom, length, webOffset, material, holesByFrame } = piece;
        member.place(piece.buried ? buried : model, {
          origin: V(x, bottom, z + zw + webOffset), xAxis: EX, yAxis: NZ, axis: EY,
          length, holes: holesByFrame[frame], material, warnings: layout.warn,
        });
      }
      for (const mount of this.joint.sideMounts) {
        bolts.add('pilePostSide', V(mount.x, mount.y, z + zw + mount.dz), EX.clone().multiplyScalar(-mount.side), EY, mount.stack);
      }
      if (this.concretePile) {
        const { geometry, material, centerY, centerZ } = this.concretePile;
        const pile = new Mesh(geometry, material);
        pile.name = '水泥灌注桩';
        pile.position.copy(V(x, centerY, z + zw + centerZ));
        buried.add(pile);
      }
    }
  }
}
