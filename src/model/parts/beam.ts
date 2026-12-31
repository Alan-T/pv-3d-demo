import type { PartOptions, BuildContext } from '../part-types.ts';
import { EZ, EY, V } from '../geometry/core.ts';
import { StructuralMemberPart } from './structural-member.ts';

/** 斜梁腹板贴立柱腹板，同榀柱顶螺栓从柱侧穿向斜梁。 */
export class BeamPart {
  private readonly member;

  constructor({ beamSection, beamMaterial, memberCache, track }: PartOptions['beam']) {
    this.member = new StructuralMemberPart({ name: '斜梁', jointRole: 'beam', section: beamSection, material: beamMaterial, memberCache, track });
  }

  build({ S, layout, zw, u, n, model, bolts }: BuildContext) {
    const start = S.along(0);
    for (const [frame, z] of layout.zs.entries()) {
      this.member.place(model, {
        origin: V(start.x, start.y, z + zw), xAxis: n, yAxis: EZ, axis: u,
        length: S.beamLen, holes: layout.beamHoles[frame], warnings: layout.warn,
      });
      for (const { top, screwPile } of layout.joints) {
        if (screwPile) continue; // 圆管柱顶由铰链连接器通过斜梁下翼缘的两个孔连接。
        bolts.add('top', V(top.x, top.y, z + zw + top.dz), EZ, EY, top.stack);
      }
    }
  }
}
