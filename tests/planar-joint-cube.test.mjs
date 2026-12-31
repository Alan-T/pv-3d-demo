import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIX, PRESETS } from '../src/config.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { layoutEW, solve } from '../src/domain/solve.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { V, ewMatrix } from '../src/model/geometry/core.ts';
import { purlinMatrix } from '../src/model/geometry/purlin-placement.ts';
import { screenAxes } from '../src/viewer/camera-framing.ts';
import { jointClipBounds } from '../src/viewer/joint-clipping.ts';
import { buildJointSpecs } from '../src/viewer/joint-detail.ts';
import { ensureJointSelection } from '../src/viewer/roof-view.ts';

function fixture(overrides) {
  const members = structuredClone(PRESETS.A.layouts[0].members);
  members.pileF.section = members.pileR.section = 'C200*80*30*3.5';
  const parameters = { ...getPresetParameters(PRESETS.A), cols: 12, outer: 1, pilePostSegmented: true, ...overrides };
  return buildSpecs(parameters, members);
}

function buildSpecs(parameters, members) {
  const sections = resolveMemberSections(members);
  const solution = solve(parameters, sections);
  const layout = createMemberLayout(parameters, solution, layoutEW(parameters, sections));
  return { solution, layout, ...buildJointSpecs(parameters, solution, layout) };
}

test('立柱-水泥台节点随东榀定位，单柱复用柱脚，双柱分别保留底板、锚栓及标注', () => {
  for (const preset of [PRESETS.C, PRESETS.D]) {
    const parameters = getPresetParameters({ ...preset, pileFoundationType: 'c', slopeEW: preset === PRESETS.C ? -20 : 20 });
    const { solution, layout, specs, labelPlaneZ } = buildSpecs(parameters, preset.layouts[0].members);
    assert.equal(specs.pedestal.length, 2);
    assert.equal(new Set(specs.pedestal).size, layout.joints.length);
    const east = layout.zs.at(-1), frame = ewMatrix(layout.ew, east);
    for (const [side, { top, postSection, pedestal: base }] of layout.joints.entries()) {
      const spec = specs.pedestal[side];
      const box = jointClipBounds(spec.clip);
      const z = east + solution.postWebZ + base.centerZ;
      const plateTop = base.topY + base.plateThickness;
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) for (const y of [base.topY, plateTop]) {
        const corner = V(top.x + dx * base.plateWidth / 2, y, z + dz * base.plateDepth / 2);
        assert.ok(box.containsPoint(corner.applyMatrix4(frame)), '底板完整保留');
      }
      const wingTop = plateTop + base.ribHeight;
      for (const sign of [-1, 1]) {
        const x = top.x + sign * (postSection.d / 2 + base.ribTopWidth);
        assert.ok(box.containsPoint(V(x, wingTop, z).applyMatrix4(frame)), '侧翼顶部完整保留');
      }
      assert.equal(base.plateHoles.length, 4);
      for (const hole of base.plateHoles) {
        const tip = V(top.x + hole.x, plateTop + FIX.pedestal.anchor.projection, z + hole.y);
        assert.ok(box.containsPoint(tip.applyMatrix4(frame)), '锚栓端部完整保留');
      }
      assert.ok(spec.leaders.some(([, , , text]) => text.includes('M12')));
      for (const [x, y, , text, tipZ = spec.zl ?? labelPlaneZ, elev] of spec.leaders) {
        assert.ok(box.containsPoint(V(x, y, tipZ).applyMatrix4(frame)), text);
        if (elev) assert.ok(box.containsPoint(V(...elev).applyMatrix4(frame)), text);
      }
    }
  }
});

test('从水泥台切换到其他基础后移除柱脚节点并回退到可用节点', () => {
  for (const pileFoundationType of ['a', 'b', 'd']) {
    const { specs } = fixture({ pileFoundationType });
    assert.deepEqual(specs.pedestal, []);
    const state = { layout: { jointSpecs: specs }, jointType: 'pedestal', jointSel: 1 };
    ensureJointSelection(state);
    assert.ok(specs[state.jointType][state.jointSel]);
  }
});

test('正负东西坡度下，普通节点正方体保留两块连接板、柱侧栓和所有引线落点', () => {
  for (const slopeEW of [-60, 0, 60]) for (const fix of ['bolt', 'clamp']) {
    const { solution, layout, specs, labelPlaneZ } = fixture({ slopeEW, fix });
    const east = layout.zs.at(-1);
    const frame = ewMatrix(layout.ew, east);
    for (const type of ['foot', 'top', 'btop', 'clip', 'mod', 'side']) {
      for (const [side, spec] of specs[type].entries()) {
        const transform = ['mod', 'side'].includes(type)
          ? purlinMatrix(solution, layout.ew, solution.purlins.at(side ? -1 : 0)) : frame;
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
    }
  }
});

test('檩条拼接节点正对腹板，保留连接件两端和引线落点，标注排在接缝右侧', () => {
  for (const slopeEW of [-60, 0, 8.75, 60]) {
    const { solution, layout, specs } = fixture({ slopeEW });
    const { c, s, sections: { purlin } } = solution;
    const { length, d, f, t } = layout.purlinConnector;
    assert.equal(specs.splice.length, 2);
    for (const [side, spec] of specs.splice.entries()) {
      const station = solution.purlins.at(side ? -1 : 0);
      const transform = purlinMatrix(solution, layout.ew, station);
      const origin = solution.along(station);
      const at = (dz, up, out) => {
        const du = -purlin.f / 2 - out, dn = solution.hBeamTop + purlin.d / 2 + up;
        return V(origin.x + c * du - s * dn, origin.y + s * du + c * dn, layout.cuts.positions.at(-1) + dz)
          .applyMatrix4(transform);
      };
      const box = jointClipBounds(spec.clip);
      for (const x of [-length / 2, length / 2]) for (const y of [-d / 2, d / 2]) for (const z of [t - f, t]) {
        const corner = at(x, y, z);
        assert.ok(box.containsPoint(corner));
        assert.ok(corner.distanceTo(V(x, y, z).applyMatrix4(spec.matrix)) < 1e-8);
      }
      const dir = V(0, 0, 1).transformDirection(spec.matrix);
      assert.ok(dir.distanceTo(V(-c, -s, 0).transformDirection(transform)) < 1e-8);
      const [right, up] = screenAxes(dir);
      assert.ok(spec.leaders[0][0] < -length / 2 && spec.leaders[2][0] > length / 2);
      assert.equal(spec.leaders[1][0], 0);
      let previous = Infinity;
      for (const [x, y, labelY, text, z = spec.zl] of spec.leaders) {
        assert.ok(box.containsPoint(V(x, y, z).applyMatrix4(spec.matrix)), text);
        const anchor = V(spec.anchorX, labelY, spec.zl).applyMatrix4(spec.matrix).sub(spec.clip.center);
        assert.ok(anchor.dot(right) > 0, text);
        assert.ok(previous - anchor.dot(up) > .02, text);
        previous = anchor.dot(up);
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
      const local = spec.clip.center.clone().applyMatrix4(spec.matrix.clone().invert());
      const z = fix === 'clamp' ? (layout.arrW / 2 - 60 + layout.purlinLen / 2) / 2 : layout.moduleJoint.z;
      assert.ok(Math.abs(local.z - z / 1000) < 0.01);
    }
  }
});
