import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRESETS } from '../src/config.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { layoutEW, solve } from '../src/domain/solve.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { V, ewMatrix } from '../src/model/geometry/core.ts';
import { jointClipBounds } from '../src/viewer/joint-clipping.ts';
import { buildJointSpecs } from '../src/viewer/joint-detail.ts';

function fixture(overrides) {
  const members = structuredClone(PRESETS.A.layouts[0].members);
  members.pileF.section = members.pileR.section = 'C200*80*30*3.5';
  const parameters = { ...getPresetParameters(PRESETS.A), cols: 12, outer: 1, pilePostSegmented: true, ...overrides };
  const sections = resolveMemberSections(members);
  const solution = solve(parameters, sections);
  const layout = createMemberLayout(parameters, solution, layoutEW(parameters, sections));
  return { solution, layout, ...buildJointSpecs(parameters, solution, layout) };
}

test('正负东西坡度下，普通节点正方体保留两块连接板、柱侧栓和所有引线落点', () => {
  for (const slopeEW of [-60, 0, 60]) for (const fix of ['bolt', 'clamp']) {
    const { solution, layout, specs, labelPlaneZ } = fixture({ slopeEW, fix });
    const east = layout.zs.at(-1);
    const frame = ewMatrix(layout.ew, east), purlin = ewMatrix(layout.ew);
    for (const type of ['foot', 'top', 'btop', 'clip', 'mod', 'side', 'splice']) {
      const transform = ['mod', 'side', 'splice'].includes(type) ? purlin : frame;
      for (const spec of specs[type]) {
        const box = jointClipBounds(spec.clip);
        for (const [x, y, , text, z = spec.zl ?? labelPlaneZ] of spec.leaders) {
          assert.ok(box.containsPoint(V(x, y, z).applyMatrix4(transform)), text);
        }
      }
    }
    for (const [side, joint] of layout.joints.entries()) {
      const box = jointClipBounds(specs.foot[side].clip);
      const webZ = east + solution.postWebZ;
      assert.equal(joint.segments.length, 2);
      for (const plate of joint.segments) for (const [x, y] of plate.outline) {
        assert.ok(box.containsPoint(V(x, y, webZ + joint.pileWebOffset + plate.thickness).applyMatrix4(frame)));
      }
      for (const bolt of joint.sideMounts) {
        assert.ok(box.containsPoint(V(bolt.headX, bolt.y, webZ + bolt.dz).applyMatrix4(frame)));
      }
      const splice = jointClipBounds(specs.splice[side].clip);
      const [x, y] = specs.splice[side].leaders[1];
      for (const sign of [-1, 1]) {
        const z = layout.cuts.positions.at(-1) + sign * layout.purlinConnector.length / 2;
        assert.ok(splice.containsPoint(V(x, y, z).applyMatrix4(purlin)), '接缝两端连接件完整保留');
      }
    }
  }
});

test('单列组件使用实际东侧固定点，未切段时不生成檩条拼接裁切范围', () => {
  for (const fix of ['clamp', 'bolt']) {
    const { specs, layout } = fixture({ cols: 1, fix, slopeEW: 30 });
    assert.deepEqual(specs.splice, []);
    for (const [side, spec] of specs.mod.entries()) {
      assert.equal(spec.zl, layout.moduleJoint.z);
      if (fix === 'clamp') assert.deepEqual(spec.clip, specs.side[side].clip);
      const z = layout.moduleJoint.z * layout.ew.ca / 1000;
      assert.ok(Math.abs(spec.clip.center.z - z) < 0.01);
    }
  }
});
