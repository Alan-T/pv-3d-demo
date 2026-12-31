import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { V, EX, EZ, EY } from '../src/model/geometry/core.ts';
import { BoltsPart } from '../src/model/parts/bolts.ts';
import { createClippingCaps } from '../src/model/geometry/clipping-caps.ts';
import { jointClipBounds, jointClipFromBounds, jointClippingPlanes } from '../src/viewer/joint-clipping.ts';
import { jointPose, screenAxes } from '../src/viewer/camera-framing.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createView } from '../src/viewer/view.ts';

test('非原点节点按最长边加留白，六面只保留内部且只封相交实例', t => {
  const clip = jointClipFromBounds(new Box3(V(-80, 1800, 4100), V(80, 2200, 4300)), 25);
  const bounds = jointClipBounds(clip);
  const planes = jointClippingPlanes(clip);
  assert.ok(Math.abs(clip.size - 450) < 1e-8);
  assert.equal(planes.length, 6);
  for (const plane of planes) {
    assert.ok(Math.abs(plane.distanceToPoint(clip.center) - .225) < 1e-8);
    const outside = clip.center.clone().addScaledVector(plane.normal, -.226);
    assert.ok(!bounds.containsPoint(outside));
    assert.equal(planes.filter(p => p.distanceToPoint(outside) < 0).length, 1);
  }
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 2);
  mesh.setMatrixAt(0, new Matrix4().setPosition(clip.center));
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(2, 2, 4.2));
  const caps = createClippingCaps(mesh, planes, { bounds });
  t.after(() => {
    caps.children.forEach(c => c.geometry.dispose());
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh.dispose();
  });
  assert.deepEqual(caps.children.map(c => c.userData.planeIndex), [0, 1, 2, 3, 4, 5]);
  assert.ok(caps.children.every(c => c.userData.instanceIndex === 0));
});

test('正视和轴测自动取景包含正方体八个角，不修改原始节点中心', () => {
  const clip = { center: V(-1600, 800, 15200), size: 420 };
  const canvas = { clientWidth: 994, clientHeight: 742 };
  const { min, max } = jointClipBounds(clip);
  for (const dir of [new Vector3(0, 0, 1), new Vector3(-.9, .4, 1).normalize()]) {
    const { target, zoom } = jointPose(clip, dir, canvas, new Group(), 20);
    const [right, up] = screenAxes(dir);
    const scale = canvas.clientHeight * zoom / 2;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      const offset = new Vector3(x, y, z).sub(target);
      assert.ok(Math.abs(offset.dot(right)) * scale < canvas.clientWidth / 2);
      assert.ok(Math.abs(offset.dot(up)) * scale < canvas.clientHeight / 2);
    }
  }
  assert.deepEqual(clip.center, V(-1600, 800, 15200));
});

function jointFixture(t) {
  const context = createRuntimeContext();
  const { state, display } = context;
  const root = new Group(), renderer = { shadowMap: { enabled: display.shadows } };
  const scene = { getScene: () => ({ root, renderer }) };
  const materials = createMaterials(context, scene);
  const view = createView(context, scene, materials);
  const groups = (...keys) => Object.fromEntries(keys.map(key => [key, new Group()]));
  const g = state.groups = groups('model', 'ground', 'modules', 'slope', 'buried', 'hw', 'hwSlope', 'purlinHardware',
    'postTies', 'braceTies', 'beamTies', 'purlinTies', 'postTieHardware', 'braceTieHardware', 'beamTieHardware', 'purlinTieHardware');
  state.dims = groups('root', 'key', 'side', 'ew', 'normal', 'topCuts', 'joint', 'deep');
  g.ground.userData.levelMatrix = new Matrix4();
  g.model.add(g.modules, g.hw);
  root.add(g.model);
  t.after(() => { context.disposables.forEach(d => d.dispose()); materials.disposeMaterials(); });
  state.jointType = 'mod';
  state.jointSel = 0;
  state.layout = { zs: [0], ew: { ca: 1, sa: 0 }, jointSpecs: { mod: [{ clip: { center: new Vector3(), size: 300 } }] } };
  const show = name => {
    state.view = name;
    view.applyVisibility();
    return root.children.filter(o => o.visible && o.userData.clippingCaps);
  };
  return { context, state, display, renderer, materials, g, show };
}

test('切换节点视角复用封口，关闭组件时不保留组件切面，退出节点还原全景', t => {
  const { context, state, display, renderer, materials, g, show } = jointFixture(t);
  const geometry = context.track(new BoxGeometry(1, .03, 1));
  g.modules.add(new Mesh(geometry, materials.modMats));
  const [caps] = show('joint-elev');
  assert.equal(renderer.clippingPlanes.length, 6);
  assert.equal(caps.children.length, 4);
  assert.ok(caps.children.every(cap => cap.material === materials.M.moduleCap));
  assert.equal(show('joint-iso')[0], caps);
  display.modules = false;
  assert.equal(show('joint-iso')[0].children.length, 0);
  assert.equal(caps.visible, false);
  display.modules = true;
  assert.equal(show('joint-elev')[0], caps);
  state.jointType = 'top';
  state.layout.jointSpecs.top = state.layout.jointSpecs.mod;
  show('joint-iso');
  for (const group of [g.modules, g.slope, g.purlinHardware]) assert.equal(group.visible, false);
  assert.deepEqual(show('side'), []);
  assert.equal(renderer.clippingPlanes.length, 1);
  assert.deepEqual(show('3d'), []);
  assert.equal(renderer.clippingPlanes.length, 0);
  assert.equal(g.ground.visible, true);
  for (const group of [g.modules, g.slope, g.purlinHardware]) assert.equal(group.visible, true);
});

test('组件在自身节点保留本色，切换檩托节点后与切面同步淡化，返回整架后恢复透明设置', t => {
  const { context, state, materials, g, show } = jointFixture(t);
  const panel = new Mesh(context.track(new BoxGeometry(1, .03, 1)), materials.modMats);
  g.modules.add(panel);
  state.layout.jointSpecs.clip = state.layout.jointSpecs.mod;
  show('normal');
  assert.equal(panel.material[0].opacity, 0.32);
  const [moduleCaps] = show('joint-iso');
  assert.equal(panel.material[0].opacity, 0.45);
  assert.equal(panel.material[0].color.getHex(), materials.modMats[0].color.getHex());
  assert.ok(moduleCaps.children.every(cap => cap.material.opacity === 0.45));
  state.jointType = 'clip';
  const [clipCaps] = show('joint-elev');
  assert.ok(panel.material.every(m => m.opacity === 0.22 && !m.depthWrite));
  assert.ok(clipCaps.children.length && clipCaps.children.every(cap =>
    cap.material.opacity === 0.22 && cap.material.color.getHex() === 0xc4cbd3 && !cap.receiveShadow));
  assert.equal(show('joint-iso')[0], clipCaps);
  state.jointType = 'mod';
  assert.equal(show('joint-elev')[0], moduleCaps);
  assert.equal(panel.material[0].opacity, 0.45);
  show('normal');
  assert.equal(panel.material, materials.modMats);
  assert.equal(panel.material[0].opacity, 0.32);
  show('3d');
  assert.ok(panel.material.every(m => m.opacity === 1 && !m.transparent && m.depthWrite));
});

test('只给节点范围内的螺栓加螺纹，切换节点、连接件开关和侧视后还原全部实例', t => {
  const { context, state, display, materials, g, show } = jointFixture(t);
  const bolts = new BoltsPart({ track: context.track, boltSteelMaterial: materials.M.boltSteel }).collector();
  g.hw.position.set(0, .5, 0);
  for (const x of [0, 1000, 2000]) bolts.add('foot', V(x, 0, 0), EZ, EY, 8.75);
  bolts.flush(g.hw, g.hw);
  const shank = g.hw.children.find(mesh => mesh.geometry.userData.boltShank);
  const original = shank.geometry, matrices = shank.instanceMatrix.array.slice();
  const level = matrices.slice();
  level[13] = -.1;
  shank.userData.frameDisplay = { sloped: matrices, level, flat: false };
  state.jointType = 'foot';
  state.layout.jointSpecs.foot = [2000, 0].map(x => ({ clip: { center: V(x, 500, 0), size: 150 } }));

  show('joint-iso');
  const threaded = shank.geometry;
  assert.ok(threaded.index.count > original.index.count);
  assert.equal(shank.count, 1);
  assert.equal(shank.instanceMatrix.array[12], 2);
  assert.ok(context.disposables.includes(threaded));
  state.jointSel = 1;
  show('joint-elev');
  assert.equal(shank.geometry, threaded);
  assert.equal(shank.count, 1);
  assert.equal(shank.instanceMatrix.array[12], 0);
  display.bolts = false;
  show('joint-iso');
  assert.equal(g.hw.visible, false);
  assert.equal(shank.geometry, original);
  display.bolts = true;
  state.jointSel = 0;
  show('joint-iso');
  assert.equal(shank.geometry, threaded);
  show('side');
  assert.equal(shank.geometry, original);
  assert.equal(shank.count, 3);
  assert.deepEqual(shank.instanceMatrix.array, level);
  show('3d');
  assert.deepEqual(shank.instanceMatrix.array, matrices);
});

test('不同夹持厚度共用同规格全牙，螺母遮住杆端时也保持螺纹和原安装位置', t => {
  const { context, materials, g, show } = jointFixture(t);
  const bolts = new BoltsPart({ track: context.track, boltSteelMaterial: materials.M.boltSteel }).collector();
  bolts.add('foot', V(-50, 0, 0), EZ, EY, 5);
  bolts.add('foot', V(50, 0, 0), EX, EY, 17);
  bolts.add('postHoop', V(0, 50, 0), EY, EZ, 16);
  bolts.flush(g.hw, g.hw);
  const shanks = g.hw.children.filter(mesh => mesh.geometry.userData.boltShank);
  const bounds = mesh => {
    const matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    return new Box3().setFromBufferAttribute(mesh.geometry.attributes.position).applyMatrix4(matrix);
  };
  const originals = shanks.map(mesh => ({
    geometry: mesh.geometry, matrix: mesh.instanceMatrix.array.slice(), box: bounds(mesh),
  }));

  show('joint-elev');
  assert.equal(shanks.length, 3);
  assert.equal(shanks[0].geometry, shanks[1].geometry);
  assert.notEqual(shanks[0].geometry, shanks[2].geometry);
  for (const [i, mesh] of shanks.entries()) {
    assert.equal(mesh.count, 1);
    assert.ok(mesh.geometry.index.count > originals[i].geometry.index.count);
    const box = bounds(mesh);
    assert.ok(box.min.distanceTo(originals[i].box.min) < 1e-7);
    assert.ok(box.max.distanceTo(originals[i].box.max) < 1e-7);
  }
  show('3d');
  for (const [i, mesh] of shanks.entries()) {
    assert.equal(mesh.geometry, originals[i].geometry);
    assert.deepEqual(mesh.instanceMatrix.array, originals[i].matrix);
  }
});
