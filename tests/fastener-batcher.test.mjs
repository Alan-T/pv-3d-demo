import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { MM, V, EZ, EY } from '../src/model/geometry/core.ts';
import { FastenerBatcher } from '../src/model/geometry/fastener-batcher.ts';
import { BoltsPart } from '../src/model/parts/bolts.ts';

function fixture(t) {
  const resources = new Set();
  const track = resource => {
    assert.ok(!resources.has(resource), '每个资源只登记一次');
    resources.add(resource);
    return resource;
  };
  t.after(() => resources.forEach(item => item.dispose()));
  const material = track(new MeshBasicMaterial());
  return { material, track, resources };
}

test('同一节点相同夹持厚度的 M12 可以合批，拼接与檩条拉杆用量和安装分组保持独立', t => {
  const { material, track, resources } = fixture(t);
  const fasteners = new BoltsPart({
    boltSteelMaterial: material, track,
  });
  const first = fasteners.collector(), second = fasteners.collector();
  const frame = new Group(), slope = new Group(), ties = new Group();
  for (const [i, kind] of ['clip', 'clipWeb', 'splice', 'purlinTie'].entries()) {
    first.add(kind, V(i * 100, 0, 0), EZ, EY, 5);
  }
  second.add('postTie', V(0, 50, 0), EZ, EY, 5);
  second.add('postTie', V(0, 100, 0), EZ, EY, 6);
  assert.deepEqual(first.flush(frame, slope, ties), {
    m16: 0, m12: 4, m10: 0, spliceBolts: 1, purlinTieBolts: 1, m8: 0, m8c: 0,
  });
  assert.equal(frame.children.length, 6);
  assert.equal(slope.children.length, 6);
  assert.equal(ties.children.length, 6);
  for (const [i, mesh] of frame.children.entries()) {
    assert.equal(mesh.count, 2);
    assert.equal(mesh.userData.jointRole, 'clip');
    assert.equal(slope.children[i].userData.jointRole, 'splice');
    assert.equal(ties.children[i].userData.jointRole, 'purlinTie');
    for (const group of [slope, ties]) {
      assert.equal(group.children[i].geometry, mesh.geometry);
      assert.equal(group.children[i].count, 1);
    }
  }
  const separate = new Group();
  assert.equal(second.flush(separate, separate).m12, 2);
  assert.equal(separate.children.length, 12);
  for (const index of [0, 1, 5]) {
    assert.equal(separate.children[index].geometry, separate.children[index + 6].geometry, '螺母侧垫片和螺母共用几何');
  }
  assert.notEqual(separate.children[4].geometry, separate.children[10].geometry, '头下垫片跟随各自的夹持厚度');
  for (const mesh of [...frame.children, ...slope.children, ...ties.children, ...separate.children]) {
    assert.ok(resources.has(mesh) && resources.has(mesh.geometry));
  }
});

test('不同节点的同规格螺栓套件共用几何，材质可以按节点单独替换', t => {
  const { material, track } = fixture(t);
  const bolts = new BoltsPart({ boltSteelMaterial: material, track }).collector();
  const frame = new Group();
  bolts.add('footBrace', V(0, 0, 0), EZ, EY, 5);
  bolts.add('btop', V(0, 100, 0), EZ, EY, 5);
  assert.equal(bolts.flush(frame, frame).m12, 2);
  const foot = frame.children.filter(mesh => mesh.userData.jointRole === 'foot');
  const top = frame.children.filter(mesh => mesh.userData.jointRole === 'btop');
  assert.equal(foot.length, 6);
  assert.equal(top.length, 6);
  const muted = track(material.clone());
  for (const [i, mesh] of foot.entries()) {
    assert.equal(mesh.count, 1);
    assert.equal(top[i].count, 1);
    assert.equal(top[i].geometry, mesh.geometry);
    mesh.material = muted;
    assert.equal(top[i].material, material);
  }
});

test('水泥台锚栓套件仅生成模型，不增加 M12 或其他紧固件用量', t => {
  const { material, track } = fixture(t);
  const bolts = new BoltsPart({ boltSteelMaterial: material, track }).collector();
  const frame = new Group();
  const before = { ...bolts.flush(frame, frame) };
  bolts.addAnchor(V(0, 0, 0), 8);
  assert.deepEqual(bolts.flush(frame, frame), before);
  assert.equal(frame.children.length, 4, '模型保留锚栓、平垫、弹垫和螺母');
  assert.ok(frame.children.every(mesh => mesh.userData.jointRole === 'pedestal'));
});

test('圆钢端件按轴向依次放置平垫、弹垫和双螺母，支持单件或批量放置', t => {
  const { material, track } = fixture(t);
  const fasteners = new FastenerBatcher({ steel: material, nut: material, washer: material, spring: material }, track);
  const spec = {
    kind: 'rodEnd', diameter: 10, nutCount: 2,
    flatWasher: { innerRadius: 5.5, outerRadius: 15, thickness: 2.5 },
    springWasher: { innerRadius: 5.1, outerRadius: 8, thickness: 2.5 },
  };
  const pose = { position: V(20, 0, 0), axis: new Vector3(-1, 0, 0), up: EY };
  const group = new Group(), batch = fasteners.collector();
  const parts = fasteners.place(new Group(), spec, pose);
  assert.deepEqual(parts.map(p => p.name), ['flatWasher', 'springWasher', 'nut', 'nut']);
  assert.equal(parts[2].mesh.geometry, parts[3].mesh.geometry);
  batch.add(spec, pose, 'rod');
  batch.flush({ rod: group });
  assert.equal(group.children.length, 4);
  for (const [i, { mesh }] of parts.entries()) {
    const m = new Matrix4();
    group.children[i].getMatrixAt(0, m);
    assert.equal(group.children[i].geometry, mesh.geometry);
    const expected = [20, 17.5, 15, 7][i];
    assert.ok(Math.abs(m.elements[12] / MM - expected) < 1e-5);
    assert.ok(Math.abs(mesh.matrix.elements[12] / MM - expected) < 1e-5);
  }
});
