import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { PRESETS, SECTION_LABEL } from '../src/config.ts';
import { getPresetParameters, splitDrawingPreset } from '../src/domain/model-parameters.ts';
import { findSection, getSectionLibrary, getSectionSpec, resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { BRACE_JOINT, braceConnectorPlates, parseBraceConnectorSpec } from '../src/domain/specs/brace-connector-spec.ts';
import { calculateBraceJoint } from '../src/domain/frame-joints.ts';
import { braceConnection, braceMember } from '../src/domain/brace-layout.ts';
import { MM } from '../src/model/geometry/core.ts';
import { DrawingLayouts } from '../src/domain/layout-variants.ts';
import { createLayoutController } from '../src/app/layout-controller.ts';
import { BraceConnectorPart } from '../src/model/parts/brace-connector.ts';
import { layoutEW, solve } from '../src/domain/solve.ts';

test('图纸顶层的项目资料供表单独立编辑，初始化和重置模型只读取设计参数', () => {
  for (const preset of Object.values(PRESETS)) {
    assert.ok(!Object.hasOwn(preset, 'projectInfo'));
    const { projectInfo } = splitDrawingPreset(preset);
    const drawing = new DrawingLayouts(preset);
    drawing.reset();
    const initial = getPresetParameters(preset), restored = drawing.getModelParameters();
    const single = preset === PRESETS.C;
    const fob = [PRESETS.C, PRESETS.D, PRESETS.E].includes(preset);
    assert.equal(preset.tradeTerm, fob ? 'FOB' : 'DDP');
    for (const parameters of [initial, restored]) {
      assert.equal(parameters.maxPurlin, fob ? 9000 : 5700);
      assert.equal(parameters.singlePost, single);
    }
    for (const [key, value] of Object.entries(projectInfo)) {
      assert.ok(Object.hasOwn(preset, key), key);
      assert.equal(value, preset[key], key);
      assert.ok(!Object.hasOwn(initial, key), key);
      assert.ok(!Object.hasOwn(restored, key), key);
    }
    projectInfo.name = '已编辑项目名称';
    assert.notEqual(projectInfo.name, preset.name);
  }
});

test('图纸各自保留排布列表；组件尺寸和倾角共享，东西向布置与构件截面独立', () => {
  const a = new DrawingLayouts(PRESETS.A), b = new DrawingLayouts(PRESETS.B);
  assert.deepEqual(a.layouts.map(item => item.cols), [26, 13]);
  assert.deepEqual(b.layouts.map(item => item.cols), [27, 14]);
  assert.deepEqual(new DrawingLayouts(PRESETS.C).layouts.map(item => item.cols), [29]);

  const p = a.getModelParameters();
  Object.assign(p, { cols: 24, pitch: 3200, tilt: 18, modW: 1250, purlinTies: 'custom', purlinTieSpans: [1, 0] });
  a.captureParameters(p);
  a.active.members.purlinTie.section = 'C60*40*10*1.6';
  p.purlinTieSpans[0] = 0;
  a.select('2');
  assert.equal(a.getModelParameters().cols, 13);
  assert.equal(a.getModelParameters().tilt, 18);
  assert.equal(a.getModelParameters().modW, 1250);
  assert.equal(a.active.members.purlinTie.section, PRESETS.A.layouts[1].members.purlinTie.section);
  assert.equal(b.getModelParameters().tilt, PRESETS.B.tilt);
  a.select('1');
  assert.equal(a.getModelParameters().pitch, 3200);
  assert.equal(a.active.members.purlinTie.section, 'C60*40*10*1.6');
  assert.deepEqual(a.getModelParameters().purlinTieSpans, [1, 0]);
  assert.equal(PRESETS.A.layouts[0].cols, 26);
});

test('切换到 PHC 双立柱默认启用斜梁拉杆，手动多选后修改交易方式不覆盖选择', () => {
  const parameters = getPresetParameters(PRESETS.A);
  const state = { preset: 'A' };
  const controller = createLayoutController({ parameters, state }, {
    closeEdit() {}, rebuild() {}, publish() {},
  });
  const enabled = () => [parameters.postTieEnabled, parameters.beamTieEnabled];
  assert.deepEqual(enabled(), [true, false]);
  controller.applyProjectConditions('DDP', undefined, 113);
  assert.deepEqual(enabled(), [false, true]);
  parameters.postTieEnabled = true;
  controller.applyProjectConditions('FOB');
  assert.deepEqual(enabled(), [true, true]);
  controller.applyPreset('B');
  assert.deepEqual(parameters, getPresetParameters(PRESETS.B));
  controller.applyProjectConditions('FOB', undefined, 111);
  assert.deepEqual(enabled(), [false, false]);
  assert.equal(parameters.braceTieEnabled, true);
  assert.equal(parameters.singlePost, true);
  controller.applyProjectConditions('FOB', undefined, 112);
  assert.deepEqual(enabled(), [true, false]);
  assert.equal(parameters.braceTieEnabled, false);
  assert.equal(parameters.singlePost, false);
  controller.applyPreset('A');
  assert.deepEqual(enabled(), [true, true]);
});

test('交易方式和腐蚀等级只联动当前图纸，重置图纸二保留图纸一和图纸三的修改', () => {
  const parameters = getPresetParameters(PRESETS.A);
  const controller = createLayoutController({ parameters, state: { preset: 'A' } }, {
    closeEdit() {}, rebuild() {}, publish() {},
  });
  controller.applyProjectConditions('FOB', 'C1');
  assert.deepEqual([parameters.maxPurlin, parameters.otherFinish], [9000, '10275']);
  const a = structuredClone(parameters);
  controller.applyPreset('B');
  assert.deepEqual(parameters, getPresetParameters(PRESETS.B));
  controller.applyProjectConditions('CIF', 'C5');
  assert.deepEqual([parameters.maxPurlin, parameters.otherFinish], [9000, '10450']);
  const b = structuredClone(parameters);
  controller.applyPreset('C');
  assert.deepEqual(parameters, getPresetParameters(PRESETS.C));
  controller.applyProjectConditions('DDP', 'C3');
  assert.deepEqual([parameters.maxPurlin, parameters.otherFinish], [5700, '10275']);
  const c = structuredClone(parameters);
  controller.applyPreset('B');
  assert.deepEqual(parameters, b);
  controller.resetPreset();
  assert.deepEqual(parameters, getPresetParameters(PRESETS.B));
  controller.applyPreset('A');
  assert.deepEqual(parameters, a);
  controller.applyPreset('C');
  assert.deepEqual(parameters, c);
});

test('普通基础仅斜梁拉杆使用 M10 实心圆钢，立柱和檩条拉杆仍使用型钢库', () => {
  const section = { type: 'roundBar', name: 'M10', d: 10 };
  assert.deepEqual(getSectionLibrary('beamTie'), [section]);
  assert.deepEqual(findSection('beamTie', 'm10'), section);
  assert.equal(getSectionSpec('M12', 'beamTie'), null);
  for (const key of ['postTie', 'purlinTie']) {
    assert.equal(getSectionSpec('M10', key), null);
    assert.equal(getSectionSpec(PRESETS.A.layouts[0].members[key].section, 'beamTie'), null);
  }
});

test('旧排布补全圆钢斜梁拉杆，复制后跨位和材质独立保存', () => {
  const preset = structuredClone(PRESETS.A);
  const stored = preset.layouts[0];
  delete stored.beamTies;
  delete stored.beamTieSpans;
  delete stored.members.beamTie;
  preset.layouts[1].members.beamTie = { section: 'Φ10', material: 'S420GD' };
  const drawing = new DrawingLayouts(preset);
  assert.deepEqual(drawing.layouts[1].members.beamTie, { section: 'M10', material: 'S420GD' });
  const first = drawing.active;
  assert.equal(first.beamTies, 'ends');
  assert.deepEqual(first.beamTieSpans, []);
  assert.deepEqual(first.members.beamTie, { section: 'M10', material: 'Q235B' });
  assert.deepEqual(drawing.getModelParameters(), getPresetParameters(preset));
  drawing.captureParameters({ beamTieEnabled: true, beamTies: 'custom', beamTieSpans: [1, 0, 1] });
  drawing.setSection('beamTie', 'L35*35*1.6');
  drawing.setMaterialGrade('beamTie', 'S450GD');
  assert.equal(resolveMemberSections(first.members).beamTie.type, 'roundBar');
  assert.deepEqual(first.members.postTie, stored.members.postTie);
  drawing.add();
  assert.deepEqual(drawing.active.beamTieSpans, [1, 0, 1]);
  drawing.active.beamTieSpans[0] = 0;
  drawing.setSection('beamTie', 'C60*40*10*1.6');
  drawing.setMaterialGrade('beamTie', 'S350GD');
  assert.deepEqual(drawing.active.members.beamTie, { section: 'M10', material: 'S350GD' });
  drawing.select('1');
  assert.deepEqual(drawing.getModelParameters().beamTieSpans, [1, 0, 1]);
  assert.deepEqual(first.members.beamTie, { section: 'M10', material: 'S450GD' });
  drawing.reset();
  assert.deepEqual(drawing.getModelParameters(), getPresetParameters(preset));
});

test('复制排布独立保留自定义段长，重置后恢复各模板排布的分段', () => {
  for (const preset of Object.values(PRESETS)) {
    const drawing = new DrawingLayouts(preset);
    const [first, second] = drawing.layouts;
    const lengths = [5650, 3950, 4000];
    drawing.captureParameters({ purlinCutMode: 'custom', purlinCutLengths: lengths });
    assert.deepEqual(first.purlinCutLengths, lengths);
    if (second) {
      drawing.select(second.id);
      assert.equal(drawing.getModelParameters().purlinCutMode, 'auto');
      assert.deepEqual(drawing.getModelParameters().purlinCutLengths, []);
      drawing.select(first.id);
    }
    drawing.add();
    assert.equal(drawing.active.purlinCutMode, 'custom');
    assert.deepEqual(drawing.active.purlinCutLengths, lengths);
    assert.notEqual(drawing.active.purlinCutLengths, first.purlinCutLengths);
    drawing.reset();
    for (const layout of drawing.layouts) assertAutomaticCuts(layout);
    assert.equal(drawing.layouts.length, preset.layouts.length);
  }
});

const singlePlate = '160*120*5.75', doublePlate = '280*120*5.75';
const accessoryKeys = ['purlinClip', 'purlinConnector', 'braceConnector', 'pedestalPlate', 'pedestalWing'];

test('预设按柱数保存大件和小件的规格、材质，斜撑连接件保存单块板尺寸', () => {
  for (const [preset, spec] of [[PRESETS.A, singlePlate], [PRESETS.B, doublePlate], [PRESETS.C, singlePlate], [PRESETS.D, singlePlate]]) {
    const single = preset === PRESETS.C;
    const keys = Object.keys(SECTION_LABEL).filter(key => !single || !['postR', 'pileR', 'braceOF', 'braceOR'].includes(key)).sort();
    for (const layout of [...preset.layouts, ...new DrawingLayouts(preset).layouts]) {
      assert.ok(!Object.hasOwn(layout, 'sections'));
      assert.ok(!Object.hasOwn(layout, 'materials'));
      assert.equal(Object.keys(layout.members).length, single ? 10 : 14);
      assert.deepEqual(Object.keys(layout.members).sort(), keys);
      assert.deepEqual(Object.keys(layout.accessories).sort(), [...accessoryKeys].sort());
      for (const member of [...Object.values(layout.members), ...Object.values(layout.accessories)]) {
        assert.ok(member.section);
        assert.deepEqual(Object.keys(member).sort(), ['material', 'section']);
      }
      assert.equal(layout.accessories.braceConnector.section, spec);
      assert.equal(layout.accessories.pedestalPlate.section, single ? '300*200*12.0' : '200*200*8.0');
      assert.equal(layout.accessories.pedestalWing.section, '80*50*4.75');
      for (const key of accessoryKeys) assert.equal(layout.accessories[key].material, 'Q235B');
      assert.equal(layout.members.beamTie.section, 'M10');
      assert.equal(layout.members.braceTie.section, 'C50*30*10*1.6');
      for (const key of keys) {
        const singlePost = single && (key === 'postF' || key === 'pileF');
        assert.equal(layout.members[key].material, singlePost ? 'Q420' : key === 'beamTie' ? 'Q235B' : 'S420GD');
      }
      assert.ok(!Object.hasOwn(layout, 'purlinClip'));
      assert.ok(!Object.hasOwn(layout, 'purlinConnector'));
    }
  }
});

test('修改柱截面与共用外斜撑时同步各排布连接板尺寸，材质独立保留', () => {
  const preset = structuredClone(PRESETS.B);
  preset.layouts[0].accessories.braceConnector.section = 'auto';
  preset.layouts[1].accessories.braceConnector.section = singlePlate;
  const drawing = new DrawingLayouts(preset);
  const specs = () => drawing.layouts.map(layout => layout.accessories.braceConnector.section);
  assert.deepEqual(specs(), [doublePlate, doublePlate]);
  drawing.setMaterialGrade('braceConnector', 'Q355B');
  drawing.setSection('postR', 'C140*60*20*3.0');
  assert.deepEqual(specs(), [singlePlate, doublePlate]);

  drawing.add();
  assert.equal(drawing.active.accessories.braceConnector.material, 'Q355B');
  assert.equal(drawing.active.accessories.braceConnector.section, singlePlate);
  drawing.setMaterialGrade('braceConnector', 'S350GD');
  drawing.setSection('postR', preset.layouts[0].members.postR.section);
  assert.deepEqual(specs(), [singlePlate, doublePlate, doublePlate]);
  drawing.captureParameters({ outer: 0 });
  assert.deepEqual(specs(), [singlePlate, singlePlate, singlePlate]);
  assert.deepEqual(drawing.layouts.map(layout => layout.accessories.braceConnector.material), ['Q355B', 'Q235B', 'S350GD']);

  drawing.select('2');
  drawing.reset();
  assert.deepEqual(specs(), [doublePlate, doublePlate]);
  assert.deepEqual(drawing.layouts.map(layout => layout.accessories.braceConnector.material), ['Q235B', 'Q235B']);
});

test('柱脚底板和加强筋独立维护材质，换柱型只更新默认底板，切回水泥台与重置时保留正确值', () => {
  const drawing = new DrawingLayouts(PRESETS.D);
  const grades = () => drawing.layouts.map(({ accessories: a }) => [a.pedestalPlate.material, a.pedestalWing.material]);
  drawing.setMaterialGrade('pedestalPlate', 'Q355B');
  drawing.setMaterialGrade('pedestalWing', 'S350GD');
  drawing.add();
  drawing.setMaterialGrade('pedestalWing', '');
  drawing.captureParameters({ singlePost: true, pileFoundationType: 'b' });
  for (const { accessories } of drawing.layouts) {
    assert.equal(accessories.pedestalPlate.section, '300*200*12.0');
    assert.equal(accessories.pedestalWing.section, '80*50*4.75');
  }
  drawing.select('1');
  drawing.captureParameters({ singlePost: false, pileFoundationType: 'c' });
  assert.deepEqual(grades(), [['Q355B', 'S350GD'], ['Q355B', '']]);
  const restored = new DrawingLayouts({ ...PRESETS.D, layouts: drawing.layouts });
  assert.deepEqual(restored.layouts, drawing.layouts);
  drawing.reset();
  assert.deepEqual(grades(), [['Q235B', 'Q235B']]);
});

test('底板手选后按排布保存，切换柱型、复制、重新加载和重置均保留正确的规格', () => {
  const small = '200*200*8.0', large = '300*200*12.0';
  const drawing = new DrawingLayouts(PRESETS.D);
  const plates = () => drawing.layouts.map(layout => layout.accessories.pedestalPlate.section);
  drawing.add();
  drawing.captureParameters({ pedestalPlate: large });
  drawing.add();
  assert.deepEqual(plates(), [small, large, large]);
  assert.ok(drawing.layouts.every(layout => !Object.hasOwn(layout, 'pedestalPlate')));
  drawing.captureParameters({ singlePost: true });
  assert.deepEqual(plates(), [large, large, large]);
  drawing.captureParameters({ singlePost: false, pileFoundationType: 'b' });
  drawing.captureParameters({ pileFoundationType: 'c' });
  assert.deepEqual(plates(), [small, large, large]);
  const saved = structuredClone({ ...PRESETS.D, layouts: drawing.layouts });
  saved.layouts[1].accessories.pedestalWing.section = '100*50*5.0';
  saved.layouts[1].accessories.pedestalWing.material = 'Q355B';
  const restored = new DrawingLayouts(saved);
  restored.select('2');
  assert.equal(restored.getModelParameters().pedestalPlate, large);
  assert.deepEqual(restored.active.accessories.pedestalWing, { section: '80*50*4.75', material: 'Q355B' });
  restored.captureParameters({ pedestalPlate: 'invalid' });
  assert.equal(restored.active.accessories.pedestalPlate.section, large);
  drawing.reset();
  assert.deepEqual(plates(), [small]);
});

test('旧 members 中的小件迁入 accessories，保留独立材质和檩条附件规格，连接板仍自动选型', () => {
  const preset = structuredClone(PRESETS.B);
  const legacy = preset.layouts[0];
  const accessories = {
    purlinClip: { section: 'L100*63*6.0*50', material: 'S450GD' },
    purlinConnector: { section: 'U108*55*3.0*240', material: '' },
    braceConnector: { section: singlePlate, material: 'Q355B' },
  };
  Object.assign(legacy.members, accessories);
  delete legacy.accessories;
  // 混合数据优先读取已拆分的小件，避免旧值反过来覆盖用户的新选择。
  Object.assign(preset.layouts[1].members, accessories);
  const drawing = new DrawingLayouts(preset);
  assert.deepEqual(drawing.active.members, PRESETS.B.layouts[0].members);
  assert.deepEqual(drawing.active.accessories, {
    ...accessories, braceConnector: { section: doublePlate, material: 'Q355B' },
    pedestalPlate: { section: '200*200*8.0', material: 'Q235B' },
    pedestalWing: { section: '80*50*4.75', material: 'Q235B' },
  });
  const parameters = drawing.getModelParameters();
  assert.deepEqual(parameters, getPresetParameters(preset, legacy));
  assert.equal(parameters.purlinClip, accessories.purlinClip.section);
  assert.equal(parameters.purlinConnector, accessories.purlinConnector.section);
  assert.ok(!Object.hasOwn(parameters, 'braceConnector'));
  drawing.select('2');
  assert.deepEqual(drawing.active.members, PRESETS.B.layouts[1].members);
  assert.deepEqual(drawing.active.accessories, PRESETS.B.layouts[1].accessories);
  assert.deepEqual(drawing.getModelParameters(), getPresetParameters(preset, preset.layouts[1]));
});

function useLegacyMemberMaps(layout) {
  const entries = Object.entries({ ...layout.members, ...layout.accessories });
  layout.sections = Object.fromEntries(entries.map(([key, item]) => [key, item.section]));
  layout.materials = Object.fromEntries(entries.map(([key, item]) => [key, item.material]));
  delete layout.members;
  delete layout.accessories;
}

test('旧顶层附件及独立规格和材质迁入新分组，编辑和重置后按当前排布生成扁平参数', () => {
  const preset = structuredClone(PRESETS.A);
  const [legacy, mixed] = preset.layouts;
  const oldSpecs = { purlinClip: 'L90*56*5.0*50', purlinConnector: 'U98*55*3.0*220' };
  const newSpecs = { purlinClip: 'L100*63*6.0*50', purlinConnector: 'U108*55*3.0*240' };
  for (const layout of [legacy, mixed]) {
    useLegacyMemberMaps(layout);
    Object.assign(layout, oldSpecs);
  }
  legacy.materials.purlinConnector = 'S450GD';
  for (const key of Object.keys(oldSpecs)) delete legacy.sections[key];
  Object.assign(mixed.sections, newSpecs);
  const drawing = new DrawingLayouts(preset);

  function check(expected) {
    const parameters = drawing.getModelParameters();
    for (const [key, spec] of Object.entries(expected)) {
      assert.equal(drawing.active.accessories[key].section, spec);
      assert.equal(parameters[key], spec);
      assert.ok(!Object.hasOwn(drawing.active, key));
    }
    assert.ok(!Object.hasOwn(drawing.active, 'sections'));
    assert.ok(!Object.hasOwn(drawing.active, 'materials'));
    assert.ok(!Object.hasOwn(parameters, 'members'));
    assert.ok(!Object.hasOwn(parameters, 'accessories'));
    assert.ok(!Object.hasOwn(parameters, 'sections'));
  }
  for (const key of Object.keys(oldSpecs)) {
    assert.equal(getPresetParameters(preset, legacy)[key], oldSpecs[key]);
    assert.equal(getPresetParameters(preset, mixed)[key], newSpecs[key]);
  }
  check(oldSpecs);
  assert.deepEqual(drawing.active.accessories.purlinConnector, {
    section: oldSpecs.purlinConnector, material: 'S450GD',
  });
  drawing.select('2');
  check(newSpecs);
  drawing.captureParameters(oldSpecs);
  check(oldSpecs);
  drawing.add();
  check(oldSpecs);
  drawing.captureParameters(newSpecs);
  check(newSpecs);
  drawing.select('2');
  check(oldSpecs);
  drawing.reset();
  check(oldSpecs);
  drawing.select('2');
  check(newSpecs);
});

test('前后柱共用实际斜撑板规格，安装位置按各自柱宽调整', t => {
  const parameters = getPresetParameters(PRESETS.B);
  const members = structuredClone(PRESETS.B.layouts[0].members);
  const narrow = 'C80*40*15*3.0', wide = 'C200*80*30*3.0';
  for (const [postF, postR, outer, split, offsets, expectedLabel] of [
    [narrow, narrow, 1, false, [120, 120], '双面 280×120×5.75'],
    [wide, narrow, 0, false, [160, 120], '单面 160×120×5.75'],
    [wide, narrow, 1, true, [170, 140], '单面 160×120×5.75（每柱两块）'],
    [narrow, wide, 1, true, [140, 170], '单面 160×120×5.75（每柱两块）'],
  ]) {
    members.postF.section = postF;
    members.postR.section = postR;
    const sections = resolveMemberSections(members);
    const s = solve({ ...parameters, outer }, sections);

    assert.deepEqual(s.connections.map(c => c.offset), offsets);
    for (const [i, c] of s.connections.entries()) {
      const joint = calculateBraceJoint(c, s.braceMembers[i], s.outer?.members[i] ?? null, i ? sections.postR : sections.postF);
      assert.equal(joint.specLabel, expectedLabel);
      assert.equal(joint.split, split);
      assert.equal(joint.plateCount, split ? 2 : 1);
      const postMounts = joint.mounts.filter(mount => mount.role === 'post');
      assert.equal(postMounts.length, 2 * joint.plateCount);
      if (split) {
        assert.ok(c.plateShift >= BRACE_JOINT.singleBack);
        for (const { x } of postMounts) {
          assert.ok(Math.abs(x - c.xc) + BRACE_JOINT.slotW / 2 <= joint.postSection.d / 2);
        }
        assert.equal(joint.Q.x, postMounts[0].x + c.side * BRACE_JOINT.boltU);
        assert.equal(joint.o.Q.x, postMounts[2].x - c.side * BRACE_JOINT.boltU);
      }
    }
  }
  members.postF.section = 'C50*30*10*2.0';
  members.postR.section = wide;
  const sections = resolveMemberSections(members);
  const s = solve({ ...parameters, outer: 1 }, sections);
  assert.ok(s.connections.every(c => c.split));
  assert.ok(s.warn.some(w => w.includes('前立柱截面宽 50 mm') && w.includes('安装孔超出柱边')));
});

function exampleJoint(connection, plates = braceConnectorPlates) {
  const { beam, braceF, braceOF, postF } = resolveMemberSections(PRESETS.A.layouts[0].members);
  const inner = braceMember(connection.Q, { x: 500, y: 500, along: 1000 }, braceF, beam.t);
  const outer = connection.Qo ? braceMember(connection.Qo, { x: -500, y: 500, along: 0 }, braceOF, beam.t) : null;
  return calculateBraceJoint(connection, inner, outer, postF, plates);
}

test('双面板的模型与标注读取独立规格，宽柱分装仍使用两块单面板', t => {
  const plates = { ...braceConnectorPlates, double: parseBraceConnectorSpec('300*150*7.0') };
  const connector = new BraceConnectorPart({
    track(geometry) { t.after(() => geometry.dispose()); return geometry; },
  });
  for (const [postWidth, dimensions, label] of [
    [90, [300, 150, 7], '双面 300×150×7.0'],
    // 柱宽 140 时两块单面板的背边相接，总宽为两块板宽之和。
    [140, [320, 120, 5.75], '单面 160×120×5.75（每柱两块）'],
  ]) {
    const connection = braceConnection({ x: 0, y: 0, side: 1, paired: true, postWidth,
      boltOffset: BRACE_JOINT.boltU, singleBack: BRACE_JOINT.singleBack, rise: BRACE_JOINT.rise });
    const joint = exampleJoint(connection, plates);
    const plate = connector.geometryFor(joint);
    plate.computeBoundingBox();
    const { min, max } = plate.boundingBox;
    const size = max.clone().sub(min).toArray().map(value => Number((value / MM).toFixed(3)));
    assert.deepEqual(size, dimensions);
    assert.equal(joint.specLabel, label);
  }
});

test('斜撑连接件实际孔形：单面和分装为 14×26，双面为 14×25', t => {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  t.after(() => material.dispose());
  const connector = new BraceConnectorPart({
    track(geometry) { t.after(() => geometry.dispose()); return geometry; },
  });
  for (const [outer, postWidth, length, count] of [[false, 90, 26, 3], [true, 90, 25, 4], [true, 140, 26, 6]]) {
    const joint = exampleJoint(braceConnection({ x: 0, y: 0, side: 1, paired: outer, postWidth }));
    const mesh = new THREE.Mesh(connector.geometryFor(joint), material);
    assert.equal(joint.mounts.length, count);
    for (const { x, y } of joint.mounts) {
      const hits = (dx, dy) => new THREE.Raycaster(
        new THREE.Vector3((x + dx) * MM, (y + dy) * MM, -0.01), new THREE.Vector3(0, 0, 1),
      ).intersectObject(mesh).length;
      assert.equal(hits(0, 0), 0);
      for (const sign of [-1, 1]) {
        assert.equal(hits(sign * 6.9, length / 2 - 7), 0, '直边内侧贯通');
        assert.ok(hits(sign * 7.1, 0) >= 2, '孔宽 14 mm');
        assert.equal(hits(0, sign * (length / 2 - .1)), 0, '圆弧内侧贯通');
        assert.ok(hits(0, sign * (length / 2 + .1)) >= 2, '长圆孔外保留板厚');
      }
    }
  }
});

test('构件材质与截面独立，复制、切换和恢复排布均保留正确牌号', () => {
  const preset = structuredClone(PRESETS.A);
  const second = preset.layouts[1];
  second.members.beam.material = 'S350GD';
  second.accessories.purlinClip.material = '';
  second.accessories.purlinConnector.material = 'Q355B';
  const drawing = new DrawingLayouts(preset);
  const first = drawing.active;
  assert.deepEqual(first.members, preset.layouts[0].members);
  assert.deepEqual(first.accessories, preset.layouts[0].accessories);
  assert.equal(drawing.setMaterialGrade('postF', '  S390GD+ZM  '), 'S390GD+ZM');
  assert.equal(drawing.setMaterialGrade('postR', '  '), '');
  assert.equal(drawing.setMaterialGrade('unknown', 'grade'), undefined);
  assert.ok(!Object.hasOwn(first.members, 'unknown'));
  assert.ok(!Object.hasOwn(first.accessories, 'unknown'));
  assert.equal(first.members.postF.section, preset.layouts[0].members.postF.section);
  for (const parameters of [drawing.getModelParameters(), getPresetParameters(preset, first)]) {
    assert.ok(!Object.hasOwn(parameters, 'members'));
    assert.ok(!Object.hasOwn(parameters, 'accessories'));
    assert.equal(parameters.purlinClip, first.accessories.purlinClip.section);
    assert.equal(parameters.purlinConnector, first.accessories.purlinConnector.section);
  }
  drawing.captureParameters({
    members: { postF: { section: 'C140*60*20*3.0', material: 'S450GD' } },
    accessories: { purlinClip: { section: 'L90*56*5.0*50', material: 'S450GD' } },
  });
  assert.equal(first.members.postF.material, 'S390GD+ZM');
  assert.deepEqual(first.accessories, preset.layouts[0].accessories);
  drawing.setSection('postF', 'C140*60*20*3.0');
  assert.deepEqual(first.members.postF, { section: 'C140*60*20*3.0', material: 'S390GD+ZM' });

  drawing.add();
  assert.deepEqual(drawing.active.members, first.members);
  assert.notEqual(drawing.active.members.postF, first.members.postF);
  assert.deepEqual(drawing.active.accessories, first.accessories);
  assert.notEqual(drawing.active.accessories.purlinClip, first.accessories.purlinClip);
  drawing.setMaterialGrade('postF', 'S550GD');
  drawing.setMaterialGrade('purlinClip', 'Q355B');
  drawing.captureParameters({ purlinClip: 'L90*56*5.0*50' });
  assert.deepEqual(drawing.active.accessories.purlinClip, { section: 'L90*56*5.0*50', material: 'Q355B' });
  assert.equal(first.members.postF.material, 'S390GD+ZM');
  assert.deepEqual(first.accessories, preset.layouts[0].accessories);
  drawing.select('2');
  assert.deepEqual(drawing.active.members, second.members);
  assert.deepEqual(drawing.active.accessories, second.accessories);
  drawing.setMaterialGrade('purlinConnector', 'S450GD');
  drawing.setMaterialGrade('purlinClip', 'Q235B');
  drawing.reset();
  assert.deepEqual(drawing.active.members, preset.layouts[0].members);
  assert.deepEqual(drawing.active.accessories, preset.layouts[0].accessories);
  drawing.select('2');
  assert.deepEqual(drawing.active.members, second.members);
  assert.deepEqual(drawing.active.accessories, second.accessories);
  assert.equal(drawing.active.accessories.purlinClip.material, '');
  drawing.select('1');
  for (const key of accessoryKeys) assert.equal(drawing.setMaterialGrade(key, ''), '');
  drawing.reset();
  for (const key of accessoryKeys) assert.equal(drawing.active.accessories[key].material, 'Q235B');
  assert.deepEqual(preset.layouts[0].members, PRESETS.A.layouts[0].members);
  assert.deepEqual(preset.layouts[0].accessories, PRESETS.A.layouts[0].accessories);
});

test('旧前后斜撑连接件规格迁入共用规格，几何计算仍使用实际截面', () => {
  const preset = structuredClone(PRESETS.A);
  useLegacyMemberMaps(preset.layouts[0]);
  const sections = preset.layouts[0].sections;
  delete sections.braceConnector;
  Object.assign(sections, { braceConnectorF: 'auto', braceConnectorR: 'auto' });
  const drawing = new DrawingLayouts(preset);
  assert.equal(drawing.active.accessories.braceConnector.section, singlePlate);
  for (const key of ['braceConnectorF', 'braceConnectorR']) {
    assert.ok(!Object.hasOwn(drawing.active.members, key));
    assert.ok(!Object.hasOwn(drawing.active.accessories, key));
    assert.ok(!Object.hasOwn(drawing.getModelParameters(), key));
  }
  assert.deepEqual(resolveMemberSections(PRESETS.A.layouts[0].members), resolveMemberSections(drawing.active.members));
});

function applyCustomCuts(drawing, id) {
  drawing.select(id);
  const { cuts } = layoutEW(drawing.getModelParameters(), resolveMemberSections(drawing.active.members));
  assert.equal(cuts.valid, true);
  const lengths = cuts.segments.map(segment => segment.length);
  drawing.captureParameters({ purlinCutMode: 'custom', purlinCutLengths: lengths });
  return lengths;
}

function assertAutomaticCuts(layout) {
  assert.equal(layout.purlinCutMode, 'auto');
  assert.deepEqual(layout.purlinCutLengths, []);
}

test('交易方式和其他大件表面处理决定料长上限，上限改变后按新值重切全部排布', () => {
  const drawing = new DrawingLayouts(PRESETS.A);
  const first = applyCustomCuts(drawing, '1');
  const second = applyCustomCuts(drawing, '2');
  drawing.captureParameters({ otherFinish: '20085', maxPurlin: 9000 });
  assert.equal(drawing.sharedParameters.maxPurlin, 5700);
  assert.equal(drawing.active.purlinCutMode, 'custom');
  assert.deepEqual(drawing.active.purlinCutLengths, second);
  assert.deepEqual(drawing.layouts[0].purlinCutLengths, first);

  // 旧段长均短于新上限，已经切回自动的排布也需要清除上次的自定义段长。
  drawing.captureParameters({ purlinCutMode: 'auto' });
  drawing.captureParameters({}, 'FOB');
  assert.equal(drawing.sharedParameters.maxPurlin, 7200);
  for (const layout of drawing.layouts) assertAutomaticCuts(layout);
  const { cuts } = layoutEW(drawing.getModelParameters(), resolveMemberSections(drawing.active.members));
  assert.deepEqual(cuts.segments.map(s => s.length), [6150, 6100, 5021]);

  const hdgLengths = applyCustomCuts(drawing, '2');
  drawing.captureParameters({}, 'CIF');
  assert.equal(drawing.active.purlinCutMode, 'custom');
  assert.deepEqual(drawing.active.purlinCutLengths, hdgLengths);
  drawing.captureParameters({ otherFinish: '10310' });
  assert.equal(drawing.sharedParameters.maxPurlin, 9000);
  assertAutomaticCuts(drawing.active);
  applyCustomCuts(drawing, '2');
  drawing.select('1');
  drawing.reset();
  assert.equal(drawing.sharedParameters.maxPurlin, 5700);
  assertAutomaticCuts(drawing.layouts[1]);
});

test('切换排布或调整倾角和榀距保留自定义段长，调整列数仅清空当前排布', () => {
  const drawing = new DrawingLayouts(PRESETS.A);
  const first = applyCustomCuts(drawing, '1');
  const second = applyCustomCuts(drawing, '2');
  drawing.select('1');
  drawing.captureParameters({ ...drawing.getModelParameters(), tilt: 25, pitch: 2850 });
  assert.equal(drawing.active.purlinCutMode, 'custom');
  assert.deepEqual(drawing.active.purlinCutLengths, first);
  drawing.captureParameters({ ...drawing.getModelParameters(), cols: 25 });
  assertAutomaticCuts(drawing.active);
  drawing.select('2');
  assert.equal(drawing.active.purlinCutMode, 'custom');
  assert.deepEqual(drawing.active.purlinCutLengths, second);
});

test('组件宽度或固定方式改变总长时，清空同图纸所有受影响排布的段长', () => {
  for (const changed of [{ modW: 1304 }, { fix: 'clamp' }]) {
    const drawing = new DrawingLayouts(PRESETS.A);
    applyCustomCuts(drawing, '1');
    applyCustomCuts(drawing, '2');
    // 切回自动时旧净长可供再次自定义使用，总长变化后这份缓存也应清掉。
    drawing.captureParameters({ purlinCutMode: 'auto' });
    drawing.captureParameters({ ...drawing.getModelParameters(), ...changed });
    for (const layout of drawing.layouts) assertAutomaticCuts(layout);
  }
});

test('同时更新共享宽度和当前列数，按各排布实际总长分别判断', () => {
  const drawing = new DrawingLayouts(PRESETS.A);
  const first = applyCustomCuts(drawing, '1');
  applyCustomCuts(drawing, '2');
  drawing.select('1');
  // 26 × (1303 + 20) = 27 × (1254 + 20)，排布1总长相同，排布2仍为13列。
  drawing.captureParameters({ ...drawing.getModelParameters(), modW: 1254, cols: 27 });
  assert.equal(drawing.active.purlinCutMode, 'custom');
  assert.deepEqual(drawing.active.purlinCutLengths, first);
  drawing.select('2');
  assertAutomaticCuts(drawing.active);
});

test('重置后重新加载非当前排布的模板套数和自定义段长', () => {
  const preset = structuredClone(PRESETS.A);
  const layout = preset.layouts[1];
  const { cuts } = layoutEW(getPresetParameters(preset, layout), resolveMemberSections(layout.members));
  layout.purlinCutMode = 'custom';
  layout.purlinCutLengths = cuts.segments.map(segment => segment.length);
  const drawing = new DrawingLayouts(preset);
  drawing.captureParameters({ modW: 1304 });
  applyCustomCuts(drawing, '2');
  drawing.setQuantity(8);
  drawing.select('1');
  drawing.reset();
  drawing.select('2');
  assert.equal(drawing.getModelParameters().modW, PRESETS.A.modW);
  assert.equal(drawing.active.quantity, layout.quantity);
  assert.equal(drawing.active.purlinCutMode, 'custom');
  assert.deepEqual(drawing.active.purlinCutLengths, layout.purlinCutLengths);
});

test('重置恢复被删除的模板排布、原始顺序和套数，并选中排布1', () => {
  const layouts = [
    { quantity: 4, cols: 29, pitch: 2500, offset: 11, sections: { beam: 'C80' } },
    { quantity: 7, cols: 21, pitch: 2800, offset: 12, sections: { beam: 'C90' } },
    { quantity: 2, cols: 9, pitch: 3100, offset: 13, sections: { beam: 'C100' } },
  ];
  const preset = { name: '测试图纸', designLife: 25, tilt: 25, layouts };
  const drawing = new DrawingLayouts(preset);
  for (const [index, layout] of drawing.layouts.entries()) {
    assert.equal(layout.members.beam.section, layouts[index].sections.beam);
    assert.equal(layout.accessories.braceConnector.section, singlePlate);
    assert.equal(layout.quantity, layouts[index].quantity);
  }
  const emptyAccessories = { purlinClip: '', purlinConnector: '', pedestalPlate: '200*200*8.0' };
  const expectedFirst = {
    ...emptyAccessories, tilt: 25, maxPurlin: 9000, pilePostSegmented: false, cols: 29, pitch: 2500, offset: 11,
    roofType: 0, innerPostSpacing: 0, pedestalHeight: 0,
    screwLengthF: 2000, screwLengthR: 2000, screwInsertF: 300, screwInsertR: 300,
    singlePost: false, braceTieEnabled: false, postTieEnabled: true, beamTieEnabled: false,
    braceTies: 'ends', braceTieSpans: [],
    beamTies: 'ends', beamTieSpans: [],
  };
  assert.deepEqual(getPresetParameters(preset), expectedFirst);
  assert.deepEqual(getPresetParameters(preset, drawing.active), expectedFirst);
  assert.deepEqual(drawing.getModelParameters(), expectedFirst);
  drawing.select('3');
  drawing.captureParameters({ ...drawing.getModelParameters(), tilt: 20, offset: 20 });
  drawing.setQuantity(8);
  drawing.active.members.beam.section = 'C120';
  assert.equal(drawing.getModelParameters().offset, 20);
  assert.equal(layouts[2].offset, 13);
  assert.equal(layouts[2].sections.beam, 'C100');
  drawing.select('2');
  assert.deepEqual(drawing.getModelParameters(), { ...expectedFirst, tilt: 20, cols: 21, pitch: 2800, offset: 12 });
  drawing.select('3');
  drawing.remove('1');
  drawing.reset();
  assert.equal(drawing.activeId, '1');
  assert.deepEqual(drawing.getModelParameters(), expectedFirst);
  assert.deepEqual(drawing.layouts, new DrawingLayouts(preset).layouts);

  drawing.add();
  assert.equal(drawing.activeId, '4');
  drawing.reset();
  assert.equal(drawing.active.quantity, layouts[0].quantity);
  assert.equal(drawing.select('4'), false);
  drawing.add();
  assert.equal(drawing.activeId, '4');
  assert.equal(drawing.active.label, '排布4');
});

test('只有一条排布预设时可直接使用和新增', () => {
  const preset = { ...PRESETS.B, layouts: [PRESETS.B.layouts[1]] };
  const drawing = new DrawingLayouts(preset);
  assert.deepEqual(drawing.layouts.map(item => item.id), ['1']);
  assert.equal(drawing.remove('1'), false);
  drawing.add();
  assert.equal(drawing.activeId, '2');
  assert.deepEqual(drawing.getModelParameters(), getPresetParameters(preset));
  drawing.reset();
  assert.deepEqual(drawing.getModelParameters(), getPresetParameters(preset));
});

test('新增排布独立复制当前参数，重置后每个排布重新读取模板数据', () => {
  const drawing = new DrawingLayouts(PRESETS.A);
  drawing.select('2');
  drawing.captureParameters({ ...drawing.getModelParameters(),
    cols: 11, pitchEnd: 2400, postTieR: 'custom', postTieSpansR: [1, 0], tilt: 18,
  });
  drawing.active.members.postR.section = 'C80*40*15*3.0';
  const original = solve(drawing.getModelParameters(), resolveMemberSections(drawing.active.members));
  drawing.setQuantity('8');
  drawing.add();
  assert.equal(drawing.activeId, '3');
  assert.equal(drawing.active.quantity, 1);
  assert.equal(drawing.getModelParameters().cols, 11);
  assert.deepEqual(drawing.active.postTieSpansR, [1, 0]);
  drawing.active.postTieSpansR[1] = 1;
  drawing.active.members.postR.section = 'C80*40*15*2.0';
  const copy = solve(drawing.getModelParameters(), resolveMemberSections(drawing.active.members));
  assert.equal(copy.sections.postR.t, 2);
  assert.equal(original.sections.postR.t, 3);

  drawing.select('2');
  assert.deepEqual(drawing.active.postTieSpansR, [1, 0]);
  assert.equal(drawing.active.members.postR.section, 'C80*40*15*3.0');
  assert.equal(drawing.active.quantity, 8);
  drawing.reset();
  assert.equal(drawing.activeId, '1');
  assert.deepEqual(drawing.layouts, new DrawingLayouts(PRESETS.A).layouts);
  assert.equal(drawing.getModelParameters().tilt, PRESETS.A.tilt);
  drawing.select('2');
  assert.equal(drawing.getModelParameters().cols, 13);
  assert.equal(drawing.active.quantity, PRESETS.A.layouts[1].quantity);
  assert.notEqual(drawing.active.postTieSpansR, PRESETS.A.layouts[1].postTieSpansR);
  assert.notEqual(drawing.active.members, PRESETS.A.layouts[1].members);
  assert.equal(drawing.select('3'), false);
});

test('套数必须为正整数；删除后名称连续，保留至少一个排布', () => {
  const drawing = new DrawingLayouts(PRESETS.A);
  drawing.setQuantity(9679);
  for (const value of ['', '2.5', 0, -1, Infinity, '无效']) assert.equal(drawing.setQuantity(value), 9679);
  drawing.add();
  assert.equal(drawing.remove('2'), true);
  assert.equal(drawing.activeId, '3');
  assert.deepEqual(drawing.layouts.map(item => item.label), ['排布1', '排布2']);
  assert.equal(drawing.remove('3'), true);
  assert.equal(drawing.activeId, '1');
  assert.equal(drawing.remove('1'), false);
  assert.equal(drawing.select('3'), false);
  assert.equal(drawing.remove('3'), false);
  drawing.add();
  assert.equal(drawing.activeId, '4');
  assert.equal(drawing.active.label, '排布2');
  assert.equal(drawing.remove('1'), true);
  assert.equal(drawing.activeId, '4');
  assert.equal(drawing.active.label, '排布1');
  assert.equal(drawing.remove('4'), false);
});

test('删除选中的首项后，下一排布保留参数和标识，后续新增按顺序编号', () => {
  const drawing = new DrawingLayouts(PRESETS.A);
  drawing.add();
  drawing.select('2');
  drawing.setQuantity(7);
  drawing.select('1');
  assert.equal(drawing.remove('1'), true);
  assert.equal(drawing.activeId, '2');
  assert.equal(drawing.active.cols, 13);
  assert.equal(drawing.active.quantity, 7);
  drawing.add();
  assert.deepEqual(drawing.layouts.map(({ id, label }) => [id, label]), [
    ['2', '排布1'], ['3', '排布2'], ['4', '排布3'],
  ]);
});
