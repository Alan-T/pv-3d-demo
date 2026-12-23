import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { MM, V } from '../src/model/geometry/core.ts';
import { createNutGeometry } from '../src/model/geometry/nut-geometry.ts';

for (const [diameter, flats, height, offset] of [[8, 13, 6.5, 4], [10, 17, 8], [12, 18, 10.8, 5.6], [16, 24, 14.8, 7]]) {
  test(`M${diameter} 螺母保留对边、高度、安装偏移、中心通孔和两端倒角`, t => {
    const z0 = offset ?? 0;
    const geometry = createNutGeometry(diameter, offset);
    const material = new MeshBasicMaterial({ side: DoubleSide });
    t.after(() => { geometry.dispose(); material.dispose(); });
    const mesh = new Mesh(geometry, material);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    assert.ok(Math.abs(min.z / MM - z0) < 1e-5);
    assert.ok(Math.abs(max.z / MM - z0 - height) < 1e-5);
    assert.ok(Math.abs(Math.min(max.x - min.x, max.y - min.y) / MM - flats) < 1e-5);

    const hits = (x, y) => new Raycaster(V(x, y, z0 - 1), new Vector3(0, 0, 1)).intersectObject(mesh);
    assert.equal(hits(0, 0).length, 0);
    // 同时覆盖圆孔闭合处和普通弧段，防止倒角接缝出现缺口。
    for (const [x, y] of [[1, 0], [0.8, 0.6]]) {
      const inner = diameter / 2 - 0.05, outer = diameter / 2 + 0.05;
      assert.equal(hits(x * inner, y * inner).length, 0);
      const rim = hits(x * outer, y * outer);
      assert.ok(rim.length >= 2);
      assert.ok(rim[0].point.z > min.z + 0.05 * MM && rim.at(-1).point.z < max.z - 0.05 * MM);
    }
  });
}
