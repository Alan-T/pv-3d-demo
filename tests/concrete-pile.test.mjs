import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Vector3 } from 'three';
import { createBracket } from '../src/model/bracket.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { FIX, PRESETS } from '../src/config.ts';
import { MM } from '../src/model/geometry/core.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { DrawingLayouts } from '../src/domain/layout-variants.ts';
import { findParameterField } from '../src/domain/parameter-fields.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { getDefaultPileSection, getSectionLibrary, resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';

function bracketBuilder(t, rearSection = 'C220*100*30*4.0', rearPileSection) {
  const { M, modMats, disposeMaterials } = createMaterials(createRuntimeContext(), createSceneController());
  t.after(disposeMaterials);
  const parameters = { ...getPresetParameters(PRESETS.A), cols: 8, embed: 1800 };
  // 两排截面不同，分别验证各自桩径的增量。
  const members = structuredClone(PRESETS.A.layouts[0].members);
  members.postR.section = rearSection;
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
        assert.equal(members['pile' + side].material, members['post' + side].material);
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
    drawing.setSection('pileR', rearPile);
    const { build } = bracketBuilder(t, rearPost, rearPile);
    for (const [pileFoundationType, segmented] of [['a', true], ['b', true], ['b', false], ['c', true], ['d', true]]) {
      const params = { outer: 1, pilePostSegmented: segmented, pileFoundationType };
      drawing.captureParameters(params);
      const { solution, layout } = build(params);
      const hasSplice = segmented && ['a', 'b'].includes(pileFoundationType);
      assert.equal(!!solution.postSplices, hasSplice);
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

test('桩基础下拉框使用字母编码，单立柱和双立柱图纸默认锤入桩', () => {
  assert.deepEqual(findParameterField('pileFoundationType').options, [
    ['a', '水泥灌注桩'], ['b', '锤入桩'], ['c', '水泥台桩'], ['d', '螺旋桩'],
  ]);
  for (const preset of Object.values(PRESETS)) {
    assert.equal(getPresetParameters(preset).pileFoundationType, 'b');
  }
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

  for (const type of ['a', 'c', 'd']) {
    const result = build({ pileFoundationType: type, slopeEW: 5 });
    assert.deepEqual(result.layout.counts, driven.layout.counts);
    for (const key of ['lenF', 'lenR', 'beamLen', 'braceF', 'braceR']) {
      assert.equal(result.solution[key], driven.solution[key]);
    }
    result.model.updateMatrixWorld(true);
    const buried = result.groups.buried.children;
    assert.deepEqual(buried.filter(mesh => mesh.material === M.buried).map(bounds), steel);
    const piles = buried.filter(mesh => mesh.material === M.concrete);
    assert.equal(piles.length, type === 'a' ? steel.length : 0);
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
