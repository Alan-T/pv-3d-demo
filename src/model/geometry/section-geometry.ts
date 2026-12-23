import * as THREE from 'three';
import type { Section, ChannelSection, RoundBarSection } from '../../domain/design-types.ts';
import { MM } from './core.ts';

type RoundTube = { type: 'roundTube'; d: number; t: number };
export type SectionProfile = Section | RoundTube | Pick<RoundBarSection, 'type' | 'd'>;

// 截面参数单位 mm。局部 x 沿截面高度，y 沿宽度，z 沿杆件长度。
// C 型钢腹板外表面在 y=0；圆管也以外包络 y=0 为基准，中心在 y=d/2。
function cChannelShape({ d: height, f: width, l: lip, t: thickness }: ChannelSection) {
  const d = height / 2 * MM, f = width * MM, l = lip * MM, t = thickness * MM;
  const points = [[-d, 0], [d, 0], [d, f], [d - l, f], [d - l, f - t], [d - t, f - t], [d - t, t],
    [-d + t, t], [-d + t, f - t], [-d + l, f - t], [-d + l, f], [-d, f]];
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
}

function roundTubeShape({ d, t }: RoundTube) {
  if (!Number.isFinite(d) || !Number.isFinite(t) || t <= 0 || d <= 2 * t) {
    throw new RangeError('圆管截面要求 d > 2t > 0（单位 mm）');
  }
  const radius = d / 2 * MM;
  const shape = new THREE.Shape();
  shape.absarc(0, radius, radius, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, radius, radius - t * MM, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return shape;
}

export function createSectionShape(section: SectionProfile) {
  switch (section.type) {
    case 'C': return cChannelShape(section);
    case 'L': {
      const { d, f, t } = section;
      if (!(t > 0 && d > t && f > t)) throw new RangeError('角钢截面要求 d、f > t > 0');
      return new THREE.Shape([[0,0],[d,0],[d,t],[t,t],[t,f],[0,f]]
        .map(([x,y]) => new THREE.Vector2(x * MM, y * MM)));
    }
    case 'roundTube': return roundTubeShape(section);
    case 'roundBar': {
      if (!Number.isFinite(section.d) || section.d <= 0) throw new RangeError('圆钢直径必须大于 0');
      const shape = new THREE.Shape();
      shape.absarc(0, 0, section.d * MM / 2, 0, Math.PI * 2, false);
      return shape;
    }
    default: throw new RangeError(`不支持的截面类型：${(section as { type: string }).type}`);
  }
}

/** 沿局部 z 拉伸 1 m，由构件放置矩阵缩放至实际长度。调用者负责释放。 */
export function createSectionGeometry(section: SectionProfile) {
  return new THREE.ExtrudeGeometry(createSectionShape(section), { depth: 1, bevelEnabled: false });
}

/** 与杆件共用轮廓（包含圆管内孔），避免剖切封口与实际截面不一致。 */
export function createSectionCapGeometry(section: SectionProfile) {
  return new THREE.ShapeGeometry(createSectionShape(section));
}
