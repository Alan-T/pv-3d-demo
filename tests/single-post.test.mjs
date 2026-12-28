import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLayoutController } from '../src/app/layout-controller.ts';
import { PRESETS } from '../src/config/presets.ts';
import { DrawingLayouts } from '../src/domain/layout-variants.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';
import { updateNumericParameter } from '../src/domain/parameter-rules.ts';
import { createReport } from '../src/domain/report.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { createBracket } from '../src/model/bracket.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';

test('图纸三单柱锤入桩按 Deal3 样例生成一排柱、两根斜撑及首末跨斜撑拉杆', t => {
  const drawing = new DrawingLayouts(PRESETS.C);
  const p = drawing.getModelParameters();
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
  const { solution: s, layout, instances } = createBracket(p, {
    sections, partOptions, solvers: { solve, layoutEW },
  });
  assert.equal(drawing.active.quantity, 1000);
  assert.equal(p.pileFoundationType, 'b');
  assert.deepEqual([p.rows, p.cols, layout.frames], [2, 29, 11]);
  assert.equal(instances.rearPost, null);
  assert.equal(instances.frontOuterBrace, null);
  assert.equal(instances.rearOuterBrace, null);
  assert.equal(layout.joints.length, 1);
  const [joint] = layout.joints;
  assert.equal(joint.top.along, s.beamLen / 2);
  assert.equal(joint.plateCount, 2);
  assert.equal(joint.mounts.length, 6);
  assert.deepEqual([joint.Q.x - s.xf, joint.o.Q.x - s.xf], [-160, 160]);
  assert.equal(layout.postTies.length, 1);
  assert.equal(layout.counts.m16, 11);
  assert.equal(layout.counts.braceTieBolts, 8);
  assert.equal(layout.counts.postTieBolts, 0);
  assert.deepEqual(layout.beamHoles[0].filter(h => h.face === 'web').map(h => h.along).sort((a, b) => a - b),
    [400, 2015, 3630]);
  assert.deepEqual([s.beamLen, s.topF, s.lenF, s.braceF, s.braceR].map(Math.round), [4030, 1113, 2613, 1570, 1823]);
  assert.equal(layout.purlinLen, 33546);
  assert.deepEqual(layout.cuts.segments.map(seg => seg.length), [7500, 6700, 6100, 6600, 6630]);
  const report = createReport(p, s, layout, 'C');
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(report.checks.filter(check => !check.matches), []);
  assert.ok(report.checks.length > 0);
  assert.equal(new Map(report.rows).get('立柱 总长（露出）'), '2613（1113）× 11');
  assert.ok(!report.rows.some(([label]) => /后柱|后排立柱/.test(label)));
});

test('单柱只使用 postF 和 pileF，按实际安装截面选择连接板，南北坡度不改变柱长', () => {
  const drawing = new DrawingLayouts(PRESETS.C);
  drawing.setSection('postF', 'C90*55*20*3.0');
  drawing.setMaterialGrade('postF', 'Q235B');
  assert.deepEqual(drawing.active.members.postF, { section: 'C90*55*20*3.0', material: 'Q235B' });
  assert.equal(drawing.active.accessories.braceConnector.section, '280*120*5.75');
  const p = drawing.getModelParameters();
  const sections = resolveMemberSections(drawing.active.members);
  const s = solve(p, sections);
  assert.equal(s.lenF, solve({ ...p, slopeNS: -60, span: 4200, braceHR: 500 }, sections).lenF);
  const layout = createMemberLayout(p, s, layoutEW(p, sections));
  assert.equal(layout.joints[0].plateCount, 1);
  assert.equal(layout.joints[0].mounts.length, 4);
  drawing.setSection('postF', 'C180*80*25*3.5');
  drawing.captureParameters({ pilePostSegmented: true });
  drawing.add();
  const { members } = drawing.active;
  assert.equal(members.pileF.material, 'Q235B');
  assert.ok(!Object.hasOwn(members, 'postR') && !Object.hasOwn(members, 'pileR'));
  const segmented = drawing.getModelParameters();
  const split = solve(segmented, resolveMemberSections(members));
  const { joints } = createMemberLayout(segmented, split, layoutEW(segmented, split.sections));
  assert.equal(joints.length, 1);
  assert.equal(joints[0].sideMounts.length, 4);
  assert.equal(joints[0].postBoltPitch, 50);
  assert.equal(split.postSplices.front.pileLength, 1875);
  assert.equal(Math.round(split.lenF), 888);
});

test('三张图纸的产品类型独立，切回双柱时恢复当前图纸各排布的后柱选型', () => {
  const context = createRuntimeContext();
  const controller = createLayoutController(context, { closeEdit() {}, rebuild() {}, publish() {} });
  const a = controller.currentDrawing();
  a.setSection('postR', 'C180*80*25*3.5');
  a.setMaterialGrade('postR', 'Q420');
  const before = structuredClone(a.layouts.map(({ members }) => [members.postR, members.pileR]));
  controller.applyProjectConditions('DDP', undefined, 111);
  for (const { members } of a.layouts) {
    assert.ok(!Object.hasOwn(members, 'postR') && !Object.hasOwn(members, 'pileR'));
  }
  a.setMaterialGrade('postF', 'Q235B');
  controller.applyPreset('B');
  assert.equal(context.parameters.singlePost, false);
  controller.applyPreset('C');
  assert.equal(context.parameters.singlePost, true);
  assert.equal(context.parameters.maxPurlin, 9000);
  controller.applyPreset('A');
  assert.equal(context.parameters.singlePost, true);
  controller.applyProjectConditions('DDP', undefined, 112);
  assert.equal(context.parameters.singlePost, false);
  assert.equal(context.parameters.maxPurlin, 5700);
  assert.equal(a.active.members.postF.material, 'Q235B');
  assert.deepEqual(a.layouts.map(({ members }) => [members.postR, members.pileR]), before);
});

test('单柱只使用前后斜撑，切换产品时与双柱内外斜撑分别保留端距和截面', () => {
  const context = createRuntimeContext();
  const controller = createLayoutController(context, { closeEdit() {}, rebuild() {}, publish() {} });
  const p = context.parameters;
  const checkSingle = () => {
    for (const source of [PRESETS.C, p, controller.currentDrawing().sharedParameters]) {
      for (const key of ['outer', 'braceOutF', 'braceOutR']) assert.ok(!Object.hasOwn(source, key), key);
    }
    for (const { members } of controller.currentDrawing().layouts) {
      for (const key of ['braceOF', 'braceOR']) assert.ok(!Object.hasOwn(members, key));
    }
    const s = solve(p, controller.currentSections());
    assert.equal(s.outer, null);
    assert.deepEqual([s.tF, s.beamLen - s.tR], [p.braceTopF, p.braceTopR]);
  };
  controller.applyPreset('B');
  p.braceOutF = 350;
  p.braceTopR = 2400;
  controller.currentDrawing().setSection('braceOR', 'C80*40*15*2.3');
  controller.applyProjectConditions('DDP', undefined, 111);
  checkSingle();
  assert.deepEqual([p.braceTopF, p.braceTopR], [400, 400]);
  updateNumericParameter(p, 'braceTopF', 320);
  updateNumericParameter(p, 'braceTopR', 450);
  controller.syncParameters();
  assert.deepEqual([p.braceTopF, p.braceTopR], [320, 450]);
  checkSingle();
  controller.applyProjectConditions('DDP', undefined, 112);
  assert.deepEqual([p.outer, p.braceOutF, p.braceTopR], [1, 350, 2400]);
  assert.equal(solve(p, controller.currentSections()).outer.members[1].section.name, 'C80*40*15*2.3');
  controller.applyProjectConditions('DDP', undefined, 111);
  checkSingle();
  assert.deepEqual([p.braceTopF, p.braceTopR], [320, 450]);
  controller.applyPreset('C');
  checkSingle();
  assert.deepEqual([p.braceTopF, p.braceTopR], [400, 400]);
});
