import type { PartOptions, BuildContext } from '../part-types.ts';
import { CylinderGeometry, Mesh, type Material } from 'three';
import type { ChannelSection } from '../../domain/design-types.ts';
import type { PostSplice } from '../../domain/pile-post-splice.ts';
import { FIX } from '../../config/engineering-rules.ts';
import { addMember, NZ, EY, EX, V, MM } from '../geometry/core.ts';

// One column position, repeated at the frame coordinates supplied to build().
export class PostPart {
  geometry;
  material;
  buriedMaterial;
  position;
  private readonly concretePile;

  private readonly segments;
  private readonly splice;
  private readonly section;
  private readonly postBoltPitch;

  constructor({ section, material, buriedMaterial, pileMaterial, concreteMaterial, x, bottom, top, ground, pileGrade = ground, splice, postBoltPitch, createSectionGeometry, track }: Omit<PartOptions['frontPost'], 'section' | 'concreteMaterial'> & {
    section: ChannelSection; concreteMaterial?: Material;
    x: number; bottom: number; top: number; ground: number; pileGrade?: number;
    splice?: PostSplice; postBoltPitch: number;
  }) {
    this.geometry = track(createSectionGeometry(section));
    this.material = material;
    this.buriedMaterial = buriedMaterial;
    this.section = section;
    this.splice = splice;
    this.postBoltPitch = postBoltPitch;
    this.position = { x, bottom: splice?.postBottom ?? bottom, top, ground };
    this.segments = [{ geometry: this.geometry, bottom: this.position.bottom, top, webOffset: 0, name: '立柱', material, buriedMaterial }];
    if (splice) {
      this.segments.push({ geometry: track(createSectionGeometry(splice.pileSection)), bottom, top: splice.pileTop,
        webOffset: splice.pileWebOffset, name: '钢桩', material: pileMaterial, buriedMaterial: pileMaterial });
    }
    if (concreteMaterial) {
      const { diameterAllowance, endAllowance } = FIX.concretePile;
      const steelInConcrete = splice?.pileSection ?? section;
      const diameter = Math.max(steelInConcrete.d, steelInConcrete.f) + diameterAllowance;
      const radius = diameter * MM / 2;
      const height = (pileGrade - bottom + 2 * endAllowance) * MM;
      this.concretePile = {
        geometry: track(new CylinderGeometry(radius, radius, height, 32)),
        material: concreteMaterial,
        centerY: (bottom + pileGrade) / 2,
        centerZ: (splice?.pileWebOffset ?? 0) - steelInConcrete.f / 2,
      };
    }
  }

  build({ layout, zw, model, buried, bolts }: BuildContext) {
    const { x, ground } = this.position;
    for (const z of layout.zs) {
      for (const { geometry, bottom, top, webOffset, name, material, buriedMaterial } of this.segments) {
        const cut = Math.min(Math.max(ground, bottom), top);
        const webZ = z + zw + webOffset;
        if (top - cut > 1) {
          const length = EY.clone().multiplyScalar((top - cut) * MM);
          addMember(model, geometry, material, V(x, cut, webZ), EX, NZ, length).name = name;
        }
        if (cut - bottom > 1) {
          const length = EY.clone().multiplyScalar((cut - bottom) * MM);
          addMember(buried, geometry, buriedMaterial, V(x, bottom, webZ), EX, NZ, length).name = name;
        }
      }
      if (this.splice) {
        // 两翼各两颗，从外桩翼缘穿向内柱，螺母落在内柱翼缘内表面。
        const nutX = this.section.d / 2 - this.section.t;
        const stack = this.splice.pileSection.d / 2 - nutX;
        const boltZ = z + zw - this.section.f / 2;
        for (const side of [-1, 1]) {
          const axis = EX.clone().multiplyScalar(-side);
          for (const level of [-1, 1]) {
            const boltY = this.splice.centerY + level * this.postBoltPitch / 2;
            bolts.add('pilePostSide', V(x + side * nutX, boltY, boltZ), axis, EY, stack);
          }
        }
      }
      if (this.concretePile) {
        const { geometry, material, centerY, centerZ } = this.concretePile;
        const pile = new Mesh(geometry, material);
        pile.name = '水泥灌注桩';
        // C 型钢从腹板沿 -z 展宽，桩心对准钢柱截面中心。
        pile.position.copy(V(x, centerY, z + zw + centerZ));
        buried.add(pile);
      }
    }
  }
}
