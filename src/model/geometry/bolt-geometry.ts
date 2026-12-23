import * as THREE from 'three';
import { BOLT_DIMENSIONS, FASTENER_CHAMFER, M8_SOCKET_HEAD, type FastenerSpec } from '../../domain/specs/fastener-spec.ts';
import { MM } from './core.ts';

/** 毛坯沿局部 +Z 从 0 到 height，轴向分两段。只移动外周顶点，保留承压面和内六角孔。 */
function chamferEnd(geometry: THREE.BufferGeometry, radius: number, height: number, end: 'head' | 'tip', inset = FASTENER_CHAMFER) {
  const face = end === 'head' ? 0 : height;
  const shoulder = end === 'head' ? FASTENER_CHAMFER : height - FASTENER_CHAMFER;
  const scale = (radius - inset) / radius;
  const vertices = geometry.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
    if (Math.abs(Math.hypot(x, y) - radius * MM) > 1e-8) continue;
    if (Math.abs(z - face * MM) < 1e-8) {
      vertices.setXY(i, x * scale, y * scale);
    } else if (Math.abs(z - height * MM / 2) < 1e-8) {
      vertices.setZ(i, shoulder * MM);
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}

function cylinder(radius: number, height: number, sides: number) {
  return new THREE.CylinderGeometry(radius * MM, radius * MM, height * MM, sides, 2)
    .rotateX(Math.PI / 2).translate(0, 0, height * MM / 2);
}

/** 承压面为 seat，螺杆由此向 +Z 延伸，倒角包含在公称长度内。 */
export function createBoltShankGeometry(spec: Pick<FastenerSpec, 'diameter' | 'length'>, seat: number) {
  const radius = spec.diameter / 2;
  const shank = cylinder(radius, spec.length, 16);
  return chamferEnd(shank, radius, spec.length, 'tip').translate(0, 0, seat * MM);
}

export function createHexHeadGeometry(diameter: FastenerSpec['diameter'], seat: number) {
  const { acrossFlats, headHeight } = BOLT_DIMENSIONS[diameter];
  const radius = acrossFlats / Math.sqrt(3);
  const head = cylinder(radius, headHeight, 6);
  // 六角头按每个平面内收倒角宽度，换算到顶点半径。
  const inset = 2 * FASTENER_CHAMFER / Math.sqrt(3);
  return chamferEnd(head, radius, headHeight, 'head', inset).translate(0, 0, (seat - headHeight) * MM);
}

/** 内六角头带凹槽的前半段，孔底由后半段的圆柱端面封闭。 */
export function createSocketRimGeometry(seat: number) {
  const { diameter, acrossFlats, height, recessDepth } = M8_SOCKET_HEAD;
  const radius = diameter / 2;
  const hexRadius = acrossFlats * MM / Math.sqrt(3);
  const outline = new THREE.Shape();
  outline.absarc(0, 0, radius * MM, 0, 2 * Math.PI, false);
  const recess = new THREE.Path(Array.from({ length: 6 }, (_, i) => {
    const angle = -i * Math.PI / 3;
    return new THREE.Vector2(hexRadius * Math.cos(angle), hexRadius * Math.sin(angle));
  }));
  outline.holes.push(recess);
  const rim = new THREE.ExtrudeGeometry(outline, { depth: recessDepth * MM, steps: 2, curveSegments: 12, bevelEnabled: false });
  return chamferEnd(rim, radius, recessDepth, 'head').translate(0, 0, (seat - height) * MM);
}
