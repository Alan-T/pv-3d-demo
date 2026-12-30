import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Matrix4, Vector3 } from 'three';
import { createLayoutController } from '../src/app/layout-controller.ts';
import { createParameterEditor } from '../src/app/designer-parameters.ts';
import { createBracket } from '../src/model/bracket.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { FIX, PRESETS } from '../src/config.ts';
import { MM } from '../src/model/geometry/core.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { DrawingLayouts } from '../src/domain/layout-variants.ts';
import { createReport } from '../src/domain/report.ts';
import { findParameterField } from '../src/domain/parameter-fields.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { getDefaultPileSection, getSectionLibrary, resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';

function bracketBuilder(t, rearSection = 'C220*100*30*4.0', rearPileSection, preset = PRESETS.A) {
  const { M, modMats, disposeMaterials } = createMaterials(createRuntimeContext(), createSceneController());
  t.after(disposeMaterials);
  const parameters = { ...getPresetParameters(preset), cols: 8, embed: 1800 };
  // 两排截面不同，分别验证各自桩径的增量。
  const members = structuredClone(preset.layouts[0].members);
  if (members.postR) members.postR.section = rearSection;
  if (rearPileSection) members.pileR.section = rearPileSection;
  const sections = resolveMemberSections(members);
  const geometries = [];
  const partOptions = createPartOptions({
    sections, materials: M, connections: { plates: braceConnectorPlates },
    geometry: { modMats },
    track: geometry => { geometries.push(geometry); return geometry; },
  });
  t.after(() => geometries.forEach(geometry => geometry.dispose()));
  const build = overrides => createBracket({ ...parameters, ...overrides }, {
    sections, partOptions, solvers: { solve, layoutEW },
  });
  return { build, M };
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

test('默认桩截面取库存腹板的下一档，到最大档时沿用立柱完整规格', () => {
  const posts = getSectionLibrary('postF');
  const piles = new Set(getSectionLibrary('pileF').map(section => section.name));
  const widths = [...new Set(posts.map(section => section.d))].sort((a, b) => a - b);
  for (const post of posts) {
    const pile = getDefaultPileSection(post);
    const next = widths.find(width => width > post.d);
    assert.ok(piles.has(pile.name));
    if (next === undefined) assert.equal(pile.name, post.name);
    else assert.equal(pile.d, next);
  }
  for (const preset of Object.values(PRESETS)) {
    for (const { members } of preset.layouts) {
      const sections = resolveMemberSections(members);
      const single = preset === PRESETS.C;
      if (single) {
        assert.ok(!Object.hasOwn(members, 'postR'));
        assert.ok(!Object.hasOwn(members, 'pileR'));
      }
      for (const side of single ? ['F'] : ['F', 'R']) {
        assert.equal(sections['pile' + side].name, getDefaultPileSection(sections['post' + side]).name);
        const expectedMaterial = preset.pileFoundationType === 'd' ? 'S350GD' : members['post' + side].material;
        assert.equal(members['pile' + side].material, expectedMaterial);
      }
    }
  }
});

test('勾选分段时各排布按对应立柱选桩，手动改过的字段独立保留', () => {
  const drawing = new DrawingLayouts(PRESETS.A);
  drawing.setSection('postF', 'C250*100*30*4.0');
  drawing.setMaterialGrade('postF', 'Q235B');
  drawing.select('2');
  drawing.setSection('postR', 'C120*50*20*3.0');
  drawing.setMaterialGrade('postR', 'S450GD');
  drawing.captureParameters({ pilePostSegmented: 1 });
  assert.deepEqual(drawing.active.members.pileR, { section: 'C130*60*20*3.0', material: 'S450GD' });
  drawing.setMaterialGrade('pileR', 'S550GD');
  drawing.setSection('postR', 'C130*60*20*3.0');
  drawing.setMaterialGrade('postR', 'Q235B');
  drawing.captureParameters({ pilePostSegmented: 1 });
  assert.deepEqual(drawing.active.members.pileR, { section: 'C140*60*20*3.0', material: 'S550GD' });

  drawing.select('1');
  assert.deepEqual(drawing.active.members.pileF, { section: 'C250*100*30*4.0', material: 'Q235B' });
  const { postSplices } = solve(drawing.getModelParameters(), resolveMemberSections(drawing.active.members));
  assert.equal(postSplices.front.pileSection.name, 'C250*100*30*4.0');
  assert.equal(postSplices.front.pileTop - postSplices.front.postBottom, 150);
  assert.deepEqual(drawing.active.members.pileR, PRESETS.A.layouts[0].members.pileR);
});

test('分段的上下两根 C 钢搭接 150 mm，共用连接板正面螺栓，每根钢桩两翼共加四颗', t => {
  const { build, M } = bracketBuilder(t, 'C200*80*30*3.0', 'C220*100*30*3.5');
  const continuous = build({ outer: 0 });
  for (const pileFoundationType of ['a', 'b']) {
    const { solution, layout, model, groups } = build({ pileFoundationType, pilePostSegmented: true, outer: 0 });
    model.updateMatrixWorld(true);
    assert.deepEqual(layout.postTies, continuous.layout.postTies);
    assert.equal(layout.counts.m12 - continuous.layout.counts.m12, 2 * 4 * layout.frames);
    for (const [index, row, key, postX] of [[0, 'front', 'F', solution.xf], [1, 'rear', 'R', solution.xr]]) {
      const splice = solution.postSplices[row], post = solution.sections['post' + key];
      const joint = layout.joints[index], top = solution['top' + key], bottom = solution['bot' + key];
      close(splice.postBottom, joint.yc - 75);
      close(splice.pileTop, joint.yc + 75);
      close(solution['len' + key], top - splice.postBottom);
      close(splice.pileLength, splice.pileTop - bottom);
      close(splice.postLength + splice.pileLength, top - bottom + 150);
      assert.equal(splice.pileSection.name, solution.sections['pile' + key].name);
      assert.ok(splice.pileSection.d > post.d);
      const faceHoles = joint.mounts.filter(mount => mount.role === 'post');
      assert.deepEqual(faceHoles.map(({ y }) => y - joint.yc), [-25, 25]);
      assert.equal(continuous.layout.joints[index].postBoltPitch, 70);

      const bounds = meshes => meshes.map(mesh => new Box3().setFromObject(mesh))
        .find(box => Math.abs(box.getCenter(new Vector3()).x - postX * MM) < 1e-6);
      const postBox = bounds(groups.model.children.filter(mesh => mesh.name === '立柱'));
      const pileBox = bounds(groups.model.children.filter(mesh => mesh.name === '钢桩'));
      close(postBox.min.y, splice.postBottom * MM);
      close(pileBox.max.y, splice.pileTop * MM);
      close(pileBox.max.z - postBox.max.z, splice.pileSection.t * MM);
      const concrete = bounds(groups.buried.children.filter(mesh => mesh.material === M.concrete));
      if (pileFoundationType === 'a') close(concrete.getSize(new Vector3()).x, (splice.pileSection.d + 100) * MM);
      else assert.equal(concrete, undefined);
    }
  }
});

test('带外斜撑时按前后较宽的钢桩选板，140 mm 起每柱用两块，构件配置与模型同步', t => {
  const drawing = new DrawingLayouts(PRESETS.A);
  const rearPost = 'C120*50*20*3.0';
  drawing.setSection('postR', rearPost);
  for (const [rearPile, expectedPileWidth] of [['C130*60*20*3.0', 130], ['C140*60*20*3.0', 140]]) {
    drawing.captureParameters({ pileFoundationType: 'b' });
    drawing.setSection('pileR', rearPile);
    const { build } = bracketBuilder(t, rearPost, rearPile);
    for (const [pileFoundationType, segmented] of [['a', true], ['b', true], ['b', false], ['c', true], ['d', true]]) {
      const params = { outer: 1, pilePostSegmented: segmented, pileFoundationType };
      drawing.captureParameters(params);
      const { solution, layout } = build(params);
      const hasSplice = segmented && ['a', 'b'].includes(pileFoundationType);
      assert.equal(!!solution.postSplices, hasSplice);
      if (pileFoundationType === 'd') {
        const { braceConnector, hoopA, hoopB } = drawing.active.accessories;
        assert.equal(braceConnector, undefined);
        for (const joint of layout.joints) {
          assert.equal(joint.plateCount, 0);
          assert.equal(joint.spec, 'Φ60*3.0*40*185');
          assert.equal(hoopA.section, 'A' + joint.spec);
          assert.equal(hoopB.section, 'B' + joint.spec);
        }
        continue;
      }
      if (hasSplice) assert.equal(solution.postSplices.rear.pileSection.d, expectedPileWidth);
      const twoPlates = hasSplice && expectedPileWidth >= 140;
      assert.equal(drawing.active.accessories.braceConnector.section,
        (twoPlates ? braceConnectorPlates.single : braceConnectorPlates.double).name);
      for (const joint of layout.joints) {
        assert.equal(joint.plateCount, twoPlates ? 2 : 1);
        assert.equal(joint.mounts.filter(mount => mount.role === 'post').length, twoPlates ? 4 : 2);
        assert.equal(joint.postBoltPitch, hasSplice ? 50 : 70);
      }
    }
  }
});

test('前后桩的规格和材质按排布分别保存，关闭分段仍可恢复，重置后读取模板', () => {
  const preset = PRESETS.B;
  const drawing = new DrawingLayouts(preset);
  drawing.captureParameters({ pilePostSegmented: true });
  drawing.setSection('pileF', 'C100*50*15*3.0');
  drawing.setMaterialGrade('pileF', 'S450GD');
  drawing.setSection('pileR', 'C90*55*15*3.0');
  drawing.setMaterialGrade('pileR', 'Q235B');
  const pileF = { section: 'C100*50*15*3.0', material: 'S450GD' };
  const pileR = { section: 'C90*55*15*3.0', material: 'Q235B' };
  drawing.add();
  drawing.setMaterialGrade('pileF', 'S550GD');
  drawing.captureParameters({ pilePostSegmented: false });
  drawing.select('2');
  assert.deepEqual(drawing.active.members.pileF, preset.layouts[1].members.pileF);
  drawing.select('1');
  drawing.captureParameters({ pilePostSegmented: true });
  assert.deepEqual(drawing.active.members.pileF, pileF);
  assert.deepEqual(drawing.active.members.pileR, pileR);
  assert.equal(drawing.active.members.postF.material, preset.layouts[0].members.postF.material);
  drawing.reset();
  assert.deepEqual(drawing.active.members.pileF, preset.layouts[0].members.pileF);
  assert.deepEqual(drawing.active.members.pileR, preset.layouts[0].members.pileR);
});

test('桩基础下拉框使用字母编码，前三张默认锤入桩，图纸四默认水泥台桩', () => {
  assert.deepEqual(findParameterField('pileFoundationType').options, [
    ['a', '水泥灌注桩'], ['b', '锤入桩'], ['c', '水泥台桩'], ['d', '螺旋桩'],
  ]);
  for (const preset of [PRESETS.A, PRESETS.B, PRESETS.C]) {
    assert.equal(getPresetParameters(preset).pileFoundationType, 'b');
  }
  assert.equal(getPresetParameters(PRESETS.D).pileFoundationType, 'c');
  assert.equal(getPresetParameters(PRESETS.E).pileFoundationType, 'd');
});

test('桩柱分段只在灌注桩和锤入桩时可选，所有图纸默认不分段', () => {
  const field = findParameterField('pilePostSegmented');
  assert.equal(field.type, 'bool');
  for (const preset of Object.values(PRESETS)) {
    const parameters = getPresetParameters(preset);
    assert.equal(parameters.pilePostSegmented, false);
    for (const [pileFoundationType, visible] of [['a', true], ['b', true], ['c', false], ['d', false]]) {
      assert.equal(field.when({ ...parameters, pileFoundationType }), visible);
    }
  }
});

test('旧图纸默认不分段，修改后各排布共享，重置时恢复默认', () => {
  const legacy = structuredClone(PRESETS.A);
  delete legacy.pilePostSegmented;
  for (const layout of legacy.layouts) {
    delete layout.members.pileF;
    delete layout.members.pileR;
    layout.members.postR.material = 'S450GD';
  }
  const drawing = new DrawingLayouts(legacy);
  assert.equal(drawing.getModelParameters().pilePostSegmented, false);
  assert.deepEqual(drawing.active.members.pileF, PRESETS.A.layouts[0].members.pileF);
  assert.equal(drawing.active.members.pileR.material, 'S450GD');
  drawing.captureParameters({ pilePostSegmented: true });
  drawing.select(drawing.layouts[1].id);
  assert.equal(drawing.getModelParameters().pilePostSegmented, true);
  drawing.reset();
  assert.equal(drawing.getModelParameters().pilePostSegmented, false);
});

test('水泥灌注桩包住各榀埋地立柱，切换基础类型保留原有支架', t => {
  const { build, M } = bracketBuilder(t);
  const driven = build({ pileFoundationType: 'b', slopeEW: 5 });
  driven.model.updateMatrixWorld(true);
  const bounds = mesh => new Box3().setFromObject(mesh);
  const steel = driven.groups.buried.children.map(bounds);
  assert.equal(steel.length, driven.layout.frames * 2);
  const { diameterAllowance, endAllowance } = FIX.concretePile;
  assert.equal(diameterAllowance, 100);

  for (const type of ['a', 'd']) {
    const result = build({ pileFoundationType: type, slopeEW: 5 });
    if (type === 'd') {
      const { screwPiles, sections } = result.solution;
      assert.equal(sections.postF.type, 'tube');
      assert.equal(sections.pileR.type, 'tube');
      assert.equal(screwPiles.length, 2);
      assert.ok(screwPiles.every(pile => pile.postBottom === pile.top - pile.insert));
      assert.ok(!result.groups.buried.children.some(mesh => mesh.material === M.concrete));
      continue;
    }
    assert.deepEqual(result.layout.counts, driven.layout.counts);
    for (const key of ['lenF', 'lenR', 'beamLen', 'braceF', 'braceR']) {
      assert.equal(result.solution[key], driven.solution[key]);
    }
    result.model.updateMatrixWorld(true);
    const buried = result.groups.buried.children;
    assert.deepEqual(buried.filter(mesh => mesh.material === M.buried).map(bounds), steel);
    const piles = buried.filter(mesh => mesh.material === M.concrete);
    assert.equal(piles.length, steel.length);
    const remaining = new Set(steel);
    for (const mesh of piles) {
      const box = bounds(mesh), center = box.getCenter(new Vector3());
      const post = [...remaining].find(post => post.containsPoint(center));
      assert.ok(post, '每根桩应与一根埋地钢柱对应');
      remaining.delete(post);
      const postCenter = post.getCenter(new Vector3()), postSize = post.getSize(new Vector3());
      close(center.x, postCenter.x);
      close(center.z, postCenter.z);
      close(box.min.y, post.min.y - endAllowance * MM);
      close(box.max.y, post.max.y + endAllowance * MM);
      const size = box.getSize(new Vector3());
      close(size.x, size.z);
      close(size.x - Math.max(postSize.x, postSize.z), diameterAllowance * MM);
    }
  }
});

test('水泥台高度首次按坡差初始化，可独立编辑，切回直埋恢复原埋深', () => {
  const parameters = getPresetParameters(PRESETS.A);
  const context = { parameters, state: { preset: 'A' } };
  const layouts = createLayoutController(context, { closeEdit() {}, rebuild() {}, publish() {} });
  const { changeParameter } = createParameterEditor(context, { ...layouts, scheduleBuild: layouts.syncParameters });
  const field = findParameterField('pedestalHeight');
  assert.equal(field.when(parameters), false);
  changeParameter('embed', '1850');
  changeParameter('span', '2950');
  changeParameter('slopeNS', '2');
  changeParameter('pileFoundationType', 'c');
  assert.equal(field.when(parameters), true);
  assert.equal(parameters.pedestalHeight, 118);
  assert.equal(changeParameter('embed', '1500'), 0);
  assert.equal(changeParameter('pedestalHeight', '500'), 500);
  changeParameter('slopeNS', '-10');
  layouts.selectLayout('2');
  assert.equal(parameters.pedestalHeight, 500);
  changeParameter('pileFoundationType', 'b');
  assert.equal(parameters.embed, 1850);
  layouts.resetPreset();
  assert.deepEqual(parameters, getPresetParameters(PRESETS.A));
  for (const preset of [PRESETS.A, PRESETS.C]) {
    const p = getPresetParameters({ ...preset, pileFoundationType: 'c' });
    assert.equal(p.pedestalHeight, 400);
    assert.equal(p.embed, 0);
  }
});

test('图纸四按 Deal 双立柱示例生成 10 榀、20 座水泥台，台高不改变上部杆件', t => {
  const preset = PRESETS.D;
  const drawing = new DrawingLayouts(preset);
  const p = drawing.getModelParameters();
  const { build } = bracketBuilder(t, drawing.active.members.postR.section, undefined, preset);
  const initial = build(p);
  const { solution: s, layout } = initial;
  assert.equal(p.pedestalPlate, '200*200*8.0');
  assert.deepEqual([p.embed, p.pedestalHeight, p.rows, p.cols, drawing.active.quantity], [0, 500, 2, 29, 1159]);
  assert.equal(layout.frames, 10);
  assert.deepEqual(layout.cuts.segments.map(seg => seg.length), [7300, 6900, 7000, 7200, 5130]);
  const report = createReport(p, s, layout, 'D');
  assert.deepEqual(report.warnings, []);
  assert.ok(report.checks.length > 0);
  assert.deepEqual(report.checks.filter(check => !check.matches), []);
  assert.equal(s.postSplices, null);
  assert.equal(solve({ ...p, pilePostSegmented: true }, s.sections).postSplices, null);
  assert.deepEqual([s.botF, s.botR], [8, -51]);
  assert.deepEqual([s.topF, s.topR, s.lenF, s.lenR].map(Math.round), [1123, 1913, 1115, 1964]);
  const higher = build({ ...p, pedestalHeight: 650 });
  for (const key of ['lenF', 'lenR', 'braceF', 'braceR']) assert.equal(s[key], higher.solution[key]);
  const direct = build({ ...p, pileFoundationType: 'b', embed: 1500 });
  assert.deepEqual(layout.postTies.map(row => row.holeRise), direct.layout.postTies.map(row => row.holeRise));
  for (const [slopeNS, alongSlope, rear] of [[2, 1, 8], [-2, 1, -51], [-2, 0, -51]]) {
    assert.equal(solve({ ...p, slopeNS, alongSlope }, s.sections).botR, rear);
  }
  checkDualPedestals(initial, 200, 8);
  const thicker = build({ ...p, pedestalPlate: '300*200*12.0' });
  close(thicker.solution.lenF, s.lenF - 4);
  close(thicker.solution.lenR, s.lenR - 4);
  checkDualPedestals(thicker, 300, 12);
});

function findPedestalAnchors(groups, thickness) {
  return groups.hw.children.find(mesh => {
    const shank = mesh.geometry?.userData.boltShank;
    return shank?.diameter === 12 && shank.length === thickness + 40;
  });
}

function checkDualPedestals({ model, layout, groups }, width, thickness) {
  model.updateMatrixWorld(true);
  const posts = 2 * layout.frames;
  assert.equal(groups.buried.children.length, posts);
  const plates = groups.hw.children.filter(m => m.name === '柱脚底板');
  const ribs = groups.hw.children.filter(m => m.name === '柱脚加劲肋');
  assert.equal(plates.length, posts);
  assert.equal(ribs.length, 3 * posts);
  const anchors = findPedestalAnchors(groups, thickness);
  assert.equal(anchors.geometry.userData.boltShank.seat, -thickness);
  assert.equal(anchors.count, posts * 4);
  for (const [i, block] of groups.buried.children.entries()) {
    const joint = layout.joints[Math.floor(i / layout.frames)];
    const z = layout.zs[i % layout.frames];
    const top = joint.pedestal.topY + z * layout.ew.sa;
    assert.equal(block.name, '水泥台桩');
    assert.equal(joint.pieces.length, 1);
    assert.equal(joint.pieces[0].buried, false);
    const b = new Box3().setFromObject(block), plate = new Box3().setFromObject(plates[i]);
    close(b.max.y, top * MM);
    close(plate.min.y, b.max.y);
    close(plate.max.y, (joint.pieces[0].bottom + z * layout.ew.sa) * MM);
    assert.deepEqual(b.getSize(new Vector3()).toArray().map(n => Math.round(n / MM)), [780, 500, 500]);
    assert.deepEqual(plate.getSize(new Vector3()).toArray().map(n => Math.round(n / MM)), [width, thickness, 200]);
    const rib = new Box3().setFromObject(ribs[3 * i]);
    close(rib.min.y, plate.max.y);
    const ribSize = rib.getSize(new Vector3());
    close(ribSize.y, 80 * MM);
    close(ribSize.x, 50 * MM);
    close(ribSize.z, 4.75 * MM);
    for (const [k, hole] of joint.pedestal.plateHoles.entries()) {
      const matrix = new Matrix4();
      anchors.getMatrixAt(i * 4 + k, matrix);
      const origin = new Vector3().setFromMatrixPosition(matrix);
      const center = plate.getCenter(new Vector3());
      close(origin.y, plate.max.y);
      close(origin.x - center.x, hole.x * MM);
      close(origin.z - center.z, hole.y * MM);
      assert.deepEqual([Math.abs(hole.x), Math.abs(hole.y), hole.radius], [55, 35, 7]);
    }
  }
}

test('单柱水泥台桩默认使用大底板，与双柱共用加强筋，C180 选小底板时提示干涉', t => {
  const { build } = bracketBuilder(t, undefined, undefined, PRESETS.C);
  const { solution, layout, groups } = build({ pileFoundationType: 'c' });
  const base = layout.joints[0].pedestal;
  assert.equal(solution.botF, 12);
  assert.equal(groups.buried.children.length, layout.frames);
  assert.equal(findPedestalAnchors(groups, base.plateThickness)?.count, 4 * layout.frames);
  assert.equal(base.plateSpec, '300*200*12.0');
  assert.equal(base.wingSpec, '80*50*4.75');
  assert.equal(base.height, 400);
  assert.equal(base.wingsFit, true);

  const narrow = build({ pileFoundationType: 'c', pedestalPlate: '200*200*8.0' });
  close(narrow.solution.lenF, solution.lenF + 4);
  assert.equal(findPedestalAnchors(narrow.groups, 8), undefined);
  assert.ok(narrow.layout.warn.some(message => message.includes('加强筋')));
  assert.ok(narrow.layout.warn.some(message => message.includes('锚栓孔')));

  const smaller = structuredClone(PRESETS.C);
  smaller.layouts[0].members.postF.section = 'C90*50*15*3.0';
  const smallerBase = bracketBuilder(t, undefined, undefined, smaller)
    .build({ pileFoundationType: 'c' }).layout.joints[0].pedestal;
  assert.equal(smallerBase.plateSpec, base.plateSpec);
  assert.deepEqual([smallerBase.plateWidth, smallerBase.plateDepth, smallerBase.plateThickness], [300, 200, 12]);
  assert.equal(smallerBase.plateHoles.length, 4);
});

test('南北坡度下前后灌注桩的实体上下标高覆盖所选坡向', t => {
  const { build, M } = bracketBuilder(t);
  // 柱距 3000、埋深 1800，桩顶、桩底分别外伸 50 mm。
  for (const [slopeNS, alongSlope, rearMin, rearMax] of [
    [-10, 0, -2150, 350], [0, 0, -1850, 50], [10, 0, -2150, 350],
    [-10, 1, -2150, 50], [0, 1, -1850, 50], [10, 1, -1850, 350],
  ]) {
    const { groups, layout, model, solution } = build({ slopeNS, alongSlope, pileFoundationType: 'a' });
    model.updateMatrixWorld(true);
    const piles = groups.buried.children.filter(mesh => mesh.material === M.concrete);
    assert.equal(piles.length, layout.frames * 2);
    for (const mesh of piles) {
      const box = new Box3().setFromObject(mesh);
      const rear = Math.abs(box.getCenter(new Vector3()).x - solution.xr * MM) < 1e-6;
      close(box.min.y, (rear ? rearMin : -1850) * MM);
      close(box.max.y, (rear ? rearMax : 50) * MM);
    }
  }
});
