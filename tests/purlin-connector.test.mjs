import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { PURLIN_CONNECTOR_SPECS } from '../src/config/catalogs.ts';
import { PRESETS } from '../src/config/presets.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { calculateSpliceMounts } from '../src/domain/purlin-joints.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';
import { createReport } from '../src/domain/report.ts';
import { layoutEW, solve } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { getPurlinConnectorSpec } from '../src/domain/specs/purlin-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { createBracket } from '../src/model/bracket.ts';
import { createPurlinConnectorGeometry } from '../src/model/geometry/purlin-connector-geometry.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { PurlinPart } from '../src/model/parts/purlin.ts';
import { PurlinConnectorPart } from '../src/model/parts/purlin-connector.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';

test('按用户选择的完整规格读取，未知名称不回退', () => {
  for (const name of ['U128*53*3.0*240', 'U128*45*3.0*240', 'U118*45*3.0*240',
    'U108*55*3.0*240', 'U108*45*3.0*240', 'U98*55*3.0*220', 'U98*45*3.0*220', 'U88*55*3.0*220']) {
    assert.equal(getPurlinConnectorSpec(name).name, name);
  }
  assert.equal(getPurlinConnectorSpec('U108*55*3.0*220'), null);
});

test('库中每种檩条连接件均按长度取孔位，按翼缘宽度取孔偏距', () => {
  const web = { 220: [-80, -30, 30, 80], 240: [-85, -35, 35, 85] };
  const flange = { 220: [-55, 55], 240: [-60, 60] };
  const offsets = { 45: 23, 53: 30, 55: 30 };
  for (const name of PURLIN_CONNECTOR_SPECS) {
    const [, width, , length] = name.split('*');
    const spec = getPurlinConnectorSpec(name);
    assert.deepEqual(spec.webHoles, web[length], name);
    assert.deepEqual(spec.flangeHoles, flange[length], name);
    assert.equal(spec.flangeHoleOffset, offsets[width], name);
    assert.deepEqual([spec.slotWidth, spec.slotLength], [14, 25], name);
  }
});

test('新规格入库后可组合已有孔位，缺少长度或翼缘宽度配置时指出具体尺寸', t => {
  const added = ['U138*53*3.0*220', 'U138*45*3.0*260', 'U138*65*3.0*240'];
  for (const name of added) assert.equal(getPurlinConnectorSpec(name), null);
  const start = PURLIN_CONNECTOR_SPECS.length;
  PURLIN_CONNECTOR_SPECS.push(...added);
  t.after(() => PURLIN_CONNECTOR_SPECS.splice(start, added.length));

  const spec = getPurlinConnectorSpec(added[0]);
  assert.deepEqual(spec.webHoles, [-80, -30, 30, 80]);
  assert.deepEqual(spec.flangeHoles, [-55, 55]);
  assert.equal(spec.flangeHoleOffset, 30);
  assert.throws(() => getPurlinConnectorSpec(added[1]), /U138\*45\*3\.0\*260.*长度 260 mm.*孔位/);
  assert.throws(() => getPurlinConnectorSpec(added[2]), /U138\*65\*3\.0\*240.*翼缘宽度 65 mm.*孔偏距/);
});

test('结果按实际接头与檩条截面的净空报一次干涉，换成合适的连接件后清除', t => {
  const context = createRuntimeContext();
  const { M, modMats, disposeMaterials } = createMaterials(context, createSceneController());
  t.after(() => {
    context.disposables.forEach(resource => resource.dispose());
    disposeMaterials();
  });
  const drawing = PRESETS.A;
  const sections = resolveMemberSections(drawing.layouts[0].members);
  const partOptions = createPartOptions({
    sections, materials: M, connections: { plates: braceConnectorPlates },
    geometry: { modMats }, track: context.track,
  });
  function connectorWarnings(purlinConnector, cols) {
    const parameters = { ...getPresetParameters(drawing), purlinConnector, cols };
    const { solution, layout } = createBracket(parameters, {
      sections, partOptions, solvers: { solve, layoutEW },
    });
    const report = createReport(parameters, solution, layout, 'A');
    return {
      joints: layout.cuts.positions.length,
      warnings: report.warnings.filter(message => message.includes('檩条连接件')),
    };
  }

  const small = 'U98*55*3.0*220';
  const clash = connectorWarnings(small, 26);
  assert.ok(clash.joints > 1);
  assert.equal(clash.warnings.length, 1);
  const [warning] = clash.warnings;
  assert.ok(warning.includes(small) && warning.includes(sections.purlin.name));
  assert.match(warning, /净高\s*92\s*mm/);
  assert.match(warning, /干涉\s*4\s*mm/);

  // 宽 45 的开口翼缘可套住翼缘宽 55 的檩条，内净高 102 大于檩条高度 100。
  const clear = connectorWarnings('U108*45*3.0*240', 26);
  assert.equal(clear.joints, clash.joints);
  assert.deepEqual(clear.warnings, []);
  assert.deepEqual(connectorWarnings(small, 2), { joints: 0, warnings: [] });
});

test('接缝两侧的檩条与连接件共用八条螺栓轴线，组件和拉杆安装孔随切段保留', t => {
  const track = resource => { t.after(() => resource.dispose()); return resource; };
  const material = track(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  for (const preset of [PRESETS.A, PRESETS.B]) {
    const parameters = getPresetParameters(preset);
    const sections = resolveMemberSections(preset.layouts[0].members);
    const S = solve(parameters, sections);
    const layout = createMemberLayout(parameters, S, layoutEW(parameters, sections));
    const mounts = [];
    const { purlin: purlinSection } = sections;
    const part = new PurlinPart({
      purlinSection, purlinMaterial: material, track,
      purlinClip: { CLIP: layout.purlinClip, clipMaterial: material, track },
      purlinConnector: { connectorSpec: layout.purlinConnector, purlinConnectorMaterial: material, track },
    });
    const slope = new THREE.Group(), hwSlope = new THREE.Group();
    const context = {
      S, layout, slope, hwSlope, hw: new THREE.Group(),
      u: new THREE.Vector3(S.c, S.s, 0), n: new THREE.Vector3(-S.s, S.c, 0),
      bolts: { add: (kind, point, axis) => { if (kind === 'splice') mounts.push({ point, axis }); } },
    };
    part.build(context);
    assert.ok(layout.cuts.positions.length > 0);
    assert.equal(mounts.length, S.purlins.length * layout.cuts.positions.length * 8);
    const segments = layout.purlinJoints.segments;
    assert.equal(segments.reduce((n, segment) => n + segment.holes.length, 0),
      8 * layout.cuts.positions.length + 2 * layout.frames + layout.moduleMounts.length + layout.purlinTies.count);
    slope.updateMatrixWorld(true);
    hwSlope.updateMatrixWorld(true);
    for (const { point, axis } of mounts.slice(0, 8)) {
      const ray = new THREE.Raycaster(point.clone().addScaledVector(axis, .005), axis.clone().negate(), 0, .02);
      const targets = [slope.children[0], slope.children[1], hwSlope.children[0]];
      assert.equal(ray.intersectObjects(targets).length, 0, '螺栓应同时穿过檩条圆孔和连接件长圆孔');
      ray.ray.origin.z += .01;
      const hits = ray.intersectObjects(targets);
      assert.equal(new Set(hits.map(hit => hit.object)).size, 2, '孔旁应同时保留檩条和连接件的板材');
    }
  }
});

test('220/240详图：孔位、真实长圆孔与8套螺栓一致', () => {
  for (const [d,f,web,flange,offset] of [[90,55,[-80,-30,30,80],[-55,55],30], [100,45,[-85,-35,35,85],[-60,60],23]]) {
    const purlin = {d,f,t:1.8}, spec = getPurlinConnectorSpec(d === 90 ? 'U98*55*3.0*220' : 'U108*45*3.0*240');
    assert.deepEqual(spec.webHoles, web);
    assert.deepEqual(spec.flangeHoles, flange);
    assert.equal(spec.flangeHoleOffset, offset);
    const splice = calculateSpliceMounts(purlin, spec);
    const geometry = createPurlinConnectorGeometry(spec, splice);
    const material = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
    const mesh = new THREE.Mesh(geometry, material); mesh.updateMatrixWorld();
    for (const z of web) {
      const ray = new THREE.Raycaster(new THREE.Vector3(0,-.01,.5+z/spec.length),new THREE.Vector3(0,1,0),0,.015);
      assert.equal(ray.intersectObject(mesh).length,0,'腹板孔心应贯通');
      ray.ray.origin.x=.02;
      assert.ok(ray.intersectObject(mesh).length>0,'孔外保留板材');
    }
    for (const z of flange) for (const side of [-1,1]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(side*(spec.d/2+5)*.001,(offset-spec.t)*.001,.5+z/spec.length),new THREE.Vector3(-side,0,0),0,.01);
      assert.equal(ray.intersectObject(mesh).length,0,'翼板孔心应贯通');
    }
    const calls=[], tracked=[];
    const part = new PurlinConnectorPart({connectorSpec:spec,purlinConnectorMaterial:material,track:g=>(tracked.push(g),g)});
    part.build({layout:{cuts:{positions:[0]},purlinJoints:{splice}},n:new THREE.Vector3(1,0,0),u:new THREE.Vector3(0,1,0),hwSlope:new THREE.Group(),bolts:{add:(...args)=>calls.push(args)}},z=>new THREE.Vector3(0,0,z*.001));
    assert.equal(calls.length,8);
    assert.equal(calls[0][4],purlin.t+spec.t+1,'翼板夹紧距离应包含1mm装配间隙');
    assert.ok(Math.abs(calls[0][1].x-(d/2-purlin.t)*.001)<1e-8);
    tracked.forEach(g=>g.dispose()); geometry.dispose(); material.dispose();
  }
});
