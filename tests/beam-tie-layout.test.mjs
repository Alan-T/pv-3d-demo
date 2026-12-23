import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { FIX, PRESETS } from '../src/config.ts';
import { beamTieSize, calculateBeamTies } from '../src/domain/beam-tie-layout.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { createReport } from '../src/domain/report.ts';
import { layoutEW, solve } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { createBracket } from '../src/model/bracket.ts';
import { sectorGasketPlates } from '../src/model/geometry/beam-tie-geometry.ts';
import { createPlateAssembly } from '../src/model/geometry/plate-geometry.ts';
import { MM, V } from '../src/model/geometry/core.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';

test('两张图纸的首末跨、中间跨料长取整百，等距时取较短的料', () => {
  for (const [preset, ends, middle] of [[PRESETS.A, 4500, 4700], [PRESETS.B, 6800, 6900]]) {
    const p = { ...getPresetParameters(preset), beamTieEnabled: true, beamTies: 'all' };
    const sections = resolveMemberSections(preset.layouts[0].members);
    const s = solve(p, sections), layout = layoutEW(p, sections);
    const ties = calculateBeamTies(p, s, layout);
    assert.deepEqual([ties.endLength, ties.middleLength], [ends, middle]);
    assert.equal(ties.count, 2 * layout.bays.length);
    for (const { bay, length, holeDistance, edge } of ties.rods) {
      assert.equal(length, bay === 0 || bay === layout.bays.length - 1 ? ends : middle);
      assert.equal(holeDistance, Math.hypot(s.beamLen - 800, layout.bays[bay]));
      assert.equal(length, holeDistance + edge * 2);
      assert.ok(edge >= 150 && edge <= 250);
    }
  }
  // 2430、3240、4050 构成直角三角形，4400 和 4500 的总余量分别为 350 和 450。
  assert.equal(beamTieSize(3230, 3240).length, 4400);
});

test('首末跨去重，开关、无和自定义均以整对交叉杆为单位', () => {
  const p = { ...getPresetParameters(PRESETS.A), beamTieEnabled: true };
  const one = { bays: [2500], zs: [-1250, 1250] };
  const s = { beamLen: 4030, sections: resolveMemberSections(PRESETS.A.layouts[0].members) };
  assert.equal(calculateBeamTies(p, s, one).count, 2);
  assert.equal(calculateBeamTies({ ...p, beamTieEnabled: 0 }, s, one).count, 0);
  assert.equal(calculateBeamTies({ ...p, beamTies: 'none' }, s, one).count, 0);
  assert.equal(calculateBeamTies(p, s, { bays: [], zs: [0] }).count, 0);
  assert.equal(calculateBeamTies(p, { ...s, beamLen: 800 }, one).count, 0);
  const ties = calculateBeamTies({ ...p, beamTies: 'custom', beamTieSpans: [0, 1] }, s,
    { bays: [2500, 2800, 2500], zs: [-3900, -1400, 1400, 3900] });
  assert.deepEqual(ties.enabled, [false, true, false]);
  assert.deepEqual(ties.rods.map(r => [r.bay, r.start.along, r.end.along]), [[1, 400, 3630], [1, 3630, 400]]);
});

test('扇形垫片上下各厚 3 mm，弧边敞开，贴梁折边避让斜穿的圆钢', t => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  t.after(() => material.dispose());
  for (const angle of [0, 0.95, -0.95, Math.atan(7060 / 1500)]) {
    const mesh = new Mesh(createPlateAssembly(sectorGasketPlates(angle)), material);
    t.after(() => mesh.geometry.dispose());
    const hits = (origin, direction) => new Raycaster(origin, direction).intersectObject(mesh);
    const plates = hits(V(3, 15, 16), new Vector3(0, -1, 0));
    assert.deepEqual(plates.map(hit => Math.round(hit.point.y / MM)), [10, 7, -7, -10]);
    assert.equal(hits(V(-30, 0, 15), new Vector3(1, 0, 0)).length, 0, '两片板之间没有弧形封壁');
    const foldX = angle > 0 ? -21 : 21;
    const fold = hits(V(foldX, 0, 30), new Vector3(0, 0, -1));
    assert.equal(fold.length, 2, '贴梁直边连接上下两片板');
    assert.ok(fold[0].point.z <= 3.001 * MM);
    const axis = new Vector3(Math.sin(angle), 0, Math.cos(angle));
    for (const r of [-5, 0, 5]) {
      const start = V(r * axis.z, 0, -r * axis.x).addScaledVector(axis, -30 * MM);
      assert.equal(hits(start, axis).length, 0, 'M10 圆钢应贯通折边开口');
    }
  }
});

test('M10 圆钢每端依次安装扇形垫片、大平垫、弹垫和双螺母，正负坡度下同轴', t => {
  const context = createRuntimeContext();
  const { M, modMats, disposeMaterials } = createMaterials(context, createSceneController());
  t.after(() => {
    context.disposables.forEach(resource => resource.dispose());
    disposeMaterials();
  });

  const sections = resolveMemberSections(PRESETS.A.layouts[0].members);
  const partOptions = createPartOptions({
    sections, materials: M, connections: { plates: braceConnectorPlates },
    geometry: { modMats }, track: context.track,
  });
  const build = (slopeEW, enabled, overrides = {}) => {
    const p = { ...getPresetParameters(PRESETS.A), cols: 13, slopeEW, beamTieEnabled: enabled, ...overrides };
    const bracket = createBracket(p, {
      sections, partOptions, solvers: { solve, layoutEW }, sectionRange: () => [0, 0],
    });
    const rows = new Map(createReport(p, bracket.solution, bracket.layout, 'A').rows);
    return { ...bracket, rows };
  };
  const off = build(0, false);
  assert.equal(off.groups.beamTieHardware.children.length, 0);
  assert.equal(off.rows.has('斜梁拉杆扇形垫片'), false);
  assert.equal(off.rows.has('斜梁拉杆紧固件'), false);
  const conflicts = bracket => bracket.layout.warn.filter(warning => warning.includes('斜梁拉杆'));
  assert.deepEqual(conflicts(off), []);
  assert.deepEqual(conflicts(build(0, true, { span: 2400 })), []);
  assert.match(conflicts(build(0, true, { span: 2400, outer: true }))[0], /前外斜撑、后外斜撑/);
  assert.equal(off.rows.has('斜梁拉杆（M10）'), false);
  for (const slopeEW of [0, 12, -15]) {
    const { groups, layout, model, solution: s, rows } = build(slopeEW, true);
    assert.match(conflicts({ layout })[0], /前立柱、后立柱/);
    const rods = groups.beamTies.children.filter(mesh => mesh.userData.beamTie);
    const parts = groups.beamTieHardware.children;
    assert.equal(rods.length, 4);
    assert.equal(parts.length, 40);
    const gaskets = parts.filter(mesh => mesh.userData.beamTieEnd.part === 'gasket');
    assert.equal(new Set(gaskets.map(mesh => mesh.geometry)).size, 2, '相同穿杆角度的垫片共享几何，反向开口单独建模');
    assert.equal(layout.counts.beamTieEnds, 8);
    assert.equal(layout.counts.m12, off.layout.counts.m12 - (slopeEW ? s.purlins.length * layout.frames : 0));
    model.updateMatrixWorld(true);
    const offset = sections.postF.f / 2 + sections.beam.t / 2;
    const { sa, ca } = layout.ew;
    const normal = new Vector3(-s.s, s.c, 0);
    const [first, second] = layout.beamTies.rods;
    assert.ok(first.height < second.height && second.height < 0);
    assert.ok(second.height - first.height >= 20);
    for (const [index, mesh] of rods.entries()) {
      const { start, end, height, edge, length } = layout.beamTies.rods[index];
      const axis = new Vector3().setFromMatrixColumn(mesh.matrixWorld, 2).normalize();
      for (const [i, hole] of [start, end].entries()) {
        const { x, y } = s.along(hole.along);
        assert.equal(Math.min(hole.along, s.beamLen - hole.along), FIX.beamTieInset);
        const target = V(x, y + sa * hole.z, ca * hole.z + offset).addScaledVector(normal, height * MM);
        const center = new Vector3(0, 0, i ? 1 - edge / length : edge / length).applyMatrix4(mesh.matrixWorld);
        assert.ok(center.distanceTo(target) < 1e-7);
        const side = i ? 1 : -1;
        const stack = parts.filter(part => {
          const meta = part.userData.beamTieEnd;
          return meta.bay === mesh.userData.beamTie.bay && meta.direction === mesh.userData.beamTie.direction && meta.side === side;
        });
        assert.deepEqual(stack.map(part => part.userData.beamTieEnd.part), ['gasket', 'flatWasher', 'springWasher', 'nut', 'nut']);
        const gasket = stack[0].getWorldPosition(new Vector3());
        assert.ok(Math.abs((gasket.z - target.z) * side - sections.beam.t * MM / 2) < 1e-7);
        assert.ok(gasket.clone().sub(center).cross(axis).length() < 1e-7);
        stack[0].geometry.computeBoundingBox();
        const size = stack[0].geometry.boundingBox.getSize(new Vector3()).divideScalar(MM);
        assert.ok(size.distanceTo(new Vector3(50, 20, 25)) < 1e-4);
        // 沿局部杆轴检查贴合面，世界坐标再验证顺坡变换后仍同轴。
        let seat = 25;
        const base = new Vector3().setFromMatrixPosition(stack[0].matrix);
        for (const part of stack.slice(1)) {
          const delta = new Vector3().setFromMatrixPosition(part.matrix).sub(base);
          const direction = new Vector3().setFromMatrixColumn(part.matrix, 2);
          assert.ok(delta.distanceTo(direction.multiplyScalar(seat * MM)) < 1e-7);
          assert.ok(part.getWorldPosition(new Vector3()).sub(gasket).normalize().dot(axis) * side > .99999);
          assert.ok(new Vector3().setFromMatrixColumn(part.matrixWorld, 2).normalize().dot(axis) * side > .99999);
          part.geometry.computeBoundingBox();
          assert.ok(Math.abs(part.geometry.boundingBox.min.z) < 1e-7);
          seat += part.geometry.boundingBox.max.z / MM;
        }
        assert.ok(Math.abs(seat - 46) < 1e-4);
      }
    }
    assert.equal(rows.get('斜梁拉杆（M10）'), '4500 mm × 4');
    assert.equal(rows.get('斜梁拉杆扇形垫片'), '50*20*3.0*25 × 8 件');
    assert.equal(rows.get('斜梁拉杆紧固件'), 'M10 大平垫、弹垫各 8 件，螺母 16 颗');
    assert.match(rows.get('圆钢拉杆表面处理'), /45μm/);
    // 四根 4.5 m 的实心圆钢，重量约 11.1 kg，总重按千克取整。
    const delta = parseInt(rows.get('钢材估重')) - parseInt(off.rows.get('钢材估重'));
    assert.ok(Math.abs(delta - 18 * Math.PI * 25 * 7.85 / 1000) < 1);
  }
});
