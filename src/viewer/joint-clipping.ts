import { Box3, Plane, Vector3 } from 'three';
import { MM } from '../model/geometry/core.ts';
import type { JointClip } from '../model/joint-view-types.ts';

/** 包住实际安装点及构件外缘，沿最长边两端各留 padding mm。 */
export function jointClipFromBounds(bounds: Box3, padding = 0): JointClip {
  const { x, y, z } = bounds.getSize(new Vector3());
  return { center: bounds.getCenter(new Vector3()), size: Math.max(x, y, z) / MM + 2 * padding };
}

export function jointClipBounds({ center, size }: JointClip) {
  return new Box3().setFromCenterAndSize(center, new Vector3().setScalar(size * MM));
}

/** 六个法向量都指向正方体内部，模型裁切和截面封口使用相同的平面。 */
export function jointClippingPlanes({ center, size }: JointClip) {
  const half = size * MM / 2;
  return [
    new Plane(new Vector3(1, 0, 0), half - center.x),
    new Plane(new Vector3(-1, 0, 0), half + center.x),
    new Plane(new Vector3(0, 1, 0), half - center.y),
    new Plane(new Vector3(0, -1, 0), half + center.y),
    new Plane(new Vector3(0, 0, 1), half - center.z),
    new Plane(new Vector3(0, 0, -1), half + center.z),
  ];
}
