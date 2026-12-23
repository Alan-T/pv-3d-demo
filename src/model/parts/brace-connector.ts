import type { BraceJoint } from '../../domain/frame-joints.ts';
import type { PartOptions, BuildContext } from '../part-types.ts';
import { EX, EY, EZ, NZ, V } from '../geometry/core.ts';
import { PlatePart } from './plate-part.ts';

/** 同一排各榀共用带孔连接板，板上的孔与螺栓来自同一组安装点。 */
export class BraceConnectorPart extends PlatePart<BraceJoint> {
  constructor({ bracketMaterial, track }: PartOptions['braceConnector']) {
    super(joint => joint.segments, bracketMaterial, track);
  }

  build({ zw, hw, bolts }: BuildContext, joint: BraceJoint, z0: number) {
    this.place(hw, joint, V(0, 0, z0 + zw + joint.pileWebOffset), EX, EY, EZ);

    for (const { x, y, role, dz, stack } of joint.mounts) {
      bolts.add(role === 'post' ? 'foot' : 'footBrace', V(x, y, z0 + zw + dz), NZ, EY, stack);
    }
  }
}
