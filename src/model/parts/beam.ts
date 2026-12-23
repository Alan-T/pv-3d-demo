import type { BufferGeometry } from 'three';
import { TIE_RULES } from '../../config/engineering-rules.ts';
import type { PartOptions, BuildContext } from '../part-types.ts';
import { addMember, EZ, EY, V, MM } from '../geometry/core.ts';
import { createDrilledChannelWebGeometry, type WebHole } from '../geometry/drilled-section-geometry.ts';

/**
 * 斜梁构件：每榀一根，搭在前后立柱上，立柱在斜梁上居中。
 * 立柱-斜梁节点：斜梁腹板贴立柱腹板，1 颗 M16×40 穿过立柱中心线上的竖向长圆孔，柱顶平切。
 */
export class BeamPart {
  private readonly beamSection;
  private readonly postFSection;
  private readonly postRSection;
  private readonly material;
  private readonly geometry;
  private readonly track;

  constructor({
    beamSection,
    postFSection,
    postRSection,
    beamMaterial,
    createSectionGeometry,
    track,
  }: PartOptions['beam']) {
    this.beamSection = beamSection;
    this.postFSection = postFSection;
    this.postRSection = postRSection;
    this.material = beamMaterial;
    this.geometry = track(createSectionGeometry(beamSection));
    this.track = track;
  }

  private frameGeometries(layout: BuildContext['layout'], length: number) {
    const { holeRadius } = TIE_RULES.beamTie;
    const holes = layout.zs.map((): WebHole[] => []);
    for (const { bay, start, end, height, holeDistance } of layout.beamTies.rods) {
      // 圆钢斜穿腹板，沿梁方向需同时容纳斜投影及半个板厚引起的偏移。
      const cosAngle = (end.z - start.z) / holeDistance;
      const sinAngle = Math.abs(end.along - start.along) / holeDistance;
      const halfLength = (holeRadius + this.beamSection.t / 2 * sinAngle) / cosAngle;
      holes[bay].push({ height, along: start.along, halfLength });
      holes[bay + 1].push({ height, along: end.along, halfLength });
    }
    const cache = new Map<string, BufferGeometry>();
    return holes.map(openings => {
      if (!openings.length) return this.geometry;
      const key = JSON.stringify(openings);
      let geometry = cache.get(key);
      if (!geometry) {
        geometry = this.track(createDrilledChannelWebGeometry(this.beamSection, length, openings, holeRadius));
        cache.set(key, geometry);
      }
      return geometry;
    });
  }

  build(c: BuildContext) {
    const { S, layout, zw, zBeamWeb, u, n, model, bolts } = c;
    const b0 = S.along(0);
    const span = u.clone().multiplyScalar(S.beamLen * MM);
    const geometries = this.frameGeometries(layout, S.beamLen);
    for (const [frame, z0] of layout.zs.entries()) {
      addMember(model, geometries[frame], this.material, V(b0.x, b0.y, z0 + zw), n, EZ, span);
      bolts.add('top', V(S.xf, S.holeF, z0 + zBeamWeb), EZ, EY, this.postFSection.t);
      bolts.add('top', V(S.xr, S.holeR, z0 + zBeamWeb), EZ, EY, this.postRSection.t);
    }
  }
}
