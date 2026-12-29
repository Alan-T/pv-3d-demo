import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Vector3 } from 'three';
import { PRESETS } from '../src/config/presets.ts';
import { DrawingLayouts } from '../src/domain/layout-variants.ts';
import { createReport } from '../src/domain/report.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { createRoof } from '../src/model/roof.ts';
import { buildJointSpecs } from '../src/viewer/joint-detail.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { placeRightAnnotations } from '../src/viewer/roof-view.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';

function fixture(t, id, changes) {
  const drawing = new DrawingLayouts(PRESETS[id]);
  const p = { ...drawing.getModelParameters(), cols: 8, roofType: 1, slopeNS: 5, ...changes };
  const sections = resolveMemberSections(drawing.active.members);
  const context = createRuntimeContext();
  const { M, modMats, disposeMaterials } = createMaterials(context, createSceneController());
  t.after(() => {
    context.disposables.forEach(resource => resource.dispose());
    disposeMaterials();
  });
  const partOptions = createPartOptions({
    sections, materials: M, connections: { plates: braceConnectorPlates },
    geometry: { modMats }, track: context.track,
  });
  const { left, right } = createRoof(p, { sections, partOptions, solvers: { solve, layoutEW } });
  const report = createReport(p, left.solution, left.layout, id, right);
  return { p, left, right, report, rows: new Map(report.rows) };
}

test('人字顶每根柱下均有水泥台，左右坡分别取地面标高，柱脚统计底板和加强筋，排除锚栓套件', t => {
  const { left, right, rows } = fixture(t, 'A', { pileFoundationType: 'c', pedestalHeight: 500, innerPostSpacing: 2017, span: 2900 });
  const count = left.layout.frames * 4;
  for (const side of [left, right]) {
    for (const [i, joint] of side.layout.joints.entries()) {
      const ground = i ? side.solution.gR : side.solution.gF;
      assert.equal(joint.pedestal.topY, ground);
      assert.equal(joint.pieces[0].bottom, ground + 8);
    }
  }
  assert.equal(rows.get('水泥台桩'), `780*500*500 × ${count} 座`);
  assert.equal(rows.get('柱脚底板'), `200*200*8.0 × ${count} 块`);
  assert.equal(rows.get('柱脚加强筋'), `80*50*4.75 × ${count * 3} 块`);
  assert.ok(![...rows.keys()].some(label => label.includes('锚栓')));
});

test('人字顶沿用一套榀位，按两坡真实构件数和柱长汇总', t => {
  const { p, left, right, report, rows } = fixture(t, 'A', { innerPostSpacing: 2017, span: 2900 });
  const { frames, counts } = left.layout;
  assert.equal(left.layout.zs, right.layout.zs);
  assert.equal(left.layout.cuts, right.layout.cuts);
  assert.deepEqual(report.checks, []);
  assert.match(report.title, /人字顶/);
  assert.equal(rows.size, report.rows.length);
  assert.equal(parseInt(rows.get('榀数（按组件列数）')), frames);
  assert.equal(rows.get('柱位地面标高（从左至右）'), '0 / -145 / -245.85 / -390.85');
  assert.equal(parseInt(rows.get('左外柱 总长（露出）')), Math.round(left.solution.lenF));
  assert.equal(parseInt(rows.get('右内柱 总长（露出）')), Math.round(right.solution.lenR));
  assert.equal(parseInt(rows.get('右外柱 总长（露出）')), Math.round(left.solution.lenF + 390.85));
  assert.equal(parseInt(rows.get('檩托')), counts.clip + right.layout.counts.clip);
  assert.equal(parseInt(rows.get('M12 螺栓')), counts.m12 + right.layout.counts.m12);
  assert.equal(rows.get('檩条'), `${left.layout.purlinLen} × 8`);
  assert.equal(parseInt(rows.get('组件')), 32);
  assert.equal(rows.get('组件总功率'), '21.44 kWp');
  assert.equal(rows.get('组件总重'), '1059.2 kg');
  const steel = slope => parseInt(new Map(createReport(p, slope.solution, slope.layout, 'A').rows).get('钢材估重'));
  assert.ok(steel(right) > steel(left));
  assert.ok(Math.abs(parseInt(rows.get('钢材估重')) - steel(left) - steel(right)) <= 1);
});

test('人字顶桩柱分段后按坡列钢桩下料长度，压块合并计件', t => {
  const { left, right, rows } = fixture(t, 'B', { innerPostSpacing: 3500, pilePostSegmented: true });
  assert.equal(rows.get('左外立柱'), rows.get('右外立柱'));
  assert.notEqual(rows.get('左内钢桩'), rows.get('右内钢桩'));
  assert.ok(rows.get('右外钢桩').includes(`${Math.round(right.solution.postSplices.front.pileLength)} mm`));
  for (const [name, key] of [['中压块', 'mid'], ['边压块', 'side']]) {
    const total = left.layout.counts.clamps[key] + right.layout.counts.clamps[key];
    assert.ok(rows.get(name).endsWith(`× ${total} 个`));
  }
});

test('单立柱人字顶每坡仅一排柱，间距干涉警告只显示一次', t => {
  const { p, left, right, report, rows } = fixture(t, 'C', { innerPostSpacing: 4600 });
  assert.ok(rows.has('左立柱 总长（露出）') && rows.has('右立柱 总长（露出）'));
  assert.ok(!report.rows.some(([label]) => /内柱|外柱|后柱/.test(label)));
  assert.equal(report.warnings.filter(message => message.includes('屋脊组件重叠')).length, 1);

  // 右坡只反转南北轴，模型与节点裁切中心使用同一个世界变换。单柱的两个节点选项共用裁切盒。
  right.model.updateMatrixWorld(true);
  const point = right.model.localToWorld(new Vector3(right.solution.xf / 1000, 0, 0.7));
  assert.ok(Math.abs(point.x - left.solution.xf / 1000 - 4.6) < 1e-8);
  assert.equal(point.z, 0.7);
  const { specs } = buildJointSpecs(p, right.solution, right.layout);
  const target = right.model.localToWorld(specs.foot[0].clip.center.clone());
  placeRightAnnotations(left.solution.roof.mirrorX, specs, new Group());
  for (const joint of specs.foot) assert.ok(target.distanceTo(joint.clip.center) < 1e-8);
});
