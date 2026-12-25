import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { projectAxes } from '../src/viewer/axis-indicator.ts';
import { createView } from '../src/viewer/view.ts';

test('切换侧视、俯视、正视时，坐标标签连续移动，正对视线的轴显示点或叉', () => {
  const model = new Mesh(new BoxGeometry(6, 3, 24));
  const persp = new PerspectiveCamera(40, 1);
  const ortho = new OrthographicCamera(-1, 1, 1, -1);
  const controls = {
    object: persp, target: new Vector3(), mouseButtons: {}, touches: {},
    addEventListener() {}, update() { this.object.lookAt(this.target); },
  };
  const view = createView({
    state: {}, display: { dims: false }, getBuiltState: () => ({ groups: { model } }),
  }, { getScene: () => ({ controls, persp, ortho }) }, {});
  view.initView();
  view.setView('3d', true);
  function sample() {
    const camera = view.getCamera();
    camera.updateMatrixWorld();
    return projectAxes(camera);
  }
  let last = sample();
  for (const [name, axis, sign] of [['side', 'Z 东', 1], ['top', 'Y 上', 1], ['front', 'X 北', -1], ['side', 'Z 东', 1]]) {
    view.setView(name);
    const start = performance.now();
    for (let frame = 0; frame <= 42; frame++) {
      view.tick(start + frame * 1000 / 60);
      const current = sample();
      current.projected.forEach(({ tx, ty, label }, i) => {
        const prev = last.projected[i];
        assert.ok(Math.hypot(tx - prev.tx, ty - prev.ty) < 15, `${name} 第 ${frame} 帧，${label} 跳变`);
      });
      last = current;
    }
    assert.equal(last.axial.label, axis);
    assert.equal(Math.sign(last.axial.z), sign);
    assert.equal(last.axial.opacity, 0);
  }
});

test('垂直组件时微小的视角变化不会让 X、Y 标签交换位置', () => {
  const camera = new OrthographicCamera();
  for (const z of [-1e-8, 0, 1e-8]) {
    camera.position.set(-1, 1, z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const [x, y] = projectAxes(camera).projected;
    assert.ok(x.tx - y.tx > 30);
  }
});
