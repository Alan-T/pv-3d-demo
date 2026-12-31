import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { PRESETS } from '../src/config.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { MM, V, ewMatrix } from '../src/model/geometry/core.ts';
import { screenAxes } from '../src/viewer/camera-framing.ts';
import { jointClipBounds } from '../src/viewer/joint-clipping.ts';
import { buildJointSpecs } from '../src/viewer/joint-detail.ts';

function fixture(overrides = {}) {
  const parameters = { ...getPresetParameters(PRESETS.C), ...overrides };
  const sections = resolveMemberSections(PRESETS.C.layouts[0].members);
  const solution = solve(parameters, sections);
  const layout = createMemberLayout(parameters, solution, layoutEW(parameters, sections));
  const { specs } = buildJointSpecs(parameters, solution, layout);
  return { solution, layout, specs };
}

test('单柱共用柱顶与柱脚节点，前后斜撑上端分别定位到真实安装孔', () => {
  for (const pilePostSegmented of [false, true]) {
    const { solution, layout, specs } = fixture({ pilePostSegmented });
    const braceMounts = layout.joints[0].mounts.filter(mount => mount.role !== 'post');
    assert.deepEqual(braceMounts.map(mount => mount.role), ['front', 'rear']);
    assert.equal(specs.foot[0], specs.foot[1]);
    assert.equal(specs.top[0], specs.top[1]);
    const labels = specs.foot[0].leaders.map(leader => leader[3]);
    assert.ok(labels.some(text => text.startsWith('前斜撑')));
    assert.ok(labels.some(text => text.startsWith('后斜撑')));
    assert.ok(labels.some(text => /^单面斜撑连接板 \S+ ×2$/.test(text) && !text.includes('两块')));
    assert.ok(!labels.some(text => text.includes('外斜撑')));
    const z = layout.zs.at(-1), frame = ewMatrix(layout.ew, z);
    for (const [index, brace] of solution.braceMembers.entries()) {
      const hole = V(brace.T.x, brace.T.y, z + solution.postWebZ).applyMatrix4(frame);
      assert.ok(jointClipBounds(specs.btop[index].clip).containsPoint(hole));
      assert.ok(!jointClipBounds(specs.btop[1 - index].clip).containsPoint(hole));
    }
  }
});

test('单柱斜撑拉杆节点沿前后斜撑翼缘取景，剖切保留东端安装孔、杆端和引线', () => {
  for (const changes of [{}, { slopeEW: -8.75, pilePostSegmented: true, braceTies: 'custom', braceTieSpans: [1, -1] }]) {
    const { layout, specs } = fixture(changes);
    assert.deepEqual(specs.postTie, [null, null]);
    for (const [index, spec] of specs.braceTie.entries()) {
      const row = layout.braceTies[index];
      const { start, end, edge, flange } = row.rods.at(-1);
      const origin = V(end.x, end.y, end.z);
      const axis = V(end.x - start.x, end.y - start.y, end.z - start.z).normalize();
      const normal = new Vector3(-row.ay * flange, row.ax * flange, 0);
      const box = jointClipBounds(spec.clip);
      assert.ok(new Vector3().setFromMatrixPosition(spec.matrix).distanceTo(origin) < 1e-8);
      assert.ok(new Vector3(0, 0, 1).transformDirection(spec.matrix).distanceTo(normal) < 1e-8);
      const [, screenUp] = screenAxes(new Vector3(...spec.isoDirection).transformDirection(spec.matrix));
      assert.ok(new Vector3(0, 1, 0).transformDirection(spec.matrix).dot(screenUp) > 0.5, '轴测引线保留足够的垂直间距');
      assert.ok(box.containsPoint(origin) && box.containsPoint(origin.clone().addScaledVector(axis, edge * MM)));
      for (const [x, y, , label, z] of spec.leaders) assert.ok(box.containsPoint(V(x, y, z).applyMatrix4(spec.matrix)), label);
      assert.equal(spec.endAllowance, edge);
    }
  }
});

test('单柱启用立柱拉杆时按唯一柱排取景，关闭斜撑拉杆后不保留节点', () => {
  const { specs } = fixture({ postTieEnabled: true, braceTieEnabled: false });
  assert.deepEqual(specs.braceTie, [null, null]);
  for (const spec of specs.postTie) assert.match(spec.leaders[0][3], /^立柱 /);
});
