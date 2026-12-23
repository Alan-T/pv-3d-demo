import { Matrix4, Shape } from 'three';
import { BEAM_TIE_GASKET } from '../../domain/specs/beam-tie-spec.ts';
import { MM } from './core.ts';
import type { PlateSegmentSpec } from './plate-geometry.ts';

type Point = [number, number];

/** 局部 XY 面贴斜梁腹板。上下两片扇形折边仅在靠梁的直边相连，弧边敞开。 */
export function sectorGasketPlates(rodAngle: number) {
  const { radius, height, thickness, boreRadius, notchRadius } = BEAM_TIE_GASKET;
  const half = height / 2, inner = half - thickness;
  const plate = new Shape();
  plate.absarc(0, 0, radius, 0, Math.PI, false);
  plate.absarc(0, 0, notchRadius, Math.PI, 0, true);
  const outline = plate.getPoints(24).map(({ x, y }): Point => [x, y]);
  const transformAt = (y: number) => new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, y * MM, 0);
  const plates: PlateSegmentSpec[] = [
    { outline, thickness, transform: transformAt(half) },
    { outline, thickness, transform: transformAt(-inner) },
  ];

  // 在 XZ 平面按圆钢斜投影让出穿杆口。大倾角时仅保留仍能连接两片板的三角形折边。
  const outer = Math.sqrt(radius ** 2 - thickness ** 2);
  const clearance = boreRadius / Math.cos(rodAngle);
  const back = Math.max(notchRadius, clearance);
  const shift = thickness * Math.tan(rodAngle);
  for (const side of [-1, 1]) {
    const front = Math.max(notchRadius, clearance + side * shift);
    if (Math.min(back, front) >= outer) continue;
    const contour: Point[] = [];
    if (back < outer) contour.push([side * back, 0], [side * outer, 0]);
    if (Math.max(back, front) >= outer) contour.push([side * outer, thickness * (outer - back) / (front - back)]);
    if (front < outer) contour.push([side * outer, thickness], [side * front, thickness]);
    plates.push({ outline: contour, thickness: 2 * inner, transform: transformAt(inner) });
  }
  return plates;
}
