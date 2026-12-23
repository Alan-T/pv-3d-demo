import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { BoltsPart } from '../src/model/parts/bolts.ts';
import { ModulePart } from '../src/model/parts/module.ts';
import { PRESETS } from '../src/config.ts';
import { MODULE_MOUNTING } from '../src/config/engineering-rules.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { PARAMS } from '../src/domain/parameter-fields.ts';
import { layoutEW, solve } from '../src/domain/solve.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { getClampSpec } from '../src/domain/specs/clamp-spec.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';

function mountingParts(t) {
  const resources = [];
  const track = resource => { resources.push(resource); return resource; };
  t.after(() => resources.forEach(resource => resource.dispose()));
  const material = track(new THREE.MeshBasicMaterial());
  const washerMaterial = track(new THREE.MeshBasicMaterial());
  const sections = resolveMemberSections(PRESETS.A.layouts[0].members);
  const part = new BoltsPart({ boltSteelMaterial: material, washerMaterial, track });
  const module = new ModulePart({ purlinSection: sections.purlin, modMats: [material], moduleCapMaterial: material, track });
  return { part, module, sections, washerMaterial };
}

test('锯齿垫圈只替换组件头下平垫，大平垫、弹垫及压块保持不变', t => {
  const { part } = mountingParts(t);
  function build(kind) {
    const collector = part.collector(getClampSpec(33, 50));
    collector.add(kind, new THREE.Vector3(), new THREE.Vector3(0,0,1), new THREE.Vector3(0,1,0), kind === 'clampMid' ? 20.8 : 3.8);
    const group = new THREE.Group();
    const counts = collector.flush(group, group);
    return { geometries: group.children.map(mesh => mesh.geometry), counts };
  }
  const clamp = build('clampMid');
  const plain = build('module'), serrated = build('moduleSerrated'), restored = build('module');
  assert.deepEqual(plain.counts, serrated.counts);
  assert.equal(plain.counts.m8, 1);
  for (const i of [0,1,5]) {
    assert.deepEqual(plain.geometries[i].attributes.position.array, serrated.geometries[i].attributes.position.array);
  }
  assert.equal(serrated.geometries[4].type, 'BufferGeometry');
  for (const g of [plain.geometries[4], serrated.geometries[4]]) g.computeBoundingBox();
  assert.ok(Math.abs(serrated.geometries[4].boundingBox.max.z - serrated.geometries[4].boundingBox.min.z - .0018) < 1e-8);
  serrated.geometries[3].computeBoundingBox();
  assert.ok(Math.abs(serrated.geometries[3].boundingBox.max.z - serrated.geometries[4].boundingBox.min.z) < 1e-8);
  assert.equal(plain.geometries[4].boundingBox.max.z, serrated.geometries[4].boundingBox.max.z);
  assert.equal(restored.geometries[4], plain.geometries[4]);
  assert.deepEqual(build('clampMid').geometries, clamp.geometries);
  const option = PARAMS.find(p => p.key === 'serratedWasher');
  assert.equal(option.when({fix:'bolt'}), true);
  assert.equal(option.when({fix:'clamp'}), false);
  for (const preset of Object.values(PRESETS)) assert.equal(preset.serratedWasher, false);
});

test('每块组件仅高檩条东侧孔使用锯齿垫圈，取消时四角恢复普通平垫', t => {
  const { part, module, sections, washerMaterial } = mountingParts(t);
  for (const [fix, serratedWasher] of [['bolt', 1], ['bolt', 0], ['clamp', 1]]) {
    const P = { ...getPresetParameters(PRESETS.A), rows: 3, cols: 2, fix, serratedWasher };
    const S = solve(P, sections), layout = createMemberLayout(P, S, layoutEW(P, sections));
    const u = new THREE.Vector3(S.c, S.s, 0), n = new THREE.Vector3(-S.s, S.c, 0);
    const modules = new THREE.Group(), hardware = new THREE.Group();
    const bolts = part.collector(layout.clampSpec);
    module.build({ P, S, layout, u, n, modules, bolts });
    const counts = bolts.flush(hardware, hardware);
    assert.equal(counts.m8, fix === 'bolt' ? 4 * P.rows * P.cols : 0);

    // 按组件面内的沿坡、东西向坐标核对每个安装孔，排除螺母侧大平垫。
    const hole = (along, east) => [Math.round(along * 1000), Math.round(east * 1000)];
    const actual = [], expected = [];
    for (const mesh of hardware.children) {
      if (mesh.material !== washerMaterial) continue;
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox.max.z >= 0) continue;
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        const point = new THREE.Vector3().setFromMatrixPosition(matrix);
        actual.push([...hole(point.dot(u), point.z), mesh.geometry.type === 'BufferGeometry']);
      }
    }
    assert.equal(modules.children.length, 1);
    const panels = modules.children[0];
    assert.ok(panels.isInstancedMesh && panels.receiveShadow && !panels.userData.noBox);
    assert.equal(panels.count, P.cols * P.rows);
    if (fix === 'bolt') {
      const pose = new THREE.Matrix4();
      for (let i = 0; i < panels.count; i++) {
        panels.getMatrixAt(i, pose);
        const center = new THREE.Vector3().setFromMatrixPosition(pose);
        for (const along of [-1, 1]) for (const east of [-1, 1]) {
          const position = hole(center.dot(u) + along * P.hole / 2000,
            center.z + east * (P.modW / 2 - MODULE_MOUNTING.boltEdgeInset) / 1000);
          expected.push([...position, !!serratedWasher && along > 0 && east > 0]);
        }
      }
    }
    assert.deepEqual(actual.sort(), expected.sort());
  }
});
