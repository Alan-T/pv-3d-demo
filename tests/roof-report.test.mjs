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

function fixture(t, id, changes, memberSections = {}, preset = PRESETS[id]) {
  const drawing = new DrawingLayouts(preset);
  for (const [key, section] of Object.entries(memberSections)) drawing.setSection(key, section);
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

test('图纸五按螺旋桩图纸下料，斜撑抱箍和立柱拉杆套件分别统计', t => {
  const { p, left, report, rows } = fixture(t, 'E', { cols: 14, roofType: 0, slopeNS: 8.75 });
  assert.deepEqual(report.warnings, []);
  assert.ok(report.checks.length && report.checks.every(item => item.delta === 0));
  assert.equal(rows.get('前立柱'), 'φ60*2.0 · 1181 mm × 5');
  assert.equal(rows.get('后立柱'), 'φ60*2.0 · 1922 mm × 5');
  assert.equal(rows.get('前螺旋桩'), 'φ76*2.5 · 1700 mm × 5（插入 500 mm）');
  assert.equal(rows.get('后螺旋桩'), rows.get('前螺旋桩'));
  assert.equal(rows.get('立柱连接螺旋桩套件'), '10 套');
  assert.equal(rows.get('桩口 EPDM 橡胶垫圈'), 'Φ60*Φ76*3.0*25 × 10 件');
  assert.equal(rows.get('螺旋桩叶片'), 'Φ250*80*5.0 × 20 片');
  assert.equal(rows.get('对穿孔加强板'), '50*50*3.0 × 20 块');
  assert.equal(rows.get('桩口 M12 五金'), '螺母 40 件，平垫 20 件，弹垫 10 件');
  for (const half of ['A', 'B']) {
    assert.equal(rows.get(`斜撑抱箍 ${half}`), `${half}Φ60*3.0*40*185 × 10 件`);
    assert.equal(rows.get(`立柱拉杆抱箍 ${half}`), `${half}Φ60*3.0*40*185 × 16 件`);
  }
  assert.equal(rows.get('立柱拉杆连接件'), 'L63*40*4*50 × 16 件');
  assert.equal(rows.get('立柱拉杆紧固件'), 'M10 大平垫、弹垫、螺母各 32 件');
  assert.equal(rows.get('抱箍配套五金'), 'M12 平垫 104 件，弹垫、螺母各 52 件');
  assert.equal(rows.get('其中抱箍 M12×45'), '52 套（斜撑 20，拉杆 32）');
  assert.equal(rows.get('其中桩口顶紧 M12×30'), '30 套');
  assert.equal(rows.get('其中桩柱对穿 M12×120'), '10 套');
  assert.equal(rows.get('其中柱顶铰接 M12×100'), '10 套');
  assert.equal(rows.get('铰链连接器梁侧螺栓'), 'M10×30 内六角 × 20 套');
  assert.equal(rows.get('铰链连接器 M10 五金'), '大平垫 40 件，弹垫、螺母各 20 件');
  assert.equal(rows.get('铰链连接器 M12 五金'), '平垫 20 件，弹垫、螺母各 10 件');
  assert.equal(left.layout.counts.m10, 20);
  assert.equal(left.layout.counts.m16, 0);
  assert.ok(!rows.has('斜撑连接板'));
  assert.deepEqual(left.layout.cuts.segments.map(piece => piece.length), [8450, 7782]);
  const { specs } = buildJointSpecs(p, left.solution, left.layout);
  for (const [key, label] of [['screw', 'M12×120'], ['top', 'M10×30'], ['foot', 'M12×45'], ['postTie', 'L63*40*4*50']]) {
    assert.equal(specs[key].length, 2);
    for (const spec of specs[key]) {
      assert.ok(spec.clip.size > 0);
      assert.ok(spec.leaders.some(leader => leader[3].includes(label)));
    }
  }
});

test('单独增大螺旋桩截面时，前后桩口套件一同更新，圆管柱规格不变', t => {
  const { p, left, rows } = fixture(t, 'E', { cols: 14, roofType: 0 }, { pileR: 'φ89*3.0' });
  const { specs } = buildJointSpecs(p, left.solution, left.layout);
  assert.deepEqual(left.solution.screwPiles.map(pile => pile.baseKit.seal.spec), ['Φ60*Φ89*3.0*25', 'Φ60*Φ89*3.0*25']);
  assert.equal(rows.get('立柱连接螺旋桩套件'), '10 套');
  assert.equal(rows.get('桩口 EPDM 橡胶垫圈'), 'Φ60*Φ89*3.0*25 × 10 件');
  assert.equal(rows.get('铰链连接器'), '100*86*68*3.0 × 10 件');
  assert.equal(specs.screw.length, 2);
  for (const spec of specs.screw) {
    for (const text of ['立柱 φ60*2.0', '螺旋桩 φ89*3.0', 'Φ60*Φ89*3.0*25', '50*50*3.0 ×2']) {
      assert.ok(spec.leaders.some(item => item[3].includes(text)), text);
    }
  }
});

test('增大圆管柱截面时，前后柱共用大规格铰链和抱箍，节点标注与汇总件数匹配', t => {
  const { p, left, rows, report } = fixture(t, 'E', { cols: 14, roofType: 0 }, { postR: 'φ76*2.5' });
  const { specs } = buildJointSpecs(p, left.solution, left.layout);
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(left.solution.screwPiles.map(pile => pile.hinge.spec), ['100*86*84*3.0', '100*86*84*3.0']);
  assert.equal(rows.get('立柱连接螺旋桩套件'), '10 套');
  assert.equal(rows.get('桩口 EPDM 橡胶垫圈'), 'Φ76*Φ89*3.0*25 × 10 件');
  assert.equal(specs.screw.length, 2);
  for (const spec of specs.screw) {
    assert.ok(spec.leaders.some(item => item[3].includes('Φ76*Φ89*3.0*25')));
  }
  assert.equal(rows.get('铰链连接器'), '100*86*84*3.0 × 10 件');
  for (const half of ['A', 'B']) {
    assert.equal(rows.get(`斜撑抱箍 ${half}`), `${half}Φ76*4.0*50*211 × 10 件`);
    assert.equal(rows.get(`立柱拉杆抱箍 ${half}`), `${half}Φ76*4.0*50*211 × 16 件`);
  }
  assert.ok(!rows.has('其中柱顶铰接 M12×100'));
  assert.equal(rows.get('其中柱顶铰接 M12×110'), '10 套');
  assert.equal(rows.get('铰链连接器梁侧螺栓'), 'M10×30 外六角 × 20 套');
  assert.equal(rows.get('立柱拉杆连接件'), 'L75*50*5.0*50 × 16 件');
  assert.equal(specs.top.length, 2);
  for (const spec of specs.top) {
    for (const text of ['M10×30 外六角', 'M12×110', '铰链连接器 100*86*84*3.0']) {
      assert.ok(spec.leaders.some(item => item[3].includes(text)), text);
    }
  }
});

test('前后同为 Φ89 桩时按实际柱径分别统计和标注垫圈', t => {
  const preset = structuredClone(PRESETS.E);
  const { members } = preset.layouts[0];
  members.postR.section = 'φ76*2.5';
  members.pileF.section = members.pileR.section = 'φ89*3.0';
  const { p, left, rows } = fixture(t, 'E', { cols: 14, roofType: 0 }, {}, preset);
  assert.equal(rows.get('桩口 EPDM 橡胶垫圈'), 'Φ60*Φ89*3.0*25 × 5 件；Φ76*Φ89*3.0*25 × 5 件');
  const { specs } = buildJointSpecs(p, left.solution, left.layout);
  assert.equal(specs.screw.length, 2);
  assert.ok(specs.screw[0].leaders.some(item => item[3].includes('Φ60*Φ89*3.0*25')));
  assert.ok(specs.screw[1].leaders.some(item => item[3].includes('Φ76*Φ89*3.0*25')));
});

test('Φ76 柱配 Φ76 桩时保留内径告警，节点和报表均不列垫圈', t => {
  const { p, left, rows, report } = fixture(t, 'E', { roofType: 0 }, { postF: 'φ76*2.5', pileF: 'φ76*2.5' });
  assert.ok(report.warnings.some(message => message.includes('螺旋桩内径不足')));
  assert.ok(!rows.has('桩口 EPDM 橡胶垫圈'));
  const { specs } = buildJointSpecs(p, left.solution, left.layout);
  assert.equal(specs.screw.length, 2);
  assert.ok(specs.screw.every(spec => !spec.leaders.some(item => item[3].includes('橡胶垫圈'))));
});

test('人字顶螺旋桩沿地面平移，桩长与插入深度各自按前后排设置，坡差只加到圆管柱', t => {
  const { left, right, rows } = fixture(t, 'E', {
    innerPostSpacing: 2600, screwLengthF: 1750, screwInsertR: 450, postTieEnabled: false,
  });
  for (const side of [left, right]) {
    for (const pile of side.solution.screwPiles) {
      assert.equal(pile.top - pile.bottom, pile.rear ? 1700 : 1750);
      assert.equal(pile.ground - pile.bottom, 1500);
      assert.equal(pile.top - pile.postBottom, pile.rear ? 450 : 500);
    }
  }
  assert.equal(Math.round(right.solution.lenF - left.solution.lenF), 350);
  assert.equal(Math.round(right.solution.lenR - left.solution.lenR), 130);
  assert.equal(rows.get('左外螺旋桩'), rows.get('右外螺旋桩'));
  assert.equal(rows.get('立柱连接螺旋桩套件'), `${left.layout.frames * 4} 套`);
  assert.equal(rows.get('螺旋桩叶片'), `Φ250*80*5.0 × ${left.layout.frames * 8} 片`);
  assert.ok(!rows.has('立柱拉杆抱箍 A') && !rows.has('立柱拉杆抱箍 B'));
  assert.equal(rows.get('其中桩口顶紧 M12×30'), `${left.layout.frames * 4 * 3} 套`);
});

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
