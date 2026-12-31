import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { getPurlinClipSpec } from '../src/domain/specs/purlin-clip-spec.ts';
import { PurlinClipPart } from '../src/model/parts/purlin-clip.ts';
import { BoltsPart } from '../src/model/parts/bolts.ts';
import { PRESETS, PURLIN_CLIP_SPECS } from '../src/config.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';
import { calculatePurlinJoints } from '../src/domain/purlin-joints.ts';
import { ewMatrix, V } from '../src/model/geometry/core.ts';
import { purlinMatrix } from '../src/model/geometry/purlin-placement.ts';
import { createMemberGeometry } from '../src/model/geometry/drilled-section-geometry.ts';

// 实例矩阵使用 Float32，米制坐标允许 0.002 mm 的数值误差。
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 2e-6, `${message}: ${actual} / ${expected}`);

test('檩托规格保留四个尺寸，预设可用，未知名称不回退', () => {
  const expected = [[100, 63, 6, 50], [90, 56, 5, 50], [75, 50, 5, 50]];
  PURLIN_CLIP_SPECS.forEach((name, index) => {
    const spec = getPurlinClipSpec(name);
    assert.deepEqual([spec.height, spec.base, spec.t, spec.width], expected[index]);
    spec.t = 999;
    assert.equal(getPurlinClipSpec(name).t, expected[index][2], '修改实例不能污染规格库');
  });
  for (const preset of Object.values(PRESETS)) {
    for (const layout of preset.layouts) assert.ok(getPurlinClipSpec(layout.accessories.purlinClip.section));
  }
  assert.equal(getPurlinClipSpec('L80*64*4*50'), null);
});

test('通长檩条也检查檩托高度，立边超出时每个排布只报一次，等高和较低均通过', () => {
  const preset = PRESETS.B;
  const parameters = { ...getPresetParameters(preset), cols: 2, purlinCutMode: 'auto' };
  const sections = resolveMemberSections(preset.layouts[0].members);
  const S = solve(parameters, sections);

  for (const name of PURLIN_CLIP_SPECS) {
    const layout = createMemberLayout({ ...parameters, purlinClip: name }, S, layoutEW(parameters, sections));
    assert.equal(layout.cuts.positions.length, 0);
    const warnings = layout.warn.filter(message => message.includes('檩托'));
    if (name === 'L100*63*6.0*50') {
      assert.equal(warnings.length, 1);
      assert.ok(warnings[0].includes(name) && warnings[0].includes(sections.purlin.name));
      assert.match(warnings[0], /立边高 100 mm.*大边宽度 90 mm.*超出 10 mm/);
    } else {
      assert.deepEqual(warnings, []);
    }
  }
});

test('三种檩托实体和安装位置正确，螺栓头下平垫随板厚贴紧檩托', () => {
  const parameters = getPresetParameters(PRESETS.A);
  const sections = resolveMemberSections(PRESETS.A.layouts[0].members);
  const S = solve(parameters, sections);
  const u = new THREE.Vector3(S.c, S.s, 0), n = new THREE.Vector3(-S.s, S.c, 0);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const washerMaterial = new THREE.MeshBasicMaterial();
  try {
    for (const name of PURLIN_CLIP_SPECS) {
      const layout = createMemberLayout({ ...parameters, purlinClip: name }, S, layoutEW(parameters, sections));
      const CLIP = layout.purlinClip, resources = [], calls = [], hw = new THREE.Group();
      const track = geometry => (resources.push(geometry), geometry);
      try {
        const part = new PurlinClipPart({ clipMaterial: material, CLIP, track });
        const count = part.build({ S, layout, u, n, hw, bolts: { add: (kind, point, axis, up, stack) => calls.push({ kind, point, axis, up, stack }) } });
        assert.equal(count, layout.zs.length * S.purlins.length);
        const instance = hw.children[0];
        instance.geometry.computeBoundingBox();
        const box = instance.geometry.boundingBox;
        close(box.max.x, CLIP.base * .001, '底边宽');
        close(box.max.y, CLIP.height * .001, '立边高');
        const matrix = new THREE.Matrix4(); instance.getMatrixAt(0, matrix);
        assert.ok(matrix.determinant() > 0, '安装坐标保持右手系');
        close(new THREE.Vector3(0, 0, 0).applyMatrix4(matrix).distanceTo(new THREE.Vector3(0, 0, 1).applyMatrix4(matrix)), .05, '檩托长度');
        const mesh = new THREE.Mesh(instance.geometry, material);
        mesh.matrixAutoUpdate = false; mesh.matrix.copy(matrix); mesh.updateMatrixWorld(true);
        const boltPart = new BoltsPart({ boltSteelMaterial: material, washerMaterial, track });
        for (const kind of ['clip', 'clipWeb']) {
          const call = calls.find(item => item.kind === kind);
          const matingThickness = kind === 'clip' ? sections.beam.t : sections.purlin.t;
          const point = call.point.clone().applyMatrix4(matrix.clone().invert());
          close(point.z * CLIP.width * .001, CLIP.width * .001 / 2, '螺栓位于长度中线');
          if (kind === 'clip') close(point.x, CLIP.base * .001 / 2, '底边螺栓居中');
          else close(point.y, .05, '立边孔高');
          const ray = new THREE.Raycaster(call.point, call.axis.clone().negate(), 0, .03);
          assert.equal(ray.intersectObject(mesh).length, 0, `${name} ${kind} 螺栓轴线应贯通檩托`);
          ray.ray.origin.z += .01; // 离开 Ø14 孔，再测板厚。
          const hits = ray.intersectObject(mesh);
          assert.ok(hits.length >= 2, `${name} ${kind}: ${JSON.stringify({ point: point.toArray(), hits: hits.map(hit => hit.distance) })}`);
          close(hits[0].distance, matingThickness * .001, '檩托贴合面');
          close(hits.at(-1).distance, (matingThickness + CLIP.t) * .001, '檩托外表面');
          const bolts = boltPart.collector(), group = new THREE.Group();
          bolts.add(kind, new THREE.Vector3(), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), call.stack);
          assert.equal(bolts.flush(group, group).m12, 1);
          const headWasher = group.children.find(child => {
            child.geometry.computeBoundingBox();
            return child.material === washerMaterial && child.geometry.boundingBox.max.z < 0;
          });
          assert.ok(headWasher);
          close(headWasher.geometry.boundingBox.max.z, -(matingThickness + CLIP.t) * .001, '头下平垫贴紧檩托');
        }
      } finally { resources.forEach(geometry => geometry.dispose()); }
    }
  } finally { material.dispose(); washerMaterial.dispose(); }
});

test('东西坡度下檩托立边孔贯通檩条腹板，零坡度额外开上下翼缘直连孔', t => {
  const sections = resolveMemberSections(PRESETS.A.layouts[0].members);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const track = resource => { t.after(() => resource.dispose()); return resource; };
  track(material);
  const CLIP = getPurlinClipSpec(PRESETS.A.layouts[0].accessories.purlinClip.section);
  for (const slopeEW of [-60, -20, 0, 8.75, 20, 60]) {
    const parameters = { ...getPresetParameters(PRESETS.A), slopeEW, cols: 3 };
    const S = solve(parameters, sections), layout = layoutEW(parameters, sections);
    const { purlin } = sections;
    const u = new THREE.Vector3(S.c, S.s, 0), n = new THREE.Vector3(-S.s, S.c, 0);
    const joints = calculatePurlinJoints(S, layout, CLIP, null, [], { rods: [] });
    layout.purlinJoints = joints;
    const calls = [];
    const part = new PurlinClipPart({ CLIP, clipMaterial: material, track });
    part.build({ S, layout, u, n, hw: new THREE.Group(), bolts: { add: (kind, point, axis) => calls.push({ kind, point, axis }) } });
    assert.equal(joints.beamHoles.length, S.purlins.length * (slopeEW ? 1 : 2));
    assert.equal(calls.length, layout.frames * S.purlins.length * (slopeEW ? 2 : 3));
    const segment = joints.segments[0];
    assert.equal(segment.holes.filter(h => h.face === 'flangeBottom').length, slopeEW ? 0 : layout.frames);
    const geometry = track(createMemberGeometry({ ...segment, section: purlin }));
    const mesh = new THREE.Mesh(geometry, material);
    const q = S.along(S.purlins[0]);
    const placement = purlinMatrix(S, layout.ew, S.purlins[0]);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeBasis(n, u, new THREE.Vector3(0, 0, segment.length * .001))
      .setPosition(V(q.x, q.y, segment.start).addScaledVector(n, (S.hBeamTop + purlin.d / 2) * .001)
        .addScaledVector(u, -purlin.f / 2 * .001))
      .premultiply(placement);
    mesh.updateMatrixWorld(true);
    const web = calls.find(bolt => bolt.kind === 'clipWeb');
    const point = web.point.clone().applyMatrix4(ewMatrix(layout.ew, layout.zs[0])).addScaledVector(u, .005);
    const ray = new THREE.Raycaster(point, web.axis.clone().negate(), 0, .015);
    assert.equal(ray.intersectObject(mesh).length, 0, `${slopeEW}% 孔心`);
    ray.ray.origin.addScaledVector(n.clone().transformDirection(placement), .01);
    const hits = ray.intersectObject(mesh);
    assert.ok(hits.length >= 2, `${slopeEW}% 孔边`);
    close(hits[0].distance, .005, '螺母贴合腹板');
  }
});
