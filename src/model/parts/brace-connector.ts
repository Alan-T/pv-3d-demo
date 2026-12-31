import type { BraceJoint } from '../../domain/frame-joints.ts';
import type { PartOptions, BuildContext } from '../part-types.ts';
import { withJointRole } from '../joint-view-types.ts';
import { addMember, EX, EY, EZ, NZ, V } from '../geometry/core.ts';
import { createTubeHoopPair } from '../geometry/tube-hoop.ts';
import { PlatePart } from './plate-part.ts';

/** 同一排各榀共用带孔连接板，板上的孔与螺栓来自同一组安装点。 */
export class BraceConnectorPart extends PlatePart<BraceJoint> {
  private readonly hoops = new Map<number, ReturnType<typeof createTubeHoopPair>>();

  constructor(private readonly options: PartOptions['braceConnector']) {
    super(joint => joint.segments, options.bracketMaterial, options.track);
  }

  build({ zw, hw, bolts }: BuildContext, joint: BraceJoint, z0: number) {
    const { postSection } = joint;
    if (postSection.type === 'tube') {
      let hoop = this.hoops.get(postSection.d);
      if (!hoop) {
        hoop = createTubeHoopPair(postSection.d, this.options.track);
        this.hoops.set(postSection.d, hoop);
      }
      const origin = V(joint.xc, joint.yc, z0);
      const { hoopMaterials } = this.options;
      withJointRole(addMember(hw, hoop.A, hoopMaterials.A, origin, EX, EY, EZ), 'foot').name = '斜撑抱箍 A';
      withJointRole(addMember(hw, hoop.B, hoopMaterials.B, origin, EX.clone().negate(), EY, NZ), 'foot').name = '斜撑抱箍 B';
    } else {
      withJointRole(this.place(hw, joint, V(0, 0, z0 + zw + joint.pileWebOffset), EX, EY, EZ), 'foot');
    }

    for (const { x, y, role, dz, stack } of joint.mounts) {
      const kind = postSection.type === 'tube' ? 'postHoop' : role === 'post' ? 'foot' : 'footBrace';
      bolts.add(kind, V(x, y, z0 + zw + dz), NZ, EY, stack);
    }
  }
}
