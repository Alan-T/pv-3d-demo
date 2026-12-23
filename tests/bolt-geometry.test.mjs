import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, MeshBasicMaterial, Vector3 } from 'three';
import { MM } from '../src/model/geometry/core.ts';
import { BoltsPart } from '../src/model/parts/bolts.ts';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-4, `${actual} ≈ ${expected} mm`);

// 量取指定端面或倒角交界处的外接半径，避免依赖网格顶点排列。
function radiusAt(geometry, z) {
  const p = geometry.getAttribute('position');
  let radius = 0;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getZ(i) / MM - z) < 1e-4) radius = Math.max(radius, Math.hypot(p.getX(i), p.getY(i)) / MM);
  }
  assert.ok(radius > 0, `缺少 z = ${z} mm 的截面`);
  return radius;
}

test('M8、M12、M16 外六角头和杆端倒角保留支承面、标称长度及螺母位置', t => {
  const resources = [];
  const track = item => { resources.push(item); return item; };
  t.after(() => resources.forEach(item => item.dispose()));
  const steel = track(new MeshBasicMaterial()), nut = track(new MeshBasicMaterial()), other = track(new MeshBasicMaterial());
  const bolts = new BoltsPart({
    beamSection: { t: 2 }, purlinSection: { t: 1.8 }, CLIP: { t: 6 }, track,
    boltSteelMaterial: steel, nutMaterial: nut, washerMaterial: other, springMaterial: other, slotMaterial: other,
  });
  for (const [kind, diameter, flats, height, length, seat, nutStart] of [
    ['module', 8, 13, 5.3, 22, -5.4, 4],
    ['clip', 12, 18, 7.5, 35, -10.5, 5.6],
    ['top', 16, 24, 10, 40, -8, 7],
  ]) {
    const group = new Group(), batch = bolts.collector(33);
    batch.add(kind, new Vector3(), new Vector3(0, 0, 1), new Vector3(0, 1, 0), kind === 'top' ? 3 : undefined);
    assert.equal(batch.flush(group, group)[`m${diameter}`], 1);
    const geometries = material => group.children.filter(m => m.material === material).map(m => {
      m.geometry.computeBoundingBox();
      return m.geometry;
    });
    const [head, shank] = geometries(steel).sort((a, b) => a.boundingBox.max.z - b.boundingBox.max.z);
    const front = seat - height, end = seat + length;
    close(head.boundingBox.min.z / MM, front);
    close(head.boundingBox.max.z / MM, seat);
    close(radiusAt(head, seat) * Math.sqrt(3), flats);
    close(radiusAt(head, front + 0.6) * Math.sqrt(3), flats);
    close(radiusAt(head, front) * Math.sqrt(3), flats - 1.2);
    close(shank.boundingBox.min.z / MM, seat);
    close(shank.boundingBox.max.z / MM, end);
    close(radiusAt(shank, end - 0.6), diameter / 2);
    close(radiusAt(shank, end), diameter / 2 - 0.6);
    close(geometries(nut)[0].boundingBox.min.z / MM, nutStart);
  }
});
