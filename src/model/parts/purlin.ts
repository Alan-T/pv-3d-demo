import type { Object3D } from 'three';
import type { PartOptions, BuildContext } from '../part-types.ts';
import { EZ, V, MM } from '../geometry/core.ts';
import { PurlinConnectorPart } from './purlin-connector.ts';
import { PurlinClipPart } from './purlin-clip.ts';
import { StructuralMemberPart } from './structural-member.ts';

/** 檩条与檩托、拼接件。截面 x 沿 n、y 沿 u，腹板在下坡侧。 */
export class PurlinPart {
  private readonly purlinSection;
  private readonly member: StructuralMemberPart;
  private readonly connector: PurlinConnectorPart;
  private readonly clip: PurlinClipPart;

  constructor({
    purlinSection, purlinMaterial, purlinCapMaterial, track, memberCache, purlinConnector, purlinClip,
  }: Omit<PartOptions['purlin'], 'purlinClip' | 'purlinConnector'> & {
    purlinClip: ConstructorParameters<typeof PurlinClipPart>[0];
    purlinConnector: ConstructorParameters<typeof PurlinConnectorPart>[0];
  }) {
    this.purlinSection = purlinSection;
    this.member = new StructuralMemberPart({
      name: '檩条', section: purlinSection, material: purlinMaterial, capMaterial: purlinCapMaterial, track, memberCache,
    });
    this.connector = new PurlinConnectorPart(purlinConnector);
    this.clip = new PurlinClipPart(purlinClip);
  }

  private origin(c: BuildContext, t: number, z: number) {
    const p = c.S.along(t);
    return V(p.x, p.y, z)
      .addScaledVector(c.n, (c.S.hBeamTop + this.purlinSection.d / 2) * MM)
      .addScaledVector(c.u, (-this.purlinSection.f / 2) * MM);
  }

  build(c: BuildContext): number {
    const { S, layout, u, n } = c;
    const clipCount = this.clip.build(c);
    for (const t of S.purlins) {
      for (const { start, length, holes } of layout.purlinJoints.segments) {
        this.member.place(c.slope, {
          origin: this.origin(c, t, start), xAxis: n, yAxis: u, axis: EZ,
          length, holes, warnings: layout.warn,
        });
      }
      this.connector.build(c, z => this.origin(c, t, z));
    }
    return clipCount;
  }

  cap(c: BuildContext, z: number, parent: Object3D) {
    const segment = c.layout.purlinJoints.segments.find(s => z > s.start && z < s.start + s.length);
    if (!segment) return;
    for (const t of c.S.purlins) {
      this.member.cap(parent, {
        origin: this.origin(c, t, z), xAxis: c.n, yAxis: c.u, axis: EZ,
        along: z - segment.start, length: segment.length, holes: segment.holes,
      });
    }
  }
}
