import type { BufferGeometry, Matrix4, Vector3 } from 'three';
import type { PartOptions, BuildContext, ConnectorSpec } from '../part-types.ts';
import { withJointRole } from '../joint-view-types.ts';
import { addMember, EZ, MM } from '../geometry/core.ts';
import { placeRoofMember } from '../geometry/frame-projection.ts';
import { createPurlinConnectorGeometry } from '../geometry/purlin-connector-geometry.ts';

/** 各道檩条共用一个 U 形连接件几何，安装轴线同时决定孔位、螺栓和夹持厚度。 */
export class PurlinConnectorPart {
  private geometry?: BufferGeometry;

  constructor(private readonly options: PartOptions['purlin']['purlinConnector'] & { connectorSpec: ConnectorSpec | null }) {}

  build(c: BuildContext, origin: (z: number) => Vector3, frame?: Matrix4) {
    const { layout, n, u } = c;
    const { track, purlinConnectorMaterial } = this.options;
    const spec = this.options.connectorSpec;
    if (!spec || !layout.cuts.positions.length) return;
    const mounts = layout.purlinJoints.splice;
    this.geometry ??= track(createPurlinConnectorGeometry(spec, mounts));
    const span = EZ.clone().multiplyScalar(spec.length * MM);
    const axes = { flangeTop: n.clone().negate(), flangeBottom: n, web: u };
    for (const z of layout.cuts.positions) {
      const connector = addMember(c.hwSlope, this.geometry, purlinConnectorMaterial, origin(z - spec.length / 2), n, u, span);
      withJointRole(connector, 'purlinConnector');
      placeRoofMember(connector, frame);
      for (const { face, du, dn, dz, stack } of mounts) {
        const nut = origin(z + dz).addScaledVector(u, du * MM).addScaledVector(n, dn * MM);
        c.bolts.add('splice', nut, axes[face], face === 'web' ? n : u, stack, frame);
      }
    }
  }
}
