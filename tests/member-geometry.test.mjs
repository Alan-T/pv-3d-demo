import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { MM, V } from '../src/model/geometry/core.ts';
import { createMemberGeometry } from '../src/model/geometry/drilled-section-geometry.ts';

function member(t, section, holes = [], onInvalidHole) {
  const length = 4000;
  const geometry = createMemberGeometry({ section, length, holes, onInvalidHole });
  const material = new MeshBasicMaterial({ side: DoubleSide });
  t.after(() => { geometry.dispose(); material.dispose(); });
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  assert.ok(Math.abs(min.z) < 1e-6 && Math.abs(max.z - 1) < 1e-6);
  const mesh = new Mesh(geometry, material);
  mesh.scale.z = length * MM;
  mesh.updateMatrixWorld();
  return (origin, direction) => {
    const ray = new Raycaster(V(...origin), new Vector3(...direction), 0, 10 * MM);
    return ray.intersectObject(mesh).length > 0;
  };
}

test('C 型钢同一根腹板和上下翼缘独立开孔，长圆孔沿指定方向保留直边与半圆', t => {
  const hits = member(t, { type: 'C', d: 100, f: 55, l: 20, t: 1.8 }, [
    { face: 'web', along: 100, radius: 7, slotLength: 40 },
    { face: 'web', along: 200, radius: 7, slotLength: 40, slotAxis: 'across' },
    { face: 'flangeTop', along: 100, radius: 7 },
    { face: 'flangeBottom', along: 100, radius: 7, offset: 6 },
  ]);
  const web = (x, z) => hits([x, -4, z], [0, 1, 0]);
  assert.equal(web(6, 112), false, '长圆孔直边内侧应贯通');
  assert.equal(web(7.1, 112), true);
  assert.equal(web(5, 119), true, '半圆外侧应保留钢板');
  assert.equal(web(0, 119), false);
  assert.equal(web(12, 206), false, '横向长圆孔');
  assert.equal(web(12, 207.1), true);
  assert.equal(web(19, 205), true);
  assert.equal(web(19, 200), false);
  for (const [side, center] of [[1, 27.5], [-1, 33.5]]) {
    const flange = y => hits([side * 54, y, 100], [-side, 0, 0]);
    assert.equal(flange(center - 6.8), false, '翼缘孔基准为完整截面宽度中点');
    assert.equal(flange(center + 6.8), false);
    assert.equal(flange(center + 7.2), true);
  }
});

test('角钢双肢开孔，共用孔只开一次，重叠和越界孔逐一反馈', t => {
  const hole = { face: 'legY', along: 100, radius: 7 };
  const issues = [];
  const hits = member(t, { type: 'L', d: 40, f: 35, t: 2 }, [
    hole, { ...hole }, { ...hole, along: 110 }, { ...hole, along: 5 },
    { ...hole, offset: 8, slotLength: 20, slotAxis: 'across' },
    { ...hole, face: 'legX', offset: 5 },
  ], (item, reason) => issues.push([item.along, reason]));
  assert.deepEqual(issues, [[110, 'overlap'], [5, 'outside'], [100, 'outside']]);
  assert.equal(hits([-4, 17.5, 100], [1, 0, 0]), false);
  assert.equal(hits([-4, 17.5, 110], [1, 0, 0]), false, '相交的第二个孔仍应贯通');
  assert.equal(hits([-4, 23.5, 105], [1, 0, 0]), true, '孔交界处保留两个圆外的钢板');
  assert.equal(hits([25, -4, 100], [0, 1, 0]), false);
  assert.equal(hits([15, -4, 100], [0, 1, 0]), true);
});

test('包含、相切、共边与交叉孔按真实边界贯通，保留凹角及相邻孔间的钢板', t => {
  const hole = { face: 'web', radius: 7 };
  const hits = member(t, { type: 'C', d: 100, f: 55, l: 20, t: 1.8 }, [
    { ...hole, radius: 3, along: 100 }, { ...hole, along: 100 },
    { ...hole, along: 200 }, { ...hole, along: 214 },
    { ...hole, along: 300, slotLength: 40 }, { ...hole, along: 320, slotLength: 40 },
    { ...hole, along: 400, slotLength: 40 }, { ...hole, along: 400, slotLength: 40, slotAxis: 'across' },
    { ...hole, along: 400, offset: 24 }, { ...hole, along: 400, offset: -30 },
  ]);
  const web = (x, z) => hits([x, -4, z], [0, 1, 0]);
  for (const [x, z] of [[6, 100], [0, 200], [0, 214], [6, 310], [0, 339], [0, 418], [18, 400], [28, 400], [-30, 400]]) {
    assert.equal(web(x, z), false, '孔内 ' + [x, z]);
  }
  for (const [x, z] of [[8, 100], [2, 207], [8, 310], [0, 341], [9, 409], [-21, 400]]) {
    assert.equal(web(x, z), true, '孔外 ' + [x, z]);
  }
});

test('实心圆钢的局部轴线穿过截面圆心', t => {
  const hits = member(t, { type: 'roundBar', d: 10 });
  for (const x of [-4.9, 0, 4.9]) assert.equal(hits([x, 0, -3], [0, 0, 1]), true);
  assert.equal(hits([5.1, 0, -3], [0, 0, 1]), false);
});
