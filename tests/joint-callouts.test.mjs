import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, LineBasicMaterial, OrthographicCamera, Sprite, Vector3 } from 'three';
import { V } from '../src/model/geometry/core.ts';
import { jointPose } from '../src/viewer/camera-framing.ts';
import { createCalloutLines } from '../src/viewer/joint-callouts.ts';
import { boltLabel, partLabel } from '../src/viewer/joint-labels.ts';

test('节点规格、螺栓头型和数量使用同一书写规则', () => {
  assert.equal(partLabel('斜撑连接板', '160×120×5.75'), '斜撑连接板 160*120*5.75');
  assert.equal(partLabel('加强板', '50*50*3.0', 2), '加强板 50*50*3.0 ×2');
  assert.equal(boltLabel('hingeBeam', 2), 'M10×30 内六角螺栓 ×2');
  assert.equal(boltLabel('hingeBeamHex'), 'M10×30 外六角螺栓');
});

test('正视、轴测、镜像坡面及竖屏的引线指向安装点，文字齐边且留在画布内', t => {
  for (const side of [1, -1]) {
    const group = new Group();
    group.position.set(2, 1, 3);
    group.scale.x = side;
    group.updateMatrixWorld();
    const clip = { center: group.position.clone(), size: 400 };
    const leaders = [V(40, 20, 70), V(-60, 20, -50), V(5, -80, 11)].map((tip, i) => {
      const sprite = new Sprite();
      sprite.userData = { px: 13, aspect: 8 + i * 2, outside: { screenSide: side } };
      group.add(sprite);
      return { tip, sprite, elevationTip: i === 2 ? V(-15, -85, 5) : undefined };
    });
    group.userData.leaders = leaders;
    const { lines, update } = createCalloutLines(clip, leaders, new LineBasicMaterial());
    group.add(lines);
    t.after(() => {
      lines.geometry.dispose();
      lines.material.dispose();
      leaders.forEach(({ sprite }) => sprite.material.dispose());
    });
    for (const [w, h] of [[960, 755], [390, 760]]) for (const front of [true, false]) {
      const dir = front ? new Vector3(0, 0, 1) : new Vector3(.65, .42, 1).normalize();
      const pose = jointPose(clip, dir, { clientWidth: w, clientHeight: h }, group, 20);
      const camera = new OrthographicCamera(-w / h, w / h, 1, -1, .1, 100);
      camera.position.copy(pose.target).addScaledVector(dir, 60);
      camera.lookAt(pose.target);
      camera.zoom = pose.zoom;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const wpp = 2 / (h * pose.zoom);
      for (const { sprite } of leaders) {
        const size = sprite.userData.px * wpp * (w < 520 ? 1 : 1.25);
        sprite.scale.set(size * sprite.userData.aspect, size, 1);
      }
      update(camera, w, h, wpp, front);
      const positions = lines.geometry.attributes.position;
      const version = positions.version;
      update(camera, w, h, wpp, front);
      assert.equal(positions.version, version, '静止时不重复更新引线缓冲');
      const project = p => p.clone().applyMatrix4(group.matrixWorld).project(camera);
      const rows = leaders.map(({ sprite, tip, elevationTip }) => {
        const target = project(front && elevationTip ? elevationTip : tip);
        assert.ok(leaders.some((_, i) => {
          const stride = lines.geometry.drawRange.count / leaders.length;
          const arrow = project(new Vector3().fromBufferAttribute(positions, i * stride));
          return Math.hypot(target.x - arrow.x, target.y - arrow.y) < 1e-6;
        }), '箭头和目标零件投影重合');
        const p = project(sprite.position);
        const x = p.x * w / 2, y = p.y * h / 2;
        const half = sprite.scale.x / wpp / 2;
        assert.ok(Math.abs(x) + half < w / 2 && Math.abs(y) + sprite.scale.y / wpp / 2 < h / 2);
        return { edge: x - side * half, y };
      }).sort((a, b) => a.y - b.y);
      for (let i = 1; i < rows.length; i++) {
        assert.ok(Math.abs(rows[i].edge - rows[0].edge) < 1e-6);
        assert.ok(rows[i].y - rows[i - 1].y >= 20);
      }
    }
  }
});
