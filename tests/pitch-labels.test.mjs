import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OrthographicCamera, Sprite } from 'three';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';
import { createDimensions } from '../src/viewer/dims.ts';

test('榀距标注在临界缩放时整组切换，放大后恢复逐跨尺寸', (t) => {
  const camera = new OrthographicCamera(-100, 100, 100, -100);
  const viewport = { clientWidth: 1600, clientHeight: 1000 };
  const summary = new Sprite(), endBay = new Sprite(), middleBay = new Sprite();
  summary.userData = { px: 10, aspect: 8, altFor: 'pitch' };
  endBay.userData = { px: 10, aspect: 1, fit: { span: 2.5, key: 'pitch' } };
  middleBay.userData = { px: 10, aspect: 1, fit: { span: 2.8, key: 'pitch' } };
  const labels = [endBay, middleBay, summary];
  const context = createRuntimeContext();
  const { updateLabels, disposeDimensions } = createDimensions(context, createSceneController());
  context.labels.push(...labels);
  t.after(disposeDimensions);

  // zoom=1 时文字宽 2.5 m：中间跨放得下，首末跨放不下。
  for (const [zoom, individual] of [[2, true], [1, false], [0.5, false], [2, true]]) {
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    updateLabels(camera, viewport);
    assert.deepEqual(labels.map(label => label.visible), [individual, individual, !individual]);
  }
});

test('轴号保持固定像素大小，密集时保留首末榀，放大后按原编号恢复', (t) => {
  const camera = new OrthographicCamera(-10, 10, 10, -10);
  const viewport = { clientWidth: 1600, clientHeight: 1000 };
  const context = createRuntimeContext();
  const { updateLabels, disposeDimensions } = createDimensions(context, createSceneController());
  t.after(disposeDimensions);
  for (const [index, z] of [-4, -2, 0, 2, 4].entries()) {
    const axis = new Sprite();
    axis.position.z = z;
    axis.userData = { frameAxis: index + 1, px: 40, aspect: 0.5 };
    context.labels.push(axis);
  }

  for (const [zoom, expected] of [[1, [1, 2, 3, 4, 5]], [0.2, [1, 3, 5]], [0.1, [1, 5]], [1, [1, 2, 3, 4, 5]]]) {
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    updateLabels(camera, viewport);
    const visible = context.labels.filter(axis => axis.visible);
    assert.deepEqual(visible.map(axis => axis.userData.frameAxis), expected);
    for (const axis of visible) {
      const width = axis.scale.x * zoom * viewport.clientHeight / (camera.top - camera.bottom);
      assert.ok(Math.abs(width - 25) < 1e-6);
    }
  }
});
