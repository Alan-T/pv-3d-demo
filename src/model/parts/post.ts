import { BoxGeometry, CylinderGeometry, Mesh } from 'three';
import type { FrameJoints } from '../../domain/frame-joints.ts';
import type { PartOptions, BuildContext } from '../part-types.ts';
import { withJointRole } from '../joint-view-types.ts';
import { addMember, NZ, EZ, EY, EX, V, MM } from '../geometry/core.ts';
import { createPlateWithHoles } from '../geometry/plate-geometry.ts';
import { StructuralMemberPart } from './structural-member.ts';
import { createScrewPile } from './screw-pile.ts';

type PostOptions = PartOptions['post'] & {
  joint: FrameJoints['joints'][number];
};

/** 每排共用台座、底板和加劲肋几何，台座与钢件分别跟随地下、连接件开关。 */
function createPedestal({ joint, pedestalMaterial, bracketMaterial, track }: PostOptions) {
  const { pedestal, top: { x }, postSection } = joint;
  if (!pedestal) return;
  const { width, depth, height, topY, centerZ, plateWidth, plateDepth, plateThickness, plateHoles,
    ribHeight, ribStraightHeight, ribBottomWidth, ribTopWidth, ribThickness, ribCorner } = pedestal;
  const block = track(new BoxGeometry(width * MM, height * MM, depth * MM));
  const halfWidth = plateWidth / 2, halfDepth = plateDepth / 2;
  const plate = track(createPlateWithHoles({
    outline: [[-halfWidth, -halfDepth], [halfWidth, -halfDepth], [halfWidth, halfDepth], [-halfWidth, halfDepth]],
    thickness: plateThickness, holes: plateHoles,
  }));
  const rib = track(createPlateWithHoles({
    outline: [[ribCorner, 0], [ribBottomWidth, 0], [ribBottomWidth, ribStraightHeight],
      [ribTopWidth, ribHeight], [0, ribHeight], [0, ribCorner]],
    thickness: ribThickness,
  }));
  const negativeX = EX.clone().negate(), negativeY = EY.clone().negate();
  const plateTop = topY + plateThickness;
  return ({ buried, hw, bolts }: BuildContext, webZ: number) => {
    const z = webZ + centerZ;
    withJointRole(addMember(buried, block, pedestalMaterial, V(x, topY - height / 2, z), EX, EY, EZ), 'pedestal').name = '水泥台桩';
    // 孔位按底板中心的 x、z 偏移给出，板从柱底向下拉伸至台顶。
    withJointRole(addMember(hw, plate, bracketMaterial, V(x, plateTop, z), EX, EZ, negativeY), 'pedestal').name = '柱脚底板';
    for (const hole of plateHoles) {
      bolts.addAnchor(V(x + hole.x, plateTop, z + hole.y), plateThickness);
    }
    for (const side of [-1, 1]) {
      const origin = V(x + side * postSection.d / 2, plateTop, z - side * ribThickness / 2);
      withJointRole(addMember(hw, rib, bracketMaterial, origin, side < 0 ? negativeX : EX, EY, side < 0 ? NZ : EZ), 'pedestal').name = '柱脚加劲肋';
    }
    const web = V(x + ribThickness / 2, plateTop, webZ);
    withJointRole(addMember(hw, rib, bracketMaterial, web, EZ, EY, negativeX), 'pedestal').name = '柱脚加劲肋';
  };
}

function createChannelSegments({ material, buriedMaterial, pileMaterial, joint, memberCache, track }: PostOptions) {
  if (joint.screwPile) return [];
  const pileSection = joint.splice?.pileSection;
  if (joint.postSection.type !== 'C' || (pileSection && pileSection.type !== 'C')) {
    throw new RangeError('圆管立柱和桩需要配置螺旋桩基础');
  }
  const post = new StructuralMemberPart({ name: '立柱', jointRole: 'post', section: joint.postSection, material, memberCache, track });
  const pile = pileSection && new StructuralMemberPart({
    name: '钢桩', jointRole: 'pile', section: pileSection, material: pileMaterial, memberCache, track,
  });
  return joint.pieces.map(piece => ({
    ...piece, member: piece.pile ? pile! : post,
    material: piece.buried && !piece.pile ? buriedMaterial : undefined,
  }));
}

/** 同一排的立柱与可选钢桩。地面只是显示分界，安装标高始终以榀为基准。 */
export class PostPart {
  private readonly concretePile;
  private readonly placePedestal;
  private readonly placeScrewPile;
  private readonly segments;
  private readonly joint;

  constructor(options: PostOptions) {
    const { concreteMaterial, joint, track } = options;
    this.joint = joint;
    this.placePedestal = createPedestal(options);
    this.placeScrewPile = createScrewPile(options);
    this.segments = createChannelSegments(options);
    const { concretePile } = joint;
    if (concretePile) {
      const { radius, height, centerY, centerZ } = concretePile;
      this.concretePile = {
        geometry: track(new CylinderGeometry(radius * MM, radius * MM, height * MM, 32)),
        material: concreteMaterial, centerY, centerZ,
      };
    }
  }

  build(context: BuildContext) {
    const { layout, zw, model, buried, bolts } = context;
    const { x } = this.joint.top;
    for (const [frame, z] of layout.zs.entries()) {
      if (this.placeScrewPile) {
        this.placeScrewPile(context, z);
        continue;
      }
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
      this.placePedestal?.(context, z + zw);
    }
  }
}
