import { CylinderGeometry, type BufferGeometry, type Group } from 'three';
import { TIE_RULES } from '../../config/engineering-rules.ts';
import type { BeamTies } from '../../domain/beam-tie-layout.ts';
import { getBeamTieEnd } from '../../domain/specs/beam-tie-spec.ts';
import type { BuildContext, PartOptions } from '../part-types.ts';
import { createSectorGasketGeometry } from '../geometry/beam-tie-geometry.ts';
import { createNutGeometry } from '../geometry/nut-geometry.ts';
import { createWasherGeometry } from '../geometry/washer-geometry.ts';
import { addMember, ewPlace, EZ, MM, V } from '../geometry/core.ts';

/** 圆钢斜穿两榀斜梁腹板，每端在跨外侧安装扇形垫片、大平垫、弹垫和双螺母。 */
export class BeamTiePart {
  private readonly options;

  constructor(options: PartOptions['beamTie']) {
    this.options = options;
  }

  build({ S, layout, zw, n, u }: BuildContext, parent: Group, hardware: Group) {
    const ties = layout.beamTies;
    if (ties.warning) layout.warn.push(ties.warning);
    if (!ties.count) return 0;

    const { section, material, gasketMaterial, springMaterial, nutMaterial, track } = this.options;
    const { flatWasher, springWasher } = TIE_RULES.beamTie;
    const fitting = getBeamTieEnd(section.d);
    const radius = section.d * MM / 2;
    const bar = track(new CylinderGeometry(radius, radius, 1, 24).rotateX(Math.PI / 2).translate(0, 0, 0.5));
    const nutGeometry = track(createNutGeometry(section.d));
    const stack = [
      { part: 'flatWasher', geometry: track(createWasherGeometry(flatWasher, 'flat')),
        material: gasketMaterial, offset: fitting.flatStart },
      { part: 'springWasher', geometry: track(createWasherGeometry(springWasher, 'spring')),
        material: springMaterial, offset: fitting.springStart },
      ...Array.from({ length: fitting.nutCount }, (_, i) => ({
        part: 'nut', geometry: nutGeometry, material: nutMaterial, offset: fitting.nutStart + i * fitting.nutHeight,
      })),
    ];
    const gaskets = new Map<number, BufferGeometry>();
    const beam = S.sections.beam;
    // 展开面以腹板中面为基准。榀间做顺坡变换，腹板相对榀位的偏移保持不变。
    ewPlace(parent, layout.ew);
    parent.matrix.setPosition(0, 0, (zw + beam.t / 2) * MM);
    for (const rod of ties.rods) {
      const { bay, direction, length, edge, height, start, end } = rod;
      const hole = ({ along, z }: BeamTies['rods'][number]['start']) => {
        const { x, y } = S.along(along);
        return V(x, y, z).addScaledVector(n, height * MM);
      };
      const a = hole(start), b = hole(end);
      const axis = b.clone().sub(a).normalize();
      const origin = a.clone().addScaledVector(axis, -edge * MM);
      const across = n.clone().cross(axis);
      const mesh = addMember(parent, bar, material, origin, across, n, axis.clone().multiplyScalar(length * MM));
      mesh.userData.beamTie = { bay, direction, length };

      const angle = Math.atan2(end.along - start.along, end.z - start.z);
      if (!gaskets.has(angle)) gaskets.set(angle, track(createSectorGasketGeometry(angle)));
      const toFace = beam.t / (2 * layout.ew.ca * axis.z);
      for (const side of [-1, 1]) {
        const outward = axis.clone().multiplyScalar(side);
        const base = (side < 0 ? a : b).clone().addScaledVector(outward, toFace * MM);
        const gasketMesh = addMember(hardware, gaskets.get(angle)!, gasketMaterial,
          base, u.clone().multiplyScalar(side), n, EZ.clone().multiplyScalar(side));
        gasketMesh.userData.beamTieEnd = { bay, direction, side, part: 'gasket' };
        const lateral = across.clone().multiplyScalar(side);
        for (const { part, geometry, material, offset } of stack) {
          const seat = base.clone().addScaledVector(outward, offset * MM);
          const item = addMember(hardware, geometry, material, seat, lateral, n, outward);
          item.userData.beamTieEnd = { bay, direction, side, part };
        }
      }
    }
    return ties.count * 2;
  }
}
