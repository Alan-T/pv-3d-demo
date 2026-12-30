import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { MOUNT_HOLE_RADIUS } from '../../config/engineering-rules.ts';
import type { PileSeal } from '../../domain/specs/screw-base-spec.ts';
import { MM, V } from './core.ts';

/** 所有曲面围绕竖直 Y 轴，方位角从 +Z 转向 +X。 */
const TAU = 2 * Math.PI;

function surface(slope = 0) {
  const positions: number[] = [], normals: number[] = [];
  return {
    quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, radial = 0, faceSlope = slope) {
      const normal = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
      const points = b.equals(c) ? [a, c, d] : a.equals(d) ? [a, b, c] : [a, b, c, a, c, d];
      for (const p of points) {
        positions.push(p.x, p.y, p.z);
        if (radial) normal.set(p.x, -faceSlope * Math.hypot(p.x, p.z), p.z).normalize().multiplyScalar(radial);
        normals.push(normal.x, normal.y, normal.z);
      }
    },
    finish() {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
      return geometry;
    },
  };
}

interface BoreRow { y: number; angles: readonly number[] }

/** 从下端起算标高。沿径向钻孔，内外壁使用相同的钻头圆周坐标，保留孔壁和管端环面。 */
export function createDrilledTube({ d, t }: { d: number; t: number }, height: number, rows: BoreRow[],
  { halfArc = Math.PI, footRadius = d / 2 } = {}) {
  const slope = (d / 2 - footRadius) / height;
  const outer = (d / 2 + footRadius) / 2, inner = outer - t, bore = MOUNT_HOLE_RADIUS[12];
  const holes = rows.filter(row => row.y > -bore && row.y < height + bore).sort((a, b) => a.y - b.y);
  const angles = [...new Set(holes.flatMap(hole => hole.angles))];
  const tube = surface(slope);
  function station(angle: number, offset = 0, rise = 0) {
    const point = (r: number, y: number) => {
      // 锥尖的孔位在锥中高处，离开孔边后延伸到上下端的母线。
      const radius = r + slope * (y - height / 2);
      const a = angle + Math.asin(offset / (y === 0 || y === height ? r : radius));
      return V(radius * Math.sin(a), y, radius * Math.cos(a));
    };
    const at = (y: number) => {
      const h = y < 1e-8 ? 0 : y > height - 1e-8 ? height : y;
      return { out: point(outer, h), inside: point(inner, h) };
    };
    const levels = [at(0)];
    for (const hole of holes) {
      const dy = rise > 1e-8 && hole.angles.includes(angle) ? rise : 0;
      levels.push(at(hole.y - dy), at(hole.y + dy));
    }
    levels.push(at(height));
    return { angle: (angle + Math.asin(offset / outer) + 1.5 * TAU) % TAU - Math.PI, levels };
  }
  const ring = [];
  const count = Math.ceil(48 * halfArc / Math.PI);
  for (let i = 0; i < count; i++) {
    const a = halfArc * (2 * i / count - 1);
    if (angles.every(b => Math.cos(a - b) < Math.cos(Math.asin(bore / inner)))) ring.push(station(a));
  }
  const open = halfArc < Math.PI;
  if (open) ring.push(station(halfArc));
  // 地面可能切过对穿孔或顶紧孔。在孔边与分界面的交点补一条母线，避免分段封住半孔。
  const samples = Array.from({ length: 13 }, (_, i) => Math.PI * i / 12);
  for (const { y } of holes) {
    for (const distance of [Math.abs(y), Math.abs(height - y)]) {
      if (distance >= bore) continue;
      const theta = Math.asin(distance / bore);
      if (samples.every(a => Math.abs(a - theta) > 1e-6)) samples.push(theta, Math.PI - theta);
    }
  }
  for (const a of angles) {
    for (const theta of samples) ring.push(station(a, bore * Math.cos(theta), bore * Math.sin(theta)));
  }
  ring.sort((a, b) => a.angle - b.angle);
  for (const [i, { levels: left }] of ring.entries()) {
    if (open && (i === 0 || i === ring.length - 1)) {
      // 对穿孔两侧的弧形加强板还需封住两条竖直边。
      for (let j = 0; j < left.length; j += 2) {
        const [lo, hi] = i === 0 ? [left[j], left[j + 1]] : [left[j + 1], left[j]];
        tube.quad(lo.inside, lo.out, hi.out, hi.inside);
      }
      if (i) break;
    }
    const right = ring[(i + 1) % ring.length].levels;
    for (let j = 0; j < left.length; j += 2) {
      const lo = left[j], hi = left[j + 1], nextLo = right[j], nextHi = right[j + 1];
      if (lo.out.y === hi.out.y && nextLo.out.y === nextHi.out.y) continue;
      tube.quad(lo.out, nextLo.out, nextHi.out, hi.out, 1);
      tube.quad(hi.inside, nextHi.inside, nextLo.inside, lo.inside, -1);
      if ((lo.out.y === 0 && nextLo.out.y === 0) || lo.out.y > left[j - 1].out.y || nextLo.out.y > right[j - 1].out.y) {
        tube.quad(lo.inside, nextLo.inside, nextLo.out, lo.out);
      }
      if ((hi.out.y === height * MM && nextHi.out.y === height * MM) || hi.out.y < left[j + 2].out.y || nextHi.out.y < right[j + 2].out.y) {
        tube.quad(hi.out, nextHi.out, nextHi.inside, hi.inside);
      }
    }
  }
  return tube.finish();
}

/** 单圈叶片的内缘贴桩，外径、螺距与板厚由套件决定。 */
export function createScrewFlight(radius: number, { diameter, pitch, thickness }: {
  diameter: number; pitch: number; thickness: number;
}) {
  const flight = surface();
  const steps = 64, outer = diameter / 2;
  function corners(i: number) {
    const turns = i / steps, a = TAU * turns - Math.PI / 2;
    const point = (r: number, dy: number) => V(r * Math.sin(a), turns * pitch + dy, r * Math.cos(a));
    return [point(radius, 0), point(outer, 0), point(outer, thickness), point(radius, thickness)];
  }
  let previous = corners(0);
  flight.quad(previous[0], previous[1], previous[2], previous[3]);
  for (let i = 1; i <= steps; i++) {
    const next = corners(i);
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      flight.quad(previous[j], next[j], next[k], previous[k]);
    }
    previous = next;
  }
  flight.quad(previous[3], previous[2], previous[1], previous[0]);
  return flight.finish();
}

/** 以桩顶为零点旋转闭合截面。圆周方向平滑，裙边、锥肩和顶口台阶分别计算法线。 */
export function createPileSeal({ postDiameter, pileDiameter, thickness: t, bottomY, shoulderY, topY, lipY, lipRadius }: PileSeal) {
  const post = postDiameter / 2, pile = pileDiameter / 2;
  const profile = [
    [pile, bottomY], [pile + t, bottomY], [pile + t, shoulderY], [post + t, topY],
    [post, topY], [post, lipY], [lipRadius, lipY], [pile, 0],
  ];
  const seal = surface(), steps = 48;
  const section = (angle: number) => profile.map(([r, y]) => V(r * Math.sin(angle), y, r * Math.cos(angle)));
  let previous = section(0);
  for (let i = 1; i <= steps; i++) {
    const next = section(TAU * i / steps);
    for (let j = 0; j < profile.length; j++) {
      const k = (j + 1) % profile.length;
      const dy = profile[k][1] - profile[j][1];
      const slope = dy ? (profile[k][0] - profile[j][0]) / dy : 0;
      seal.quad(previous[j], next[j], next[k], previous[k], Math.sign(dy), slope);
    }
    previous = next;
  }
  return seal.finish();
}
