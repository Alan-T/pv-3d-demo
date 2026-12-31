import type { Group } from 'three';
import { rightSlopeMatrix } from '../model/roof.ts';
import type { JointSpecs } from '../model/joint-view-types.ts';
import type { RuntimeState } from './runtime-context.ts';

/** 视角切换只改变查看的坡面，表单、结果和整体视图仍以完整屋面为准。 */
export function selectedSlope(state: RuntimeState) {
  return state.roofSide === 'right' ? state.right : null;
}

/** 切换坡面、改变配置后，只允许取景到当前坡面实际存在的节点。 */
export function ensureJointSelection(state: RuntimeState) {
  const layout = selectedSlope(state)?.layout ?? state.layout;
  const specs = layout?.jointSpecs?.[state.jointType];
  if (specs?.[state.jointSel]) return;
  const available = specs?.findIndex(Boolean) ?? -1;
  if (available >= 0) state.jointSel = available;
  else state.jointType = 'foot';
}

/** 右坡节点使用独立计算的定位点。引线沿局部坐标绘制，文字仍保持屏幕正向。 */
export function placeRightAnnotations(mirrorX: number, specs: JointSpecs, annotations: Group) {
  const transform = rightSlopeMatrix(mirrorX);
  // 单柱的前、后选择复用同一柱顶及柱脚，避免对同一裁切盒变换两次。
  for (const spec of new Set(Object.values(specs).flat())) {
    if (!spec) continue;
    spec.clip.center.applyMatrix4(transform);
    spec.clip.axes?.forEach(axis => axis.transformDirection(transform));
  }
  for (const group of annotations.children) {
    group.matrix.premultiply(transform);
    group.matrixWorldNeedsUpdate = true;
    group.traverse(object => {
      const outside = object.userData.outside;
      if (outside?.screenSide) outside.screenSide *= -1;
    });
  }
}
