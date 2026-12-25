import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DoubleSide, Group, Matrix4, MeshBasicMaterial, Raycaster } from 'three';
import { EX, EY, EZ, V } from '../src/model/geometry/core.ts';
import { createMemberGeometry } from '../src/model/geometry/drilled-section-geometry.ts';
import { createClippingCaps } from '../src/model/geometry/clipping-caps.ts';
import { jointClippingPlanes } from '../src/viewer/joint-clipping.ts';
import { MemberGeometryCache, StructuralMemberPart } from '../src/model/parts/structural-member.ts';

test('相邻重建只复用匹配的型材，保留孔位告警，旧几何和关闭时的几何各释放一次', t => {
  const material = new MeshBasicMaterial();
  const cache = new MemberGeometryCache();
  t.after(() => { cache.dispose(); material.dispose(); });
  const section = { type: 'C', d: 90, f: 55, l: 20, t: 3 };
  const released = [];
  function build(shift, warnings, align) {
    const member = new StructuralMemberPart({
      name: '斜梁', section, material, memberCache: cache, align,
      track: () => assert.fail('缓存资源不能同时由场景负责释放'),
    });
    return member.geometry(1100, [
      { face: 'web', along: 300 + shift, radius: 7 },
      { face: 'web', along: 0, radius: 7 },
    ], warnings);
  }
  const warnings = [];
  const first = cache.rebuild(() => build(0, warnings));
  first.addEventListener('dispose', () => released.push(first));
  assert.match(warnings[0], /超出板面/);
  const next = [];
  const second = cache.rebuild(() => {
    assert.equal(build(0, next), first);
    const rotated = build(0, next, new Matrix4().makeRotationZ(Math.PI / 2));
    assert.notEqual(rotated, first);
    return rotated;
  });
  assert.deepEqual(next, warnings);
  second.addEventListener('dispose', () => released.push(second));
  assert.equal(released.length, 0);
  const changed = cache.rebuild(() => build(5, []));
  assert.notEqual(changed, first);
  const cold = createMemberGeometry({ section, length: 1100, holes: [{ face: 'web', along: 305, radius: 7 }] });
  t.after(() => cold.dispose());
  assert.deepEqual(changed.getAttribute('position').array, cold.getAttribute('position').array);
  assert.deepEqual(released, [first, second]);
  changed.addEventListener('dispose', () => released.push(changed));
  cache.dispose();
  cache.dispose();
  assert.deepEqual(released, [first, second, changed]);
});

test('同规格杆件按孔位和实际长度复用几何，裁切到孔内不会补满整块腹板', t => {
  const track = resource => { t.after(() => resource.dispose()); return resource; };
  const material = track(new MeshBasicMaterial({ side: DoubleSide }));
  const member = new StructuralMemberPart({
    section: { type: 'C', d: 90, f: 55, l: 20, t: 3 }, material, track,
  });
  const parent = new Group();
  const frame = { origin: V(0, 0, 0), xAxis: EX, yAxis: EY, axis: EZ };
  const holes = [{ face: 'web', along: 200, radius: 7 }];
  const place = (length, holes) => member.place(parent, { ...frame, length, holes }).geometry;
  const drilled = place(1000, holes);
  assert.equal(drilled, place(1000, structuredClone(holes)));
  assert.notEqual(drilled, place(1200, holes));
  assert.notEqual(drilled, place(1000, [{ ...holes[0], along: 210 }]));
  assert.equal(place(1000), place(1200, []));
  for (const along of [200, 300]) {
    const planes = jointClippingPlanes({ center: V(0, 0, along + 100), size: 200 });
    const caps = createClippingCaps(parent.children[0], planes, { track });
    caps.updateMatrixWorld(true);
    const hit = x => new Raycaster(V(x, 1, along - 5), EZ, 0, .01).intersectObject(caps, true).length > 0;
    assert.equal(hit(0), along === 300);
    assert.equal(hit(9), true);
    assert.equal(hit(-9), true);
  }
});
