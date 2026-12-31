import * as THREE from 'three';
import type { JointClip } from '../model/joint-view-types.ts';
import { jointClipRadius } from './joint-clipping.ts';

export interface JointLeader {
  sprite: THREE.Sprite;
  tip: THREE.Vector3;
  elevationTip?: THREE.Vector3;
}

const STUB = 14;
const GAP = 6;
const ROW = 21;
const GUTTER = STUB + GAP + 6;

/** 相机与文字共用一个预留区。竖屏把说明移到模型下方，避免长文字挤小模型。 */
export function calloutSpace(group: THREE.Object3D | undefined, width: number, height: number) {
  const labels: JointLeader[] = group?.userData.leaders ?? [];
  const scale = width < 520 ? 1 : 1.25;
  const longest = labels.reduce((max, { sprite: { userData } }) =>
    Math.max(max, userData.aspect * userData.px * scale), 0);
  const side = labels[0]?.sprite.userData.outside.screenSide ?? 0;
  const below = width < 520 && height > width && labels.length > 0;
  return {
    side, longest, below,
    x: below || !side ? 0 : side * (longest + GUTTER),
    y: below ? labels.length * ROW + 12 : 0,
  };
}

/** 一组引线复用一个顶点缓冲。箭头跟随真实安装点，折点、短横线和文字按屏幕像素排版。 */
export function createCalloutLines(clip: JointClip, leaders: JointLeader[], material: THREE.LineBasicMaterial) {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(leaders.length * 10 * 3), 3);
  geometry.setAttribute('position', positions.setUsage(THREE.DynamicDrawUsage));
  const lines = new THREE.LineSegments(geometry, material);
  lines.renderOrder = 1000;
  lines.frustumCulled = false;
  lines.userData.calloutLines = true;

  const last = new THREE.Matrix4();
  let lastScale = 0, lastWidth = 0, lastHeight = 0, lastFront = false;
  function update(camera: THREE.Camera, width: number, height: number, wpp: number, front: boolean) {
    if (lastScale === wpp && lastWidth === width && lastHeight === height && front === lastFront
      && last.equals(camera.matrixWorld)) return;
    last.copy(camera.matrixWorld);
    lastScale = wpp;
    lastWidth = width;
    lastHeight = height;
    lastFront = front;

    const group = lines.parent!;
    group.updateWorldMatrix(true, false);
    const { side, below, longest } = calloutSpace(group, width, height);
    const right = new THREE.Vector3().setFromMatrixColumn(last, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(last, 1);
    const rx = jointClipRadius(clip, right) / wpp, ry = jointClipRadius(clip, up) / wpp;
    const local = group.matrixWorld.clone().invert();
    const center = clip.center.clone().applyMatrix4(local);
    const axis = new THREE.Matrix3().setFromMatrix4(local);
    const rows = leaders.map(({ sprite, tip, elevationTip }) => {
      const point = front && elevationTip ? elevationTip : tip;
      const offset = point.clone().applyMatrix4(group.matrixWorld).sub(clip.center);
      return { sprite, x: offset.dot(right) / wpp, y: offset.dot(up) / wpp };
    });
    const edge = below ? width / 2 - longest - 18 : rx + GUTTER - GAP;
    const end = side * edge;
    const rowStep = below ? ROW : THREE.MathUtils.clamp(ry * 1.25 / Math.max(1, rows.length - 1), 24, 68);
    const first = below ? -ry - ROW : rowStep * (rows.length - 1) / 2;
    // 竖屏先在模型下方横向分开各条引线，再分别下折，避开前几行文字。
    const spacing = below ? THREE.MathUtils.clamp((width - longest - 50) / rows.length, 4, 12) : 0;
    const elbows = rows.map((_, i) => ({
      x: end - side * (STUB + i * spacing),
      y: below ? -ry - 4 : first - i * rowStep,
    }));
    // 两条引线相交时交换文字行一定会缩短总长。
    rows.sort((a, b) => below ? side * (b.x - a.x) : b.y - a.y);
    const distance = (tip: typeof rows[number], i: number) => Math.hypot(tip.x - elbows[i].x, tip.y - elbows[i].y);
    for (let pass = 0; pass < rows.length; pass++) {
      let changed = false;
      for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i], b = rows[j];
        if (distance(a, i) + distance(b, j) <= distance(a, j) + distance(b, i) + 1e-5) continue;
        rows[i] = b;
        rows[j] = a;
        changed = true;
      }
      if (!changed) break;
    }
    right.applyMatrix3(axis).multiplyScalar(wpp);
    up.applyMatrix3(axis).multiplyScalar(wpp);
    const point = new THREE.Vector3();
    let index = 0;
    function vertex(x: number, y: number) {
      point.copy(center).addScaledVector(right, x).addScaledVector(up, y);
      positions.setXYZ(index++, point.x, point.y, point.z);
    }
    rows.forEach(({ sprite, x, y }, i) => {
      const row = first - i * rowStep;
      const elbow = elbows[i];
      const dx = elbow.x - x, dy = elbow.y - y, length = Math.max(1, Math.hypot(dx, dy));
      const arrow = Math.min(9, length * .5) / length;
      vertex(x, y); vertex(elbow.x, elbow.y);
      if (below) { vertex(elbow.x, elbow.y); vertex(elbow.x, row); }
      vertex(elbow.x, row); vertex(end, row);
      for (const sign of [-1, 1]) {
        vertex(x, y);
        vertex(x + (dx - sign * dy * .38) * arrow, y + (dy + sign * dx * .38) * arrow);
      }
      sprite.position.copy(center)
        .addScaledVector(right, end + side * (GAP + sprite.scale.x / wpp / 2))
        .addScaledVector(up, row);
    });
    geometry.setDrawRange(0, index);
    positions.needsUpdate = true;
  }
  return { lines, update };
}
