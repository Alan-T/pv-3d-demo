import { Matrix4 } from 'three';
import type { ModelParameters } from '../domain/design-types.ts';
import { createBracket, type BracketDependencies } from './bracket.ts';
import { MM } from './geometry/core.ts';

/** 右坡局部坐标从低端指向屋脊。只换南北轴，保留东西榀序、标高和每个紧固件的局部坐标。 */
export function rightSlopeMatrix(mirrorX: number) {
  return new Matrix4().set(
    -1, 0, 0, mirrorX * MM,
     0, 1, 0, 0,
     0, 0, 1, 0,
     0, 0, 0, 1,
  );
}

export function createRoof(parameters: ModelParameters, dependencies: BracketDependencies) {
  const frame = dependencies.solvers.layoutEW(parameters, dependencies.sections);
  const left = createBracket(parameters, dependencies, frame);
  const { roof } = left.solution;
  if (!roof) return { left, right: null };

  // 右坡由独立的柱长、分段和拉杆孔位装配。坡面坐标变换放在组上，不向实例矩阵写入负缩放。
  const right = createBracket(parameters, dependencies, frame, 'right');
  right.model.matrixAutoUpdate = false;
  right.model.matrix.copy(rightSlopeMatrix(roof.mirrorX));
  right.model.matrixWorldNeedsUpdate = true;
  return { left, right };
}
