import { Matrix4 } from 'three';
import type { screwPostKit } from '../../domain/specs/tube-hoop-spec.ts';
import { EX, EY, EZ, MM } from './core.ts';
import { createPlateAssembly, type PlateSegmentSpec } from './plate-geometry.ts';

type PostHinge = ReturnType<typeof screwPostKit>['hinge'];

/** 铰轴为原点，X 沿斜梁，Y 指向斜梁下翼缘，Z 沿铰轴。 */
export function createPostHinge(hinge: PostHinge) {
  const { length, width, height, thickness, pivotDepth, innerRadius, straightHeight, bottomWidth,
    pinHoleDiameter, beamOffsets, slotLength, slotWidth } = hinge;
  const x = length / 2, z = width / 2, tip = bottomWidth / 2;
  const outerRadius = innerRadius + thickness;
  const flat = z - outerRadius, bendY = pivotDepth - outerRadius;
  const shoulder = pivotDepth - straightHeight, bottom = pivotDepth - height;
  const top: PlateSegmentSpec = {
    outline: [[-x, -flat], [x, -flat], [x, flat], [-x, flat]],
    thickness,
    holes: beamOffsets.map(offset => ({
      x: offset, y: 0, radius: slotWidth / 2, slotLength, slotAxis: 'across',
    })),
    transform: new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, pivotDepth * MM, 0),
  };
  const cheek = (startZ: number): PlateSegmentSpec => ({
    outline: [[-x, bendY], [-x, shoulder], [-tip, bottom], [tip, bottom], [x, shoulder], [x, bendY]],
    thickness, holes: [{ x: 0, y: 0, radius: pinHoleDiameter / 2 }],
    transform: new Matrix4().makeTranslation(0, 0, startZ * MM),
  });

  // 在 YZ 截面绘制同心四分之一圆弧，内外弧分别与顶板和耳板相切。
  function bend(side: number): PlateSegmentSpec {
    const segments = 12;
    const arc = (radius: number) => Array.from({ length: segments + 1 }, (_, i): [number, number] => {
      const angle = i * Math.PI / (2 * segments);
      return [bendY + radius * Math.cos(angle), side * (flat + radius * Math.sin(angle))];
    });
    return {
      outline: arc(outerRadius).concat(arc(innerRadius).reverse()), thickness: length,
      transform: new Matrix4().makeBasis(EY, EZ, EX).setPosition(-x * MM, 0, 0),
    };
  }

  return createPlateAssembly([top, bend(-1), bend(1), cheek(-z), cheek(z - thickness)]);
}
