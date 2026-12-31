import { Matrix4 } from 'three';
import { MOUNT_HOLE_RADIUS } from '../../config/engineering-rules.ts';
import type { PartOptions, BuildContext, ClipSpec } from '../part-types.ts';
import { withJointRole } from '../joint-view-types.ts';
import { EX, EY, EZ, V, MM, instanced } from '../geometry/core.ts';
import { createPlateAssembly } from '../geometry/plate-geometry.ts';

/** 局部 x 从檩条腹板外侧往下坡，y 从斜梁上表面往上，z 沿檩托长度。 */
function createClipGeometry({ base, height, t, width, baseBolt, webBolt }: ClipSpec) {
  const radius = MOUNT_HOLE_RADIUS[12];
  return createPlateAssembly([
    {
      outline: { width: base, height: width },
      thickness: t,
      holes: [{ x: baseBolt, y: width / 2, radius }],
      transform: new Matrix4().makeBasis(EX, EZ, EY.clone().negate()).setPosition(0, t * MM, 0),
    },
    {
      outline: { width: height - t, height: width },
      thickness: t,
      holes: [{ x: webBolt - t, y: width / 2, radius }],
      transform: new Matrix4().makeBasis(EY, EZ, EX).setPosition(0, t * MM, 0),
    },
  ], width);
}

export class PurlinClipPart {
  private readonly geometry;

  constructor(private readonly options: PartOptions['purlin']['purlinClip'] & { CLIP: ClipSpec }) {
    this.geometry = options.track(createClipGeometry(options.CLIP));
  }

  build(c: BuildContext): number {
    const { S, layout, u, n } = c;
    const { CLIP, clipMaterial, track } = this.options;
    const { webDu, dz, base, web, direct } = layout.purlinJoints.clip;
    const clipMats: Matrix4[] = [];
    const down = n.clone().negate();
    const basis = new Matrix4().makeBasis(u.clone().negate(), n, EZ.clone().multiplyScalar(-CLIP.width * MM));
    for (const z of layout.zs) {
      for (const t of S.purlins) {
        const q = S.along(t);
        const at = ({ du, dn }: { du: number; dn: number }, east = 0) =>
          V(q.x, q.y, z + dz + east).addScaledVector(u, du * MM).addScaledVector(n, (S.hBeamTop + dn) * MM);

        clipMats.push(basis.clone().setPosition(at({ du: webDu, dn: 0 }, CLIP.width / 2)));
        c.bolts.add('clip', at(base), down, u, base.stack);
        c.bolts.add('clipWeb', at(web), u, n, web.stack);
        if (direct) c.bolts.add('purlinBeam', at(direct), down, u, direct.stack);
      }
    }
    withJointRole(instanced(c.hw, this.geometry, clipMaterial, clipMats, track), 'clip');
    return clipMats.length;
  }
}
