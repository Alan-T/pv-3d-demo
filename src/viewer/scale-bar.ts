import { PerspectiveCamera, type OrthographicCamera, type Vector3 } from 'three';
import { MM } from '../model/geometry/core.ts';

export interface ScaleBar {
  width: number;
  label: string;
}

const MAX_WIDTH = 128;

export function scaleBarForView(camera: OrthographicCamera | PerspectiveCamera, target: Vector3, viewportWidth: number): ScaleBar {
  // 投影矩阵已包含缩放。用 CSS 像素计算，透视视图以相机目标点所在的平面为准。
  const perspective = camera instanceof PerspectiveCamera;
  const depth = perspective ? camera.position.distanceTo(target) : 1;
  const mmPerPixel = 2 * depth / (camera.projectionMatrix.elements[0] * Math.max(viewportWidth, 1) * MM);
  const limit = MAX_WIDTH * mmPerPixel;
  const base = 10 ** Math.floor(Math.log10(limit));
  const length = base * (limit >= 5 * base ? 5 : limit >= 2 * base ? 2 : 1);
  const value = length >= 1000 ? `${length / 1000} m` : `${length} mm`;
  return {
    width: Math.round(length / mmPerPixel * 100) / 100,
    label: perspective ? `≈ ${value}` : value,
  };
}
