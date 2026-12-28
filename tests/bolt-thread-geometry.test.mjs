import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { createBoltShankGeometry, createThreadedBoltShankGeometry } from '../src/model/geometry/bolt-geometry.ts';
import { MM } from '../src/model/geometry/core.ts';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} ≈ ${b} mm`);

for (const [diameter, length, seat, nutEnd, pitch] of [
  [8, 22, -5.4, 10.5, 1.25],
  [12, 35, -11.25, 16.4, 1.75],
  [16, 40, -8, 21.8, 2],
]) {
  test(`M${diameter} 节点螺杆只在外露段生成连续右旋牙形，保留杆端倒角`, t => {
    const geometry = createThreadedBoltShankGeometry({ diameter, length }, seat, nutEnd);
    t.after(() => geometry.dispose());
    const position = geometry.getAttribute('position');
    const points = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).divideScalar(MM));
    const tip = seat + length, radius = diameter / 2;
    close(Math.min(...points.map(p => p.z)), seat);
    close(Math.max(...points.map(p => p.z)), tip);
    const roots = [];
    for (const { x, y, z } of points) {
      const r = Math.hypot(x, y);
      if (r < 1e-4) continue; // 端面中心
      assert.ok(r <= radius + 1e-4);
      if (z <= nutEnd + 1e-4 || Math.abs(z - tip + 0.6) < 1e-4) close(r, radius);
      else if (Math.abs(z - tip) < 1e-4) close(r, radius - 0.6);
      else if (r < radius - 0.1) roots.push({ x, y, z });
    }
    // 相同母线相邻两牙相差一个螺距，旋转 90° 牙底前进 1/4 螺距。
    const alongX = roots.filter(p => p.x > 0 && Math.abs(p.y) < 1e-4).map(p => p.z).sort((a, b) => a - b);
    assert.ok(alongX.length >= 2);
    close(alongX[1] - alongX[0], pitch);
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

test('螺母遮住杆端或只露出倒角时保持光杆', t => {
  const spec = { diameter: 12, length: 35 }, seat = -18.2;
  const plain = createBoltShankGeometry(spec, seat);
  t.after(() => plain.dispose());
  for (const nutEnd of [16.4, 17.8]) {
    const geometry = createThreadedBoltShankGeometry(spec, seat, nutEnd);
    t.after(() => geometry.dispose());
    assert.deepEqual(geometry.attributes.position.array, plain.attributes.position.array);
  }
});
