import type { Group } from 'three';
import { TIE_RULES } from '../../config/engineering-rules.ts';
import type { BeamTies } from '../../domain/beam-tie-layout.ts';
import type { BuildContext, PartOptions } from '../part-types.ts';
import { sectorGasketPlates } from '../geometry/beam-tie-geometry.ts';
import { FastenerBatcher, type RodEndSpec } from '../geometry/fastener-batcher.ts';
import { ewPlace, EZ, MM, V } from '../geometry/core.ts';
import { PlatePart } from './plate-part.ts';
import { StructuralMemberPart } from './structural-member.ts';

/** 圆钢斜穿两榀斜梁腹板，每端在跨外侧安装扇形垫片、大平垫、弹垫和双螺母。 */
export class BeamTiePart {
  constructor(private readonly options: PartOptions['beamTie']) {}

  build({ S, layout, n, u }: BuildContext, parent: Group, hardware: Group) {
    const ties = layout.beamTies;
    if (!ties.count) return 0;

    const { section, material, gasketMaterial, springMaterial, nutMaterial, track, memberCache } = this.options;
    const { flatWasher, springWasher } = TIE_RULES.beamTie;
    const { fitting } = ties;
    const bar = new StructuralMemberPart({ name: '斜梁拉杆', section, material, track, memberCache });
    const fasteners = new FastenerBatcher({
      steel: material, washer: gasketMaterial, spring: springMaterial, nut: nutMaterial,
    }, track);
    const endSpec: RodEndSpec = {
      kind: 'rodEnd', diameter: section.d, flatWasher, springWasher, nutCount: fitting.nutCount,
    };
    const gaskets = new PlatePart(sectorGasketPlates, gasketMaterial, track);
    // 展开面以腹板中面为基准。榀间做顺坡变换，腹板相对榀位的偏移保持不变。
    ewPlace(parent, layout.ew);
    parent.matrix.setPosition(0, 0, ties.webZ * MM);
    for (const rod of ties.rods) {
      const { bay, direction, length, edge, height, start, end, ax, az, angle, toFace } = rod;
      const hole = ({ along, z }: BeamTies['rods'][number]['start']) => {
        const { x, y } = S.along(along);
        return V(x, y, z).addScaledVector(n, height * MM);
      };
      const a = hole(start), b = hole(end);
      const axis = u.clone().multiplyScalar(ax).addScaledVector(EZ, az);
      const origin = a.clone().addScaledVector(axis, -edge * MM);
      const across = n.clone().cross(axis);
      bar.place(parent, {
        origin, xAxis: across, yAxis: n, axis, length, userData: { beamTie: { bay, direction, length } },
      });

      for (const side of [-1, 1]) {
        const outward = axis.clone().multiplyScalar(side);
        const base = (side < 0 ? a : b).clone().addScaledVector(outward, toFace * MM);
        const gasketMesh = gaskets.place(hardware, angle, base, u.clone().multiplyScalar(side), n, EZ.clone().multiplyScalar(side));
        gasketMesh.userData.beamTieEnd = { bay, direction, side, part: 'gasket' };
        const position = base.clone().addScaledVector(outward, fitting.flatStart * MM);
        for (const { name, mesh } of fasteners.place(hardware, endSpec, { position, axis: outward, up: n })) {
          mesh.userData.beamTieEnd = { bay, direction, side, part: name };
        }
      }
    }
    return ties.count * 2;
  }
}
