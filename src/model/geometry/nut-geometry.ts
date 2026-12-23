import * as THREE from 'three';
import { FASTENER_CHAMFER, getNutDimensions } from '../../domain/specs/fastener-spec.ts';
import { MM } from './core.ts';

// 只采样一次起点，避免圆孔首尾的近重合点让倒角在接缝处变形。
function polygon(sides: number, radius: number) {
  return Array.from({ length: sides }, (_, i) => {
    const angle = i * 2 * Math.PI / sides;
    return new THREE.Vector2(radius * MM * Math.cos(angle), radius * MM * Math.sin(angle));
  });
}

/** 通孔六角螺母，局部 +Z 指向杆端，z0 是垫圈侧端面的位置（mm）。 */
export function createNutGeometry(diameter: number, z0 = 0) {
  const { acrossFlats, nutHeight } = getNutDimensions(diameter);
  // 挤出会向外扩展倒角，先扣除两侧余量，保留公称对边和总高度。
  const bevel = FASTENER_CHAMFER;
  const shape = new THREE.Shape(polygon(6, (acrossFlats - 2 * bevel) / Math.sqrt(3)));
  const segments = 32;
  const boreRadius = diameter / 2 + bevel / Math.cos(Math.PI / segments);
  shape.holes.push(new THREE.Path(polygon(segments, boreRadius)));
  return new THREE.ExtrudeGeometry(shape, {
    depth: (nutHeight - 2 * bevel) * MM,
    bevelEnabled: true, bevelSegments: 1, bevelSize: bevel * MM, bevelThickness: bevel * MM,
  }).translate(0, 0, (z0 + bevel) * MM);
}
