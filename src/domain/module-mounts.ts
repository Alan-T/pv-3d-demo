import { FIX, MODULE_MOUNTING, MOUNT_HOLE_RADIUS } from '../config/engineering-rules.ts';
import type { ModelParameters } from './design-types.ts';
import type { EWLayout } from './solve.ts';
import { CLAMP_PROFILE, type ClampSpec } from './specs/clamp-spec.ts';

const edge = CLAMP_PROFILE.side;
export const SIDE_STEM_OUTER = edge.w - (edge.foot + edge.stem) / 2 + edge.stem;
export const SIDE_BOLT_X = (edge.wall + SIDE_STEM_OUTER) / 2;

export interface ModuleMount {
  kind: 'module' | 'clampMid' | 'clampSide';
  /** 檩条上翼缘孔心，沿东西向的展开坐标，mm。 */
  z: number;
  radius: number;
  /** 头下支承面至螺母侧支承面，不含垫圈。 */
  stack: number;
  side: number;
}

/** 各道檩条共用的安装点。边压块以组件外边定位，螺栓在槽底中间。 */
export function calculateModuleMounts(
  p: Pick<ModelParameters, 'modW' | 'modT'>,
  { arrW, pitchEW, cols }: Pick<EWLayout, 'arrW' | 'pitchEW' | 'cols'>,
  purlinThickness: number,
  clamp: ClampSpec | null,
) {
  const mounts: ModuleMount[] = [];
  const half = arrW / 2;
  if (clamp) {
    const { mid, edge } = clamp;
    const top = purlinThickness + p.modT;
    for (let j = 1; j < cols; j++) {
      mounts.push({ kind: 'clampMid', z: -half + j * pitchEW - FIX.modGapEW / 2,
        radius: mid.holeDiameter / 2, stack: top - CLAMP_PROFILE.mid.floor, side: 1 });
    }
    for (const side of [-1, 1]) {
      mounts.push({ kind: 'clampSide', z: side * (half + SIDE_BOLT_X),
        radius: edge.holeDiameter / 2, stack: top - CLAMP_PROFILE.side.floor, side });
    }
  } else {
    const stack = purlinThickness + MODULE_MOUNTING.frameFlangeThickness;
    for (let j = 0; j < cols; j++) {
      const center = -half + j * pitchEW + p.modW / 2;
      for (const side of [-1, 1]) {
        const z = center + side * (p.modW / 2 - MODULE_MOUNTING.boltEdgeInset);
        mounts.push({ kind: 'module', z, radius: MOUNT_HOLE_RADIUS[8], stack, side });
      }
    }
  }
  return mounts;
}
