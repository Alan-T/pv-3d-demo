import { MathUtils, type Camera } from 'three';

const axes = [
  { label: 'X 北', color: '#ce3548' },
  { label: 'Y 上', color: '#008454' },
  { label: 'Z 东', color: '#2464db' },
];

export function projectAxes(camera: Camera) {
  // 视图矩阵前三列是世界轴在相机坐标系中的方向。SVG 的 Y 轴向下。
  const m = camera.matrixWorldInverse.elements;
  const projected = axes.map((axis, i) => {
    const x = m[4 * i], y = -m[4 * i + 1], z = m[4 * i + 2];
    const angle = Math.atan2(y, x);
    const scale = Math.hypot(x, y);
    const length = Math.max(10, 33 * scale);
    return {
      ...axis, x, y, z, angle, length, offset: 0,
      opacity: MathUtils.smoothstep(scale, 0.04, 0.32),
      visibility: MathUtils.smoothstep(scale, 0.04, 0.55),
      tx: (length + 16) * Math.cos(angle),
      ty: (length + 12) * Math.sin(angle),
    };
  });

  // 同向投影时让箭头和标注错开。接近平行时平滑过渡到固定顺序，避免叉积在零附近反复变号。
  for (const [i, a] of projected.entries()) {
    for (const b of projected.slice(i + 1)) {
      const alignment = Math.cos(a.angle - b.angle);
      if (alignment <= 0.75) continue;
      const cross = Math.sin(b.angle - a.angle);
      const preferred = i === 0 && b === projected[1] ? -1 : 1;
      const side = MathUtils.clamp(preferred + cross * 6, -1, 1);
      const spread = side * (alignment - 0.75) / 0.25;
      for (const [axis, shift, other] of [[a, -spread, b], [b, spread, a]] as const) {
        axis.offset = shift * 2.5 * other.opacity;
        axis.tx -= shift * 17 * Math.sin(axis.angle) * other.visibility;
        axis.ty += shift * 17 * Math.cos(axis.angle) * other.visibility;
      }
    }
  }

  // 轴转向视线时，按朝向选择两轴间的空位，避免标签穿过原点。
  const axial = projected.find(axis => axis.visibility < 1);
  if (axial) {
    const [a, b] = projected.filter(axis => axis !== axial);
    const offset = axial.z > 0 ? -18 : 18;
    axial.tx = MathUtils.lerp(offset * (a.x + b.x), axial.tx, axial.visibility);
    axial.ty = MathUtils.lerp(offset * (a.y + b.y), axial.ty, axial.visibility);
  }
  return { projected, axial };
}
