import { Box3, Plane, Vector3, type Matrix4 } from 'three';
import { EX, EY, EZ, MM } from '../model/geometry/core.ts';
import type { JointClip } from '../model/joint-view-types.ts';

/** 包住实际安装点及构件外缘，沿最长边两端各留 padding mm。 */
export function jointClipFromBounds(bounds: Box3, padding = 0, placement?: Matrix4): JointClip {
  const { x, y, z } = bounds.getSize(new Vector3());
  const clip: JointClip = { center: bounds.getCenter(new Vector3()), size: Math.max(x, y, z) / MM + 2 * padding };
  if (placement) {
    clip.center.applyMatrix4(placement);
    clip.axes = [EX.clone().transformDirection(placement), EY.clone().transformDirection(placement), EZ.clone().transformDirection(placement)];
  }
  return clip;
}

/** 用实际安装轴投影，取景和快速筛选实例都能覆盖完整的旋转裁切盒。 */
export function jointClipRadius({ axes = [EX, EY, EZ], size }: JointClip, direction: Vector3) {
  return axes.reduce((r, axis) => r + Math.abs(direction.dot(axis)), 0) * size * MM / 2;
}

export function jointClipBounds(clip: JointClip) {
  const half = new Vector3(jointClipRadius(clip, EX), jointClipRadius(clip, EY), jointClipRadius(clip, EZ));
  return new Box3().setFromCenterAndSize(clip.center, half.multiplyScalar(2));
}

/** 六个法向量都指向正方体内部，模型裁切和截面封口使用相同的平面。 */
export function jointClippingPlanes({ center, size, axes = [EX, EY, EZ] }: JointClip) {
  const half = size * MM / 2;
  return axes.flatMap(axis => [
    new Plane(axis.clone(), half - axis.dot(center)),
    new Plane(axis.clone().negate(), half + axis.dot(center)),
  ]);
}
