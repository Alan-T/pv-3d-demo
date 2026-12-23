import { Matrix4 } from 'three';
import type { PartOptions, BuildContext } from '../part-types.ts';
import { clampPlates } from '../geometry/clamp-geometry.ts';
import { EZ, V, MM } from '../geometry/core.ts';
import { PlatePart } from './plate-part.ts';

/** 中压块、边压块及 M8 内六角螺栓共用檩条翼缘孔心和夹持厚度。 */
export class ClampPart {
  constructor(private readonly options: PartOptions['clamp']) {}

  build({ P, S, layout, u, n, hwSlope, bolts }: BuildContext) {
    const { clampSpec, moduleMounts } = layout;
    if (!clampSpec) return null;
    const { purlinSection, clampMaterial, track } = this.options;
    const clamps = new PlatePart(
      (kind: 'mid' | 'edge') => clampPlates(clampSpec[kind], P.modT), clampMaterial, track,
    );
    const mid: Matrix4[] = [], edge: Matrix4[] = [];
    // 局部 x 朝组件外侧，z 沿坡。两端绕法向转向，保持右手坐标系。
    const east = new Matrix4().makeBasis(EZ, n, u.clone().negate());
    const west = new Matrix4().makeBasis(EZ.clone().negate(), n, u);
    const down = n.clone().negate();
    for (const tp of S.purlins) {
      const { x, y } = S.along(tp);
      for (const { kind, z, side, stack } of moduleMounts) {
        const underside = V(x, y, z).addScaledVector(n, (S.hModBot - purlinSection.t) * MM);
        const seat = underside.clone().addScaledVector(n, stack * MM);
        const poses = kind === 'clampMid' ? mid : edge;
        poses.push((side > 0 ? east : west).clone().setPosition(seat));
        bolts.add(kind, underside, down, u, stack);
      }
    }
    clamps.placeInstances(hwSlope, 'mid', mid);
    clamps.placeInstances(hwSlope, 'edge', edge);
    return { mid: mid.length, side: edge.length };
  }
}
