import * as THREE from 'three';
import { BOLT_DIMENSIONS, FASTENER_CHAMFER, M8_SOCKET_HEAD, type FastenerSpec } from '../../domain/specs/fastener-spec.ts';
import { MM } from './core.ts';

const SHANK_SIDES = 16;
const THREAD_PITCH = { 8: 1.25, 12: 1.75, 16: 2 } as const; // 粗牙螺距（mm）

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
  const shank = cylinder(radius, spec.length, SHANK_SIDES);
  return chamferEnd(shank, radius, spec.length, 'tip').translate(0, 0, seat * MM);
}

/** 节点近景：只在螺母外端面到杆端倒角之间切出简化右旋外螺纹。局部 Z 坐标单位 mm。 */
export function createThreadedBoltShankGeometry(spec: Pick<FastenerSpec, 'diameter' | 'length'>, seat: number, nutEnd: number) {
  const radius = spec.diameter / 2, pitch = THREAD_PITCH[spec.diameter];
  const start = Math.max(seat, nutEnd), tip = seat + spec.length, shoulder = tip - FASTENER_CHAMFER;
  const dz = pitch / SHANK_SIDES;
  if (shoulder - start <= dz) return createBoltShankGeometry(spec, seat);

  const positions: number[] = [], indices: number[] = [];
  function vertex(side: number, r: number, z: number) {
    const angle = 2 * Math.PI * side / SHANK_SIDES;
    positions.push(Math.cos(angle) * r * MM, Math.sin(angle) * r * MM, z * MM);
    return positions.length / 3 - 1;
  }

  // 记录每条母线上最后生成的顶点。每向前推进一个顶点，与左右邻边各补一个三角形。
  const ring = Array.from({ length: SHANK_SIDES }, (_, i) => vertex(i, radius, seat));
  function advance(side: number, r: number, z: number) {
    const i = side % SHANK_SIDES;
    const next = vertex(i, r, z);
    indices.push(ring[(i + SHANK_SIDES - 1) % SHANK_SIDES], ring[i], next,
      ring[i], ring[(i + 1) % SHANK_SIDES], next);
    ring[i] = next;
  }

  function cap(z: number, top: boolean) {
    const center = vertex(0, 0, z);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % SHANK_SIDES];
      indices.push(center, top ? a : b, top ? b : a);
    });
  }

  cap(seat, false);
  if (start > seat) ring.forEach((_, i) => advance(i, radius, start));
  // 每圈三条螺旋线：牙底与两侧牙顶相距 3/8 螺距，首尾逐渐收浅，保留完整的倒角。
  for (let step = 1; start + step * dz < shoulder - 1e-4; step++) {
    const z = start + step * dz;
    const depth = Math.min(pitch * 0.55, (z - start) * 1.5, (shoulder - z) * 1.5);
    advance(step, radius - depth, z);
    advance(step + SHANK_SIDES * 3 / 8, radius, z);
    advance(step + SHANK_SIDES * 5 / 8, radius, z);
  }
  ring.forEach((_, i) => advance(i, radius, shoulder));
  ring.forEach((_, i) => advance(i, radius - FASTENER_CHAMFER, tip));
  cap(tip, true);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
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
