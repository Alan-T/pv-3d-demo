import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4, Raycaster, Vector3 } from 'three';
import { PRESETS, FIX } from '../src/config.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { createBracket } from '../src/model/bracket.ts';
import { EX, EY, EZ, NZ, MM, V } from '../src/model/geometry/core.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { buildJointSpecs } from '../src/viewer/joint-detail.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';

function build(t, preset, overrides) {
  const context = createRuntimeContext();
  const { M, modMats, disposeMaterials } = createMaterials(context, createSceneController());
  t.after(() => {
    context.disposables.forEach(resource => resource.dispose());
    disposeMaterials();
  });
  const sections = resolveMemberSections(preset.layouts[0].members);
  const partOptions = createPartOptions({
    sections, materials: M, connections: { plates: braceConnectorPlates },
    geometry: { modMats }, track: context.track,
  });
  const parameters = { ...getPresetParameters(preset), cols: 3, ...overrides };
  const { model, solution, layout, groups } = createBracket(parameters, {
    sections, partOptions, solvers: { solve, layoutEW }, sectionRange: () => [0, 0],
  });
  model.updateMatrixWorld(true);
  const { ew, zs } = layout;
  const world = ({ x, y }, dz = 0, z = zs[0]) => V(x, y + ew.sa * z, ew.ca * z + sections.postF.f / 2 + dz);
  // 只射对应构件的板面，不让螺杆和贴合的其他构件遮挡孔口。
  function hits(name, point, axis = EZ) {
    const ray = new Raycaster(point.clone().addScaledVector(axis, -.012), axis, 0, .024);
    return ray.intersectObjects(model.children.filter(mesh => mesh.name === name)).length > 0;
  }
  function checkHole(name, point, radius, across, axis = EZ) {
    assert.equal(hits(name, point, axis), false, name + '孔心贯通');
    for (const sign of [-1, 1]) {
      assert.equal(hits(name, point.clone().addScaledVector(across, sign * (radius - .3) * MM), axis), false, name + '孔内');
      assert.equal(hits(name, point.clone().addScaledVector(across, sign * (radius + .3) * MM), axis), true, name + '孔外');
    }
  }
  // 从已实例化的螺杆取轴线，与实际开孔独立核对。共用螺杆也只能命中一次。
  function checkBolt(diameter, point, axis) {
    let count = 0;
    for (const mesh of groups.hw.children) {
      if (!mesh.isInstancedMesh || mesh.material !== M.boltSteel) continue;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      if (Math.abs(box.max.x - box.min.x - diameter * MM) > 1e-6) continue;
      const matrix = new Matrix4();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        const local = point.clone().applyMatrix4(matrix.invert());
        if (Math.hypot(local.x, local.y) < 1e-6 && local.z >= box.min.z && local.z <= box.max.z
          && axis.clone().transformDirection(matrix).z > .99999) count++;
      }
    }
    assert.equal(count, 1, '安装轴线上应有且仅有一根 M' + diameter + ' 螺杆');
  }
  return { layout, solution, world, hits, checkHole, checkBolt };
}

test('桩柱分段后柱顶、钢桩搭接和内外斜撑两端开孔与实际螺栓同轴', t => {
  const { layout, world, hits, checkHole, checkBolt } = build(t, PRESETS.B, { pilePostSegmented: true, slopeEW: 12 });
  for (const joint of layout.joints) {
    const top = world(joint.top);
    checkBolt(16, top, EZ);
    checkHole('立柱', top, 9, EX);
    checkHole('立柱', top, 20, EY);
    assert.equal(hits('立柱', top.clone().add(V(8.5, 10, 0))), false, '18×40 长圆孔保留直边');
    checkHole('斜梁', top, 9, EX);
    checkHole('斜梁', top, 9, EY);

    const front = joint.mounts.filter(m => m.role === 'post');
    assert.equal(front.length, 2);
    for (const mount of front) {
      const center = world(mount);
      checkBolt(12, center, NZ);
      for (const name of ['立柱', '钢桩']) checkHole(name, center, 7, EX);
    }
    assert.equal(joint.sideMounts.length, 4);
    for (const mount of joint.sideMounts) {
      const center = world(mount, mount.dz);
      const axis = EX.clone().multiplyScalar(-mount.side);
      checkBolt(12, center, axis);
      for (const name of ['立柱', '钢桩']) checkHole(name, center, 7, EZ, axis);
    }
    for (const brace of [joint, joint.o]) {
      const lower = world(brace.Q, joint.pileWebOffset), upper = world(brace.T);
      for (const point of [lower, upper]) {
        checkBolt(12, point, NZ);
        checkHole('斜撑', point, 7, EX);
      }
      checkHole('斜梁', upper, 7, EX);
    }
  }
});

test('节点计算给出完整夹持厚度和斜撑端孔，节点详图跟随实际安装点', () => {
  const preset = PRESETS.B;
  const sections = resolveMemberSections(preset.layouts[0].members);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} ≠ ${b}`);
  for (const [fix, cols, kind] of [['bolt', 8, 'module'], ['clamp', 8, 'clampMid'], ['clamp', 1, 'clampSide']]) {
    const p = { ...getPresetParameters(preset), pilePostSegmented: true, fix, cols };
    const solution = solve(p, sections);
    const layout = createMemberLayout(p, solution, layoutEW(p, sections));
    assert.equal(layout.moduleJoint.kind, kind);
    assert.equal(layout.moduleJoint.side, 1);
    // 微调安装点，发现详图里任何绕过计算结果、按默认参数重新推算的坐标。
    layout.moduleJoint.z += 1;
    for (const joint of layout.joints) {
      const { postSection, splice } = joint;
      near(joint.top.stack, postSection.t + sections.beam.t);
      for (const mount of joint.mounts) {
        const web = mount.role === 'post' ? postSection.t + splice.pileSection.t
          : mount.role === 'inner' ? joint.section.t : joint.o.section.t;
        near(mount.stack, web + joint.segments[mount.plate].thickness);
        near(mount.dz, splice.pileSection.t - web);
      }
      for (const mount of joint.sideMounts) {
        near(mount.stack, (splice.pileSection.d - postSection.d) / 2 + postSection.t);
        mount.dz += 2;
      }
      for (const brace of [joint, joint.o]) {
        near(brace.T.stack, brace.section.t + sections.beam.t);
        near(brace.holes[0].along, FIX.braceEdge);
        near(brace.len - brace.holes[1].along, FIX.braceEdge);
        near(Math.hypot(brace.end.x - brace.T.x, brace.end.y - brace.T.y, brace.end.dz), FIX.braceEdge);
      }
    }
    const { specs } = buildJointSpecs(p, solution, layout);
    for (const [index, joint] of layout.joints.entries()) {
      const { leaders, labelSide } = specs.foot[index];
      const sideBolt = joint.sideMounts.find(m => m.side === labelSide);
      const sideLabel = leaders.find(([, , , label]) => label.startsWith('侧面'));
      near(sideLabel[0], sideBolt.headX);
      near(sideLabel[1], sideBolt.y);
      near(sideLabel[4], layout.zs.at(-1) + solution.postWebZ + sideBolt.dz);
      const endLabel = specs.btop[index].leaders.find(([, , , label]) => label.startsWith('斜撑端头'));
      near(endLabel[0], joint.end.x);
      near(endLabel[1], joint.end.y);
      near(specs.mod[index].zl, layout.moduleJoint.z);
    }
  }
});

test('斜梁交叉圆钢在两榀腹板上均贯通，长圆孔沿梁向延伸', t => {
  const { layout, solution: s, world, hits, checkHole } = build(t, PRESETS.A,
    { beamTieEnabled: true, span: 2400, slopeEW: -12 });
  const u = new Vector3(s.c, s.s, 0), n = new Vector3(-s.s, s.c, 0);
  assert.equal(layout.beamTies.rods.length, 2);
  for (const { start, end, height, holeDistance } of layout.beamTies.rods) {
    const thickness = s.sections.beam.t;
    const half = (6 * holeDistance + thickness / 2 * Math.abs(end.along - start.along)) / (end.z - start.z);
    const centers = [start, end].map(p => world(s.along(p.along), thickness / 2, p.z).addScaledVector(n, height * MM));
    const axis = centers[1].clone().sub(centers[0]).normalize();
    for (const center of centers) {
      checkHole('斜梁', center, 6, n);
      checkHole('斜梁', center, half, u);
      assert.equal(hits('斜梁', center, axis), false, '实际圆钢轴线穿过斜梁腹板');
      const edge = center.clone().addScaledVector(u, (half - 6) * MM).addScaledVector(n, 5.8 * MM);
      assert.equal(hits('斜梁', edge), false, '长圆孔直边内侧应贯通');
    }
  }
});

test('图纸一默认柱距下，斜梁的圆钢长圆孔与柱顶圆孔局部相交，两条安装轴线仍贯通', t => {
  const { layout, solution: s, world, hits } = build(t, PRESETS.A, { beamTieEnabled: true });
  const n = new Vector3(-s.s, s.c, 0);
  const tie = layout.beamTies.rods.find(rod => rod.direction === -1);
  const centers = [tie.start, tie.end].map(point =>
    world(s.along(point.along), s.sections.beam.t / 2, point.z).addScaledVector(n, tie.height * MM));
  const axis = centers[1].clone().sub(centers[0]).normalize();
  for (const [i, center] of centers.entries()) {
    const top = world(layout.joints[1 - i].top, s.sections.beam.t / 2, layout.zs[i]);
    assert.equal(hits('斜梁', center, axis), false, '圆钢轴线');
    assert.equal(hits('斜梁', top), false, '柱顶螺栓轴线');
    const between = center.clone().lerp(top, .55);
    assert.equal(hits('斜梁', between), false, '孔的重叠区域应连续贯通');
    assert.equal(hits('斜梁', between.addScaledVector(n, 6 * MM)), true, '保留孔间凹角');
  }
});
