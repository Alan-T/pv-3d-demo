import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BEAM_TIE_GASKET } from '../../domain/specs/beam-tie-spec.ts';
import { MM } from './core.ts';

// 局部 XY 面贴斜梁腹板。上下两片扇形折边仅在靠梁的直边相连，弧边敞开。
export function createSectorGasketGeometry(rodAngle: number) {
  const { radius, height, thickness, boreRadius, notchRadius } = BEAM_TIE_GASKET;
  const half = height / 2;
  const inner = half - thickness;
  const plate = new THREE.Shape();
  plate.absarc(0, 0, radius * MM, 0, Math.PI, false);
  plate.absarc(0, 0, notchRadius * MM, Math.PI, 0, true);
  plate.closePath();
  const upper = new THREE.ExtrudeGeometry(plate, {
    depth: thickness * MM, bevelEnabled: false, curveSegments: 24,
  }).rotateX(Math.PI / 2).translate(0, half * MM, 0);
  const lower = upper.clone().translate(0, -(height - thickness) * MM, 0);
  const parts = [upper, lower];

  // 在 XZ 平面按圆钢斜投影让出穿杆口。孔口随板厚偏移，斜穿时保留仍能连接两片板的部分。
  const outer = Math.sqrt(radius ** 2 - thickness ** 2);
  const clearance = boreRadius / Math.cos(rodAngle);
  const back = Math.max(notchRadius, clearance);
  const shift = thickness * Math.tan(rodAngle);
  for (const side of [-1, 1]) {
    const front = Math.max(notchRadius, clearance + side * shift);
    if (Math.min(back, front) >= outer) continue;
    const point = (x: number, z: number) => new THREE.Vector2(side * x * MM, z * MM);
    const contour = [];
    if (back < outer) contour.push(point(back, 0), point(outer, 0));
    if (Math.max(back, front) >= outer) contour.push(point(outer, thickness * (outer - back) / (front - back)));
    if (front < outer) contour.push(point(outer, thickness), point(front, thickness));
    const fold = new THREE.ExtrudeGeometry(new THREE.Shape(contour), { depth: 2 * inner * MM, bevelEnabled: false });
    parts.push(fold.rotateX(Math.PI / 2).translate(0, inner * MM, 0));
  }
  const gasket = BufferGeometryUtils.mergeBufferGeometries(parts);
  parts.forEach(part => part.dispose());
  return gasket;
}
