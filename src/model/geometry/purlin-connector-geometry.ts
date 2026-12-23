import { Matrix4 } from 'three';
import type { spliceHoleAxes } from '../../domain/purlin-joints.ts';
import type { ConnectorSpec } from '../part-types.ts';
import { EX, EY, EZ, MM } from './core.ts';
import { createPlateAssembly, type PlateSegmentSpec } from './plate-geometry.ts';

/** 腹板和两翼缘的板面 x 沿檩条，y 沿板宽。14×25 长圆孔的长轴沿板宽。 */
export function createPurlinConnectorGeometry(spec: ConnectorSpec, axes: ReturnType<typeof spliceHoleAxes>) {
  const { length, d, f, t, slotWidth, slotLength } = spec;
  const holes = (face: typeof axes[number]['face']) => axes.filter(axis => axis.face === face).map(({ dz, across }) => ({
    x: length / 2 + dz, y: face === 'web' ? d / 2 + across : across, radius: slotWidth / 2, slotLength,
  }));
  const flange = (face: 'flangeTop' | 'flangeBottom', x: number): PlateSegmentSpec => ({
    outline: { width: length, height: f - t },
    thickness: t,
    holes: holes(face),
    transform: new Matrix4().makeBasis(EZ, EY, EX.clone().negate()).setPosition(x * MM, 0, 0),
  });
  return createPlateAssembly([
    {
      outline: { width: length, height: d },
      thickness: t,
      holes: holes('web'),
      transform: new Matrix4().makeBasis(EZ, EX, EY).setPosition(-d / 2 * MM, -t * MM, 0),
    },
    flange('flangeTop', d / 2),
    flange('flangeBottom', -d / 2 + t),
  ], length);
}
