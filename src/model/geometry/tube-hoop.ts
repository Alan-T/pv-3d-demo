import { Matrix4, type BufferGeometry } from 'three';
import { tubeHoopSpec } from '../../domain/specs/tube-hoop-spec.ts';
import { EX, EY, EZ, MM } from './core.ts';
import { createPlateAssembly, type PlateSegmentSpec } from './plate-geometry.ts';

/** 以管心为原点，单片朝局部 +Z。B 片只偏移耳板，抱圆段仍贴合管壁。 */
export function createTubeHoopGeometry(d: number, part: 'A' | 'B') {
  const { pitch, height, thickness, overall, earGap, holeRadius, bendRadius: bend, chamfer } = tubeHoopSpec(d);
  const radius = d / 2, earZ = part === 'A' ? 0 : earGap;
  // 反弯圆心到管心的距离为 radius + bend，内外轮廓在同一条圆心连线上相切。
  const centerZ = earZ + bend;
  const angle = Math.asin(centerZ / (radius + bend));
  const start = (radius + bend) * Math.cos(angle);
  const half = (offset: number) => {
    const points: [number, number][] = [];
    for (let i = 0; i < 24; i++) {
      const a = Math.PI / 2 - (Math.PI / 2 - angle) * i / 24;
      points.push([(radius + offset) * Math.cos(a), (radius + offset) * Math.sin(a)]);
    }
    for (let i = 0; i <= 8; i++) {
      const a = angle + (Math.PI / 2 - angle) * i / 8;
      points.push([start - (bend - offset) * Math.cos(a), centerZ - (bend - offset) * Math.sin(a)]);
    }
    return points;
  };
  const curve = (offset: number) => {
    const right = half(offset);
    return right.slice(1).reverse().map(([x, z]): [number, number] => [-x, z]).concat(right);
  };
  const width = overall / 2 - start;
  const outline: PlateSegmentSpec['outline'] = chamfer ? [
    [0, 0], [width - chamfer, 0], [width, chamfer],
    [width, height - chamfer], [width - chamfer, height], [0, height],
  ] : { width, height };
  const ear = (sign: number): PlateSegmentSpec => ({
    outline, thickness,
    holes: [{ x: pitch / 2 - start, y: height / 2, radius: holeRadius }],
    transform: new Matrix4().makeBasis(EX.clone().multiplyScalar(sign), EY.clone().multiplyScalar(sign), EZ)
      .setPosition(sign * start * MM, -sign * height / 2 * MM, earZ * MM),
  });
  return createPlateAssembly([{
    outline: curve(0).concat(curve(thickness).reverse()), thickness: height,
    transform: new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, height / 2 * MM, 0),
  }, ear(1), ear(-1)]);
}

export function createTubeHoopPair(d: number, track: (geometry: BufferGeometry) => BufferGeometry) {
  return { A: track(createTubeHoopGeometry(d, 'A')), B: track(createTubeHoopGeometry(d, 'B')) };
}
