import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { scaleBarForView } from '../src/viewer/scale-bar.ts';

test('正交比例尺随缩放和视口宽度更新，并在米和毫米间换算', () => {
  const camera = new OrthographicCamera(-5, 5, 2, -2);
  const target = new Vector3();
  assert.deepEqual(scaleBarForView(camera, target, 1000), { width: 100, label: '1 m' });
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  assert.deepEqual(scaleBarForView(camera, target, 1000), { width: 100, label: '500 mm' });
  assert.deepEqual(scaleBarForView(camera, target, 800), { width: 80, label: '500 mm' });
});

test('透视比例尺取相机到目标点的距离，并标记为近似值', () => {
  const camera = new PerspectiveCamera(90, 2);
  const target = new Vector3(4, 1, 2);
  camera.position.copy(target).add(new Vector3(3, 0, 4));
  camera.lookAt(target);
  assert.deepEqual(scaleBarForView(camera, target, 1000), { width: 100, label: '≈ 2 m' });
  camera.position.lerp(target, 0.5);
  assert.deepEqual(scaleBarForView(camera, target, 1000), { width: 100, label: '≈ 1 m' });
});
