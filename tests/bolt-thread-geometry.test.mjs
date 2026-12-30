import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { createThreadedBoltShankGeometry } from '../src/model/geometry/bolt-geometry.ts';
import { MM } from '../src/model/geometry/core.ts';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} ≈ ${b} mm`);

for (const [diameter, length, pitch] of [
  [8, 22, 1.25],
  [10, 30, 1.5],
  [12, 45, 1.75],
  [12, 120, 1.75],
  [16, 40, 2],
]) {
  test(`M${diameter}*${length} 节点螺杆从头下到杆端倒角均为连续右旋全牙`, t => {
    const geometry = createThreadedBoltShankGeometry({ diameter, length });
    t.after(() => geometry.dispose());
    const position = geometry.getAttribute('position');
    const points = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).divideScalar(MM));
    const tip = length, radius = diameter / 2;
    close(Math.min(...points.map(p => p.z)), 0);
    close(Math.max(...points.map(p => p.z)), tip);
    const roots = [];
    for (const { x, y, z } of points) {
      const r = Math.hypot(x, y);
      if (r < 1e-4) continue; // 端面中心
      assert.ok(r <= radius + 1e-4);
      if (z <= 1e-4 || Math.abs(z - tip + 0.6) < 1e-4) close(r, radius);
      else if (Math.abs(z - tip) < 1e-4) close(r, radius - 0.6);
      else if (r < radius - 0.1) roots.push({ x, y, z });
    }
    // 相同母线相邻两牙相差一个螺距，旋转 90° 牙底前进 1/4 螺距。
    const alongX = roots.filter(p => p.x > 0 && Math.abs(p.y) < 1e-4).map(p => p.z).sort((a, b) => a - b);
    close(alongX[0], pitch);
    assert.ok(tip - 0.6 - alongX.at(-1) <= pitch + 1e-4);
    for (let i = 1; i < alongX.length; i++) close(alongX[i] - alongX[i - 1], pitch);
    assert.ok(roots.some(p => p.y > 0 && Math.abs(p.x) < 1e-4 && Math.abs(p.z - alongX[0] - pitch / 4) < 1e-4));

    // 封口与牙形接缝处，每条边都由相反绕序的两面共享。
    const edges = new Set(), indices = geometry.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = indices[i + j], b = indices[i + (j + 1) % 3];
        edges.add(`${a}:${b}`);
      }
    }
    assert.equal(edges.size, indices.length);
    for (const edge of edges) assert.ok(edges.has(edge.split(':').reverse().join(':')));
  });
}
