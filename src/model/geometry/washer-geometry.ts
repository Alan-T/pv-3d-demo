import * as THREE from 'three';
import { MM } from './core.ts';

type WasherSize = { innerRadius: number; outerRadius: number; thickness: number };

/** 局部 +Z 指向螺母。平垫保留中心通孔，弹垫在左上方留开口。 */
export function createWasherGeometry(size: WasherSize, type: 'flat' | 'spring', z0 = 0, curveSegments = 32) {
  const shape = new THREE.Shape();
  if (type === 'spring') {
    const gap = 0.12;
    const start = 3 * Math.PI / 4 + gap;
    const end = start + 2 * Math.PI - 2 * gap;
    shape.absarc(0, 0, size.outerRadius * MM, start, end, false);
    shape.absarc(0, 0, size.innerRadius * MM, end, start, true);
    shape.closePath();
  } else {
    shape.absarc(0, 0, size.outerRadius * MM, 0, 2 * Math.PI, false);
    const bore = new THREE.Path();
    bore.absarc(0, 0, size.innerRadius * MM, 0, 2 * Math.PI, true);
    shape.holes.push(bore);
  }
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: size.thickness * MM, bevelEnabled: false, curveSegments,
  });
  return geometry.translate(0, 0, z0 * MM);
}
