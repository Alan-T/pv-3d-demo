import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRESETS } from '../src/config/presets.ts';
import { createLayoutController } from '../src/app/layout-controller.ts';
import { createParameterEditor } from '../src/app/designer-parameters.ts';
import { DrawingLayouts } from '../src/domain/layout-variants.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { findParameterField } from '../src/domain/parameter-fields.ts';
import { getBraceHoops, getScrewBaseKits } from '../src/domain/parameter-rules.ts';
import { DEFAULT_SCREW_SECTIONS, findSection, getSectionLibrary, parseSectionSpec, resolveMemberSections } from '../src/domain/specs/section-spec.ts';

test('仅图纸五配置螺旋桩尺寸，其他图纸初始化时补齐默认值', () => {
  const keys = ['screwLengthF', 'screwLengthR', 'screwInsertF', 'screwInsertR'];
  for (const preset of Object.values(PRESETS)) {
    const parameters = getPresetParameters(preset);
    const screw = preset === PRESETS.E;
    for (const key of keys) assert.equal(Object.hasOwn(preset, key), screw);
    assert.deepEqual(keys.map(key => parameters[key]), screw ? [1700, 1700, 500, 500] : [2000, 2000, 300, 300]);
  }
});

test('首次切换基础使用独立的默认构件与埋深，切回时保留图纸设定', () => {
  const drawing = new DrawingLayouts({ ...PRESETS.E, embed: 1367 });
  drawing.captureParameters({ pileFoundationType: 'b' });
  const { members, accessories } = drawing.active;
  assert.equal(drawing.sharedParameters.embed, 1500);
  assert.deepEqual(members.postF, { section: 'C90*55*20*3.0', material: 'S420GD' });
  assert.deepEqual(members.postTie, { section: 'C59*39*8*1.6', material: 'S420GD' });
  assert.equal(accessories.braceConnector.material, 'Q235B');
  drawing.captureParameters({ pileFoundationType: 'd' });
  assert.equal(drawing.sharedParameters.embed, 1367);
  assert.deepEqual(members, PRESETS.E.layouts[0].members);

  const standard = new DrawingLayouts(PRESETS.A);
  standard.captureParameters({ pileFoundationType: 'd' });
  const [first, second] = standard.layouts;
  const { postF, pileF, postTie } = resolveMemberSections(first.members);
  assert.deepEqual({ post: postF, pile: pileF, postTie }, DEFAULT_SCREW_SECTIONS);
  standard.setSection('postF', 'φ76*2.5');
  standard.setMaterialGrade('postTie', 'Q420');
  assert.deepEqual(second.members.postF, { section: 'φ60*2.0', material: 'S420GD' });
  assert.deepEqual(second.members.pileF, { section: 'φ76*2.5', material: 'S350GD' });
  assert.deepEqual(second.members.postTie, { section: 'M10', material: 'Q235B' });
});

test('拉杆和小件按缺失字段补值，保留排布指定的截面、材质和空材质', () => {
  const preset = structuredClone(PRESETS.E);
  const { members, accessories } = preset.layouts[0];
  members.braceTie = { section: 'C60*40*10*1.8' };
  members.beamTie = { material: '' };
  delete accessories.hingeConnector;
  delete accessories.pedestalPlate;
  accessories.pedestalWing.material = 'S450GD';
  accessories.pileBlade.material = '';
  const layout = new DrawingLayouts(preset).active;
  assert.deepEqual(layout.members.braceTie, { section: 'C60*40*10*1.8', material: 'S420GD' });
  assert.deepEqual(layout.members.beamTie, { section: 'M10', material: '' });
  assert.equal(layout.accessories.hingeConnector.material, 'Q355B');
  assert.equal(layout.accessories.pedestalPlate.material, 'Q235B');
  assert.equal(layout.accessories.pedestalWing.material, 'S450GD');
  assert.equal(layout.accessories.pileBlade.material, '');
});

test('图纸五的圆管柱、螺旋桩、抱箍和圆钢拉杆使用独立规格库', () => {
  const drawing = new DrawingLayouts(PRESETS.E);
  const { members, accessories } = drawing.active;
  assert.deepEqual(members, PRESETS.E.layouts[0].members);
  assert.deepEqual(accessories, PRESETS.E.layouts[0].accessories);
  assert.deepEqual(drawing.getModelParameters(), getPresetParameters(PRESETS.E));
  const sections = resolveMemberSections(members);
  assert.deepEqual(sections.postF, { type: 'tube', name: 'φ60*2.0', d: 60, f: 60, t: 2, l: 0 });
  assert.deepEqual(sections.pileR, { type: 'tube', name: 'φ76*2.5', d: 76, f: 76, t: 2.5, l: 0 });
  assert.deepEqual(members.postTie, { section: 'M10', material: 'Q235B' });
  assert.deepEqual(sections.postTie, { type: 'roundBar', name: 'M10', d: 10 });
  assert.deepEqual(getSectionLibrary('postTie', true), [sections.postTie]);
  assert.equal(findSection('postF', 'Φ60×2.0', true).name, sections.postF.name);
  for (const key of ['postF', 'pileR', 'postTie', 'beam', 'purlinTie']) {
    assert.ok(getSectionLibrary(key).every(item => item.type === 'C' || item.type === 'L'));
  }
  for (const name of ['φ60*0', 'Φ60*30', 'Φ76*3.0*10']) assert.throws(() => parseSectionSpec(name));
  assert.deepEqual(getBraceHoops(members).map(hoop => hoop.spec), ['Φ60*3.0*40*185']);
  assert.deepEqual(getScrewBaseKits(members), [{ label: '前后共用', spec: 'Φ60*Φ76*3.0*25' }]);
  drawing.setMaterialGrade('pileR', 'S550GD');
  drawing.setSection('postR', 'Φ76*2.5');
  assert.deepEqual(members.pileR, { section: 'φ89*3.0', material: 'S550GD' });
  assert.deepEqual(getScrewBaseKits(members), [{ label: '前后共用', spec: 'Φ76*Φ89*3.0*25' }]);
  assert.deepEqual(getBraceHoops(members).map(hoop => hoop.spec), ['Φ76*4.0*50*211']);
  assert.deepEqual(getBraceHoops(members).map(hoop => hoop.tieConnector), ['L75*50*5.0*50']);
  assert.ok(!Object.hasOwn(accessories, 'braceConnector'));
  assert.equal(accessories.hoopA.section, 'AΦ76*4.0*50*211');
  assert.equal(accessories.hoopB.section, 'BΦ76*4.0*50*211');
  drawing.setSection('postF', 'C90*55*20*3.0');
  drawing.setSection('pileF', 'C99*49*8*2.3');
  drawing.setSection('postTie', 'L35*35*1.6');
  assert.deepEqual([members.postF.section, members.pileF.section, members.postTie.section], ['φ76*2.5', 'φ89*3.0', 'M10']);
});

test('前后圆管柱和前后螺旋桩各自双向联动，只同步编辑的字段并保留独立记录', () => {
  const preset = structuredClone(PRESETS.E);
  const saved = preset.layouts[0].members;
  saved.postR = { section: 'φ76*2.5', material: 'Q420' };
  saved.pileR = { section: 'φ89*3.0', material: 'S550GD' };
  const drawing = new DrawingLayouts(preset);
  const { members, accessories } = drawing.active;
  assert.deepEqual(members, saved);
  assert.notEqual(members.postF, members.postR);
  assert.notEqual(members.pileF, members.pileR);
  assert.equal(accessories.hoopA.section, 'AΦ60*3.0*40*185 / AΦ76*4.0*50*211');
  assert.equal(accessories.hoopB.section, 'BΦ60*3.0*40*185 / BΦ76*4.0*50*211');
  assert.equal(accessories.pileSeal.section, 'Φ60*Φ76*3.0*25 / Φ76*Φ89*3.0*25');
  drawing.setMaterialGrade('postR', ' S450GD ');
  assert.equal(members.postF.material, 'S450GD');
  assert.equal(members.postF.section, 'φ60*2.0');
  assert.equal(members.postR.section, 'φ76*2.5');
  drawing.setSection('postF', 'φ76*2.5');
  assert.deepEqual(members.postR, members.postF);
  assert.equal(members.pileF.material, 'S350GD');
  assert.equal(members.pileR.material, 'S550GD');
  drawing.setSection('postR', 'φ60*2.0');
  assert.equal(members.postF.section, 'φ60*2.0');
  assert.equal(members.pileF.section, 'φ76*2.5');
  assert.equal(members.pileR.section, 'φ76*2.5');
  drawing.setMaterialGrade('postF', 'Q420');
  assert.equal(members.postR.material, 'Q420');
  drawing.setSection('pileF', 'φ89*3.0');
  assert.equal(members.pileR.section, 'φ89*3.0');
  assert.equal(members.pileR.material, 'S550GD');
  drawing.setMaterialGrade('pileF', 'Q355B');
  assert.equal(members.pileR.material, 'Q355B');
  drawing.setSection('pileR', 'φ76*2.5');
  drawing.setMaterialGrade('pileR', 'S350GD');
  assert.deepEqual(members.pileF, { section: 'φ76*2.5', material: 'S350GD' });
  assert.deepEqual(members.pileR, members.pileF);
  assert.deepEqual(members.postF, { section: 'φ60*2.0', material: 'Q420' });
  assert.deepEqual(members.postR, members.postF);
  assert.notEqual(members.postF, members.postR);
  assert.notEqual(members.pileF, members.pileR);
});

test('单柱编辑螺旋桩后恢复双柱，两侧同步且不影响其他排布', () => {
  const drawing = new DrawingLayouts(PRESETS.E);
  drawing.captureParameters({ singlePost: true });
  drawing.add();
  drawing.setSection('postF', 'φ76*2.5');
  drawing.setMaterialGrade('postF', 'Q420');
  drawing.setMaterialGrade('pileF', 'S450GD');
  assert.ok(!drawing.active.members.postR && !drawing.active.members.pileR);
  drawing.captureParameters({ singlePost: false });
  const { postF, postR, pileF, pileR } = drawing.active.members;
  assert.deepEqual(postR, { section: 'φ76*2.5', material: 'Q420' });
  assert.deepEqual(postR, postF);
  assert.deepEqual(pileR, { section: 'φ89*3.0', material: 'S450GD' });
  assert.deepEqual(pileR, pileF);
  drawing.select('1');
  assert.deepEqual(drawing.active.members, PRESETS.E.layouts[0].members);
});

test('加载旧排布时按圆管柱径更新两片抱箍的规格，保留各自材质', () => {
  for (const [post, pile, before, after] of [
    ['φ60*2.0', 'φ76*2.5', 'Φ60*2.75*40*185', 'Φ60*3.0*40*185'],
    ['φ76*2.5', 'φ89*3.0', 'Φ76*3.0*40*185', 'Φ76*4.0*50*211'],
  ]) {
    const preset = structuredClone(PRESETS.E);
    const { members, accessories } = preset.layouts[0];
    members.postF.section = members.postR.section = post;
    members.pileF.section = members.pileR.section = pile;
    accessories.hoopA = { section: 'A' + before, material: 'Q355B' };
    accessories.hoopB = { section: 'B' + before, material: 'S350GD' };
    const { hoopA, hoopB } = new DrawingLayouts(preset).active.accessories;
    assert.deepEqual(hoopA, { section: 'A' + after, material: 'Q355B' });
    assert.deepEqual(hoopB, { section: 'B' + after, material: 'S350GD' });
  }
});

test('抱箍 A、B 按排布分别存取材质，旧排布的共用材质分别初始化', () => {
  const preset = structuredClone(PRESETS.E);
  const { accessories } = preset.layouts[0];
  assert.deepEqual(accessories.hoopA, { section: 'AΦ60*3.0*40*185', material: 'Q235B' });
  assert.deepEqual(accessories.hoopB, { section: 'BΦ60*3.0*40*185', material: 'Q235B' });
  delete accessories.hoopA;
  delete accessories.hoopB;
  accessories.braceConnector = { section: 'Φ60*2.75*40*185', material: 'S350GD' };
  const drawing = new DrawingLayouts(preset);
  const grades = ({ hoopA, hoopB }) => [hoopA.material, hoopB.material];
  assert.deepEqual(grades(drawing.active.accessories), ['S350GD', 'S350GD']);
  drawing.setMaterialGrade('hoopA', 'Q355B');
  drawing.add();
  drawing.setMaterialGrade('hoopB', 'Q420');
  drawing.setSection('postR', 'φ76*2.5');
  const restored = new DrawingLayouts({ ...preset, layouts: structuredClone(drawing.layouts) });
  assert.deepEqual(grades(restored.active.accessories), ['Q355B', 'S350GD']);
  restored.select('2');
  assert.deepEqual(grades(restored.active.accessories), ['Q355B', 'Q420']);
  assert.equal(restored.active.accessories.hoopB.section, 'BΦ76*4.0*50*211');
  restored.captureParameters({ singlePost: true });
  assert.equal(restored.active.accessories.hoopB.section, 'BΦ76*4.0*50*211');
  assert.deepEqual(grades(restored.active.accessories), ['Q355B', 'Q420']);
});

test('铰链连接器按柱径更新规格，材质随排布保存，切换基础不与抱箍混用', () => {
  const drawing = new DrawingLayouts(PRESETS.E);
  const hinge = () => drawing.active.accessories.hingeConnector;
  const small = '100*86*68*3.0', large = '100*86*84*3.0';
  assert.deepEqual(hinge(), { section: small, material: 'Q355B' });
  assert.equal(drawing.setMaterialGrade('hingeConnector', 'Q420'), 'Q420');
  assert.equal(drawing.active.accessories.hoopA.material, 'Q235B');
  assert.equal(drawing.active.accessories.hoopB.material, 'Q235B');
  drawing.setSection('postR', 'φ76*2.5');
  assert.deepEqual(hinge(), { section: large, material: 'Q420' });
  const saved = { ...PRESETS.E, layouts: [structuredClone(drawing.active)] };
  assert.deepEqual(new DrawingLayouts(saved).active.accessories.hingeConnector, hinge());
  drawing.add();
  drawing.setSection('postF', 'φ60*2.0');
  drawing.setMaterialGrade('hingeConnector', 'Q235B');
  assert.deepEqual(hinge(), { section: small, material: 'Q235B' });
  drawing.captureParameters({ pileFoundationType: 'b' });
  assert.ok(drawing.layouts.every(layout => !Object.hasOwn(layout.accessories, 'hingeConnector')));
  drawing.captureParameters({ pileFoundationType: 'd' });
  assert.deepEqual(hinge(), { section: small, material: 'Q235B' });
  drawing.select('1');
  drawing.captureParameters({ singlePost: true });
  assert.deepEqual(hinge(), { section: large, material: 'Q420' });
  drawing.reset();
  assert.deepEqual(hinge(), { section: small, material: 'Q355B' });
});

test('立柱拉杆连接件按柱径匹配规格，材质按排布独立保存', () => {
  const drawing = new DrawingLayouts(PRESETS.E);
  const connector = () => drawing.active.accessories.postTieConnector;
  const small = 'L63*40*4*50', large = 'L75*50*5.0*50';
  assert.deepEqual(connector(), { section: small, material: 'Q235B' });
  drawing.setMaterialGrade('postTieConnector', 'Q355B');
  assert.equal(drawing.active.members.postTie.material, 'Q235B');
  assert.equal(drawing.active.accessories.hoopA.material, 'Q235B');
  drawing.captureParameters({ postTieEnabled: false });
  drawing.setSection('postR', 'φ76*2.5');
  drawing.captureParameters({ postTieEnabled: true });
  assert.deepEqual(connector(), { section: large, material: 'Q355B' });
  drawing.add();
  drawing.setMaterialGrade('postTieConnector', 'S350GD');
  drawing.setSection('postF', 'φ60*2.0');
  drawing.captureParameters({ pileFoundationType: 'b' });
  assert.equal(connector(), undefined);
  drawing.captureParameters({ pileFoundationType: 'd' });
  assert.deepEqual(connector(), { section: small, material: 'S350GD' });
  const restored = new DrawingLayouts({ ...PRESETS.E, layouts: structuredClone(drawing.layouts) });
  assert.deepEqual(restored.active.accessories.postTieConnector, { section: large, material: 'Q355B' });
  restored.select('2');
  assert.deepEqual(restored.active.accessories.postTieConnector, connector());
  drawing.reset();
  assert.deepEqual(connector(), { section: small, material: 'Q235B' });
});

test('旧排布两根 Φ89 桩的柱径不同时，按前后柱径重新匹配两种垫圈', () => {
  const preset = structuredClone(PRESETS.E);
  const { members, accessories } = preset.layouts[0];
  members.postR.section = 'φ76*2.5';
  members.pileF.section = members.pileR.section = 'φ89*3.0';
  accessories.pileSeal = { section: 'Φ60*Φ89*3.0*25', material: 'EPDM' };

  const drawing = new DrawingLayouts(preset);
  const specs = ['Φ60*Φ89*3.0*25', 'Φ76*Φ89*3.0*25'];
  assert.deepEqual(getScrewBaseKits(drawing.active.members).map(kit => kit.spec), specs);
  assert.deepEqual(drawing.active.accessories.pileSeal, { section: specs.join(' / '), material: 'EPDM' });
  drawing.captureParameters({ singlePost: true });
  assert.equal(drawing.active.accessories.pileSeal.section, specs[0]);
  drawing.captureParameters({ singlePost: false });
  assert.equal(drawing.active.accessories.pileSeal.section, specs.join(' / '));
});

test('Φ76 柱配 Φ76 桩时清空垫圈规格，改回 Φ89 桩后恢复匹配', () => {
  const drawing = new DrawingLayouts(PRESETS.E);
  drawing.setSection('postF', 'φ76*2.5');
  drawing.setSection('pileF', 'φ76*2.5');
  assert.equal(drawing.active.accessories.pileSeal.section, '');
  drawing.setSection('pileR', 'φ89*3.0');
  assert.deepEqual(drawing.active.accessories.pileSeal, { section: 'Φ76*Φ89*3.0*25', material: 'EPDM' });
});

test('Φ60 柱手选 Φ89 桩后自动匹配垫圈，叶片和加强板分别保存材质', () => {
  const drawing = new DrawingLayouts(PRESETS.E);
  const { pileSeal, pileBlade, pilePad } = drawing.active.accessories;
  assert.deepEqual(pileSeal, { section: 'Φ60*Φ76*3.0*25', material: 'EPDM' });
  assert.deepEqual(pileBlade, { section: 'Φ250*80*5.0', material: 'Q235B' });
  assert.deepEqual(pilePad, { section: '50*50*3.0', material: 'Q235B' });
  assert.equal(drawing.setMaterialGrade('pileSeal', 'Q355B'), 'EPDM');
  drawing.setMaterialGrade('pileBlade', 'Q355B');
  assert.equal(pilePad.material, 'Q235B');
  drawing.add();
  drawing.setMaterialGrade('pilePad', 'S350GD');
  drawing.setSection('pileR', 'φ89*3.0');
  const large = { section: 'Φ60*Φ89*3.0*25', material: 'EPDM' };
  assert.deepEqual(drawing.active.accessories.pileSeal, large);
  drawing.captureParameters({ pileFoundationType: 'b' });
  for (const { accessories } of drawing.layouts) {
    for (const key of ['pileSeal', 'pileBlade', 'pilePad']) assert.ok(!Object.hasOwn(accessories, key));
  }
  drawing.captureParameters({ pileFoundationType: 'd' });
  const restored = new DrawingLayouts({ ...PRESETS.E, layouts: structuredClone(drawing.layouts) });
  const grades = ({ pileBlade, pilePad }) => [pileBlade.material, pilePad.material];
  assert.deepEqual(grades(restored.active.accessories), ['Q355B', 'Q235B']);
  restored.select('2');
  assert.deepEqual(grades(restored.active.accessories), ['Q355B', 'S350GD']);
  assert.deepEqual(restored.active.accessories.pileSeal, large);
  restored.captureParameters({ singlePost: true });
  assert.deepEqual(restored.active.accessories.pileSeal, large);
  drawing.reset();
  assert.deepEqual(grades(drawing.active.accessories), ['Q235B', 'Q235B']);
});

test('螺旋桩长度和插入深度按图纸共享，单柱只编辑前侧，切换基础各自保留埋深', () => {
  const parameters = getPresetParameters(PRESETS.A);
  const context = { parameters, state: { preset: 'A' } };
  const controller = createLayoutController(context, { closeEdit() {}, rebuild() {}, publish() {} });
  const editor = createParameterEditor(context, { ...controller, scheduleBuild: controller.syncParameters });
  const { changeParameter, changeSection } = editor;
  const fields = ['screwLengthF', 'screwLengthR', 'screwInsertF', 'screwInsertR'];
  const dimensions = () => fields.map(key => parameters[key]);
  const visible = () => fields.filter(key => findParameterField(key).when(parameters));
  changeParameter('embed', '1800');
  assert.equal(findParameterField('embed').when(parameters), false);
  assert.deepEqual(visible(), []);
  assert.equal(changeParameter('screwLengthF', '1900'), 2000);
  changeParameter('pileFoundationType', 'd');
  assert.equal(findParameterField('embed').when(parameters), true);
  assert.deepEqual(controller.currentDrawing().active.accessories.hingeConnector,
    { section: '100*86*68*3.0', material: 'Q355B' });
  assert.deepEqual(controller.currentDrawing().active.accessories.pileSeal,
    { section: 'Φ60*Φ76*3.0*25', material: 'EPDM' });
  assert.deepEqual(visible(), fields);
  assert.equal(parameters.embed, 2000);
  assert.deepEqual(dimensions(), [2000, 2000, 300, 300]);
  assert.equal(changeSection('postF', 'Φ76 x 2.5'), 'φ76*2.5');
  assert.equal(controller.currentSections().pileF.d, 89);
  changeParameter('embed', '1550');
  changeParameter('screwLengthF', '1700');
  changeParameter('screwInsertR', '477');
  assert.equal(changeParameter('screwInsertR', '0'), 477);
  assert.equal(changeParameter('screwInsertR', '2222'), 477);
  assert.equal(changeParameter('screwLengthF', '100'), 1700);
  controller.selectLayout('2');
  assert.deepEqual(dimensions(), [1700, 2000, 300, 477]);
  assert.equal(controller.currentSections().postF.d, 60);
  controller.applyProjectConditions('DDP', undefined, 111);
  assert.deepEqual(visible(), ['screwLengthF', 'screwInsertF']);
  assert.equal(changeParameter('screwInsertR', '550'), 477);
  assert.equal(changeParameter('screwInsertF', '500'), 500);
  changeParameter('pileFoundationType', 'c');
  assert.equal(parameters.embed, 0);
  changeParameter('pileFoundationType', 'b');
  assert.equal(parameters.embed, 1800);
  changeParameter('pileFoundationType', 'd');
  assert.equal(parameters.embed, 1550);
  controller.applyPreset('E');
  assert.equal(parameters.embed, 1500);
  assert.deepEqual(dimensions(), [1700, 1700, 500, 500]);
  controller.applyPreset('A');
  assert.deepEqual(dimensions(), [1700, 2000, 500, 477]);
  controller.resetPreset();
  assert.deepEqual(parameters, getPresetParameters(PRESETS.A));
});

test('排布复制和单柱切换时，圆管与 C 型构件独立保留前后侧规格、材质', () => {
  const drawing = new DrawingLayouts(PRESETS.B);
  drawing.setMaterialGrade('postR', 'Q420');
  drawing.setSection('postTie', 'L35*35*1.6');
  drawing.setMaterialGrade('postTie', 'S550GD');
  drawing.setMaterialGrade('braceConnector', 'S450GD');
  const original = structuredClone(drawing.active.members);
  drawing.captureParameters({ pileFoundationType: 'd' });
  drawing.setSection('postR', 'φ76*2.5');
  drawing.setMaterialGrade('pileR', 'S450GD');
  drawing.setMaterialGrade('postTie', 'Q420');
  drawing.setMaterialGrade('hoopA', 'S350GD');
  drawing.setMaterialGrade('hoopB', 'Q355B');
  const tubes = structuredClone(drawing.active.members);
  drawing.captureParameters({ singlePost: true });
  drawing.add();
  drawing.captureParameters({ pileFoundationType: 'a' });
  assert.ok(!Object.hasOwn(drawing.active.members, 'postR'));
  drawing.captureParameters({ singlePost: false });
  assert.deepEqual(drawing.active.members, original);
  assert.equal(drawing.active.accessories.braceConnector.material, 'S450GD');
  assert.ok(!Object.hasOwn(drawing.active.accessories, 'hoopA'));
  assert.ok(!Object.hasOwn(drawing.active.accessories, 'hoopB'));
  drawing.setMaterialGrade('postR', 'S350GD');
  drawing.setSection('postF', 'φ60*2.0');
  assert.equal(drawing.active.members.postF.section, original.postF.section);
  drawing.select('1');
  assert.deepEqual(drawing.active.members, original);
  drawing.captureParameters({ pileFoundationType: 'd' });
  assert.deepEqual(drawing.active.members, tubes);
  assert.equal(drawing.active.accessories.hoopA.material, 'S350GD');
  assert.equal(drawing.active.accessories.hoopB.material, 'Q355B');
  drawing.select('3');
  assert.deepEqual(drawing.active.members, tubes);
  assert.equal(drawing.active.accessories.hoopA.material, 'S350GD');
  assert.equal(drawing.active.accessories.hoopB.material, 'Q355B');
  drawing.setMaterialGrade('pileR', 'S350GD');
  drawing.select('1');
  assert.deepEqual(drawing.active.members, tubes);
  drawing.select('2');
  assert.equal(drawing.active.members.postR.section, 'φ60*2.0');
});

test('旧图纸选中螺旋桩时自动补入圆管规格并保留原 C 型构件', () => {
  const legacy = structuredClone(PRESETS.C);
  legacy.pileFoundationType = 'd';
  const drawing = new DrawingLayouts(legacy);
  assert.equal(drawing.getModelParameters().screwLengthF, 2000);
  assert.equal(drawing.getModelParameters().screwInsertF, 300);
  assert.equal(resolveMemberSections(drawing.active.members).postF.type, 'tube');
  drawing.captureParameters({ pileFoundationType: 'b' });
  assert.deepEqual(drawing.active.members, PRESETS.C.layouts[0].members);
});
