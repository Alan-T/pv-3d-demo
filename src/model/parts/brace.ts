import type { PartOptions, BuildContext } from '../part-types.ts';
import type { ChannelSection } from '../../domain/design-types.ts';
import type { braceMember } from '../../domain/brace-layout.ts';
import { addMember, NZ, V, V3, MM } from '../geometry/core.ts';

// One inner/outer brace position. Connection plates are assembled separately.
export class BracePart {
  section;
  material;
  node;
  geometry;

  constructor({ section, material, node, createSectionGeometry, track }: Omit<PartOptions['frontBrace'], 'section'> & {
    section: ChannelSection; node: ReturnType<typeof braceMember>;
  }) {
    this.section = section;
    this.material = material;
    this.node = node;
    this.geometry = track(createSectionGeometry(section));
  }

  build({ layout, zw, u, model, bolts }: BuildContext) {
    const b = this.node;
    // 分段时斜撑下孔贴外桩上的连接板，上孔仍贴斜梁腹板。
    const axis = new V3(b.T.x - b.Q.x, b.T.y - b.Q.y, -b.lowerWebOffset).normalize();
    const heightAxis = new V3(-b.ay, b.ax, 0);
    const widthAxis = axis.clone().cross(heightAxis).negate();
    const length = axis.clone().multiplyScalar(b.len * MM);
    for (const z of layout.zs) {
      const start = V(b.Q.x, b.Q.y, z + zw + b.lowerWebOffset).addScaledVector(axis, -b.eTop * MM);
      addMember(model, this.geometry, this.material, start, heightAxis, widthAxis, length);
      bolts.add('btop', V(b.T.x, b.T.y, z + zw - this.section.t), NZ, u, this.section.t);
    }
  }
}
