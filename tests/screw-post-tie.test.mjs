import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DoubleSide, Group, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { PRESETS } from '../src/config/presets.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { calculatePostTies } from '../src/domain/post-tie-layout.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { createBracket } from '../src/model/bracket.ts';
import { MM, V } from '../src/model/geometry/core.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { PostTiePart } from '../src/model/parts/post-tie.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

function example(overrides = {}, side = 'left', largePost = false) {
  const p = { ...getPresetParameters(PRESETS.E), postTieF: 'all', postTieR: 'all', ...overrides };
  const members = structuredClone(PRESETS.E.layouts[0].members);
  if (largePost) {
    members.postF.section = 'φ76*2.5';
    members.pileF.section = 'φ89*3.0';
  }
  const sections = resolveMemberSections(members);
  const s = solve(p, sections, side), layout = layoutEW(p, sections);
  return { layout, sections, rows: calculatePostTies(p, s, layout) };
}

test('图纸五圆钢拉杆按实际前后柱长、螺旋桩外露和插入深度计算，首末跨及中间跨与二维一致', () => {
  for (const slopeEW of [8.75, -8.75, 0]) {
    const { rows, layout, sections } = example({ slopeEW });
    assert.deepEqual(sections.postTie, { name: 'M10', type: 'roundBar', d: 10 });
    assert.deepEqual(rows.map(row => row.holeRise), [200, 500]);
    assert.deepEqual(rows.map(row => row.rods.map(rod => rod.length)), [
      [3420, 3420, 3720, 3720, 3720, 3720, 3420, 3420],
      [3450, 3450, 3750, 3750, 3750, 3750, 3450, 3450],
    ]);
    for (const row of rows) {
      assert.equal(row.hoops.length, 2 * row.rods.length, '每个杆端一套抱箍');
      for (let frame = 1; frame < layout.frames - 1; frame++) {
        const levels = row.hoops.filter(h => h.frame === frame).map(h => h.y).sort((a, b) => a - b);
        assert.equal(levels.length, 4);
        near(levels[1] - levels[0], 50);
        near(levels[3] - levels[2], 50);
      }
      for (const { start, end, holes, length, edge, holeDistance } of row.rods) {
        assert.deepEqual(holes, []);
        near(start.z, layout.zs[start.frame] * layout.ew.ca + 67.5);
        near(end.z, layout.zs[end.frame] * layout.ew.ca - 67.5);
        near(holeDistance, Math.hypot(end.z - start.z, end.y - start.y));
        near(length, holeDistance + 2 * edge);
      }
    }
  }
});

test('螺旋桩自定义跨、人字顶、单柱、低柱和关闭拉杆', () => {
  const p = { roofType: 1, innerPostSpacing: 2800, postTieF: 'custom', postTieSpansF: [0, 1, 1, 0], postTieR: 'none' };
  const { rows } = example(p);
  assert.deepEqual(example(p, 'right').rows, rows);
  assert.deepEqual(rows[0].rods.map(r => r.bay), [1, 1, 2, 2]);
  assert.equal(rows[0].hoops.length, 8);
  assert.equal(rows[1].hoops.length, 0);
  const single = example({ ...p, singlePost: true, outer: false }).rows;
  assert.equal(single.length, 1);
  assert.deepEqual(single[0].rods.map(r => r.bay), [1, 1, 2, 2]);
  const [low] = example({ braceHF: 500 }).rows;
  assert.equal(low.holeRise, 0);
  assert.deepEqual(low.rods.map(r => r.direction), [1, -1, 1, -1]);
  for (const row of example({ postTieEnabled: false }).rows) {
    assert.deepEqual(row.rods, []);
    assert.deepEqual(row.hoops, []);
  }
});

function checkHoopMount({ row, end, side, angle, halves, bolts, large }) {
  const thickness = large ? 4 : 3, angleThickness = large ? 5 : 4;
  const faceX = row.x + side * (10 + thickness), nutX = row.x - side * thickness;
  const origin = new Vector3().setFromMatrixPosition(angle.matrix);
  near(origin.distanceTo(V(faceX, end.y, end.z)), 0);
  near(end.nutX, nutX);
  near((end.x - row.x) * side, large ? 73 : 60);

  // 同一榀可能有多副抱箍，按标高及实际零件名找到一副的 A、B 片。
  const pair = halves.filter(mesh => mesh.userData.postTieHoop.frame === end.frame
    && Math.abs(mesh.matrix.elements[13] - end.y * MM) < 1e-6);
  assert.equal(pair.length, 2);
  const a = pair.find(mesh => mesh.name.endsWith('A'));
  const b = pair.find(mesh => mesh.name.endsWith('B'));
  assert.ok(a && b);
  for (const [half, sign] of [[a, -side], [b, side]]) {
    assert.equal(half.userData.postTieHoop.sign, sign);
    near(new Vector3().setFromMatrixColumn(half.matrix, 2).x, sign);
  }
  const columnZ = new Vector3().setFromMatrixPosition(a.matrix).z;
  near(Math.abs(columnZ - end.z * MM), row.hoop.pitch * MM / 2);
  for (const loaded of [true, false]) {
    const z = loaded ? end.z * MM : 2 * columnZ - end.z * MM;
    const atEar = bolts.filter(([, p]) => Math.abs(p.z - z) < 1e-6 && Math.abs(p.y - end.y * MM) < 1e-6);
    assert.equal(atEar.length, 1);
    const [, position, boltAxis, , stack] = atEar[0];
    near(position.x, nutX * MM);
    near(boltAxis.x, -side);
    near(stack, (large ? 18 : 16) + (loaded ? angleThickness : 0));

    // 从 A 侧沿螺栓穿孔，孔上方 11 mm 处测量四个耳板表面及角钢的贴合面。
    const probe = new Raycaster(position.clone().setX((row.x - side * 40) * MM), new Vector3(side, 0, 0));
    assert.equal(probe.intersectObjects(pair).length, 0);
    if (loaded) assert.equal(probe.intersectObject(angle).length, 0);
    probe.ray.origin.y += 11 * MM;
    const [aOuter, aInner] = probe.intersectObject(a);
    const [bInner, bOuter] = probe.intersectObject(b);
    near(aOuter.point.x, position.x);
    near(aInner.point.x, row.x * MM);
    near((bInner.point.x - aInner.point.x) * side, 10 * MM);
    near(bOuter.point.x, faceX * MM);
    const headX = position.x - boltAxis.x * stack * MM;
    if (loaded) {
      const [inside, outside] = probe.intersectObject(angle);
      near(inside.point.x, bOuter.point.x);
      near(outside.point.x, headX);
    } else near(bOuter.point.x, headX);
  }
}

test('两种柱径正反向均由 B 片承托角钢，A 片贴 M12 螺母侧平垫，换向后杆心距相同、下料长度不变', t => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  t.after(() => material.dispose());
  for (const large of [false, true]) {
    const { rows: [row], sections } = example({ slopeEW: large ? -10 : 10 }, 'left', large);
    assert.equal(row.hoop.pitch, large ? 151 : 135);
    assert.equal(row.hoop.tieConnector, large ? 'L75*50*5.0*50' : 'L63*40*4*50');
    const parent = new Group(), hardware = new Group(), bolts = [];
    const part = new PostTiePart({ section: sections.postTie, material, track: g => {
      t.after(() => g.dispose());
      return g;
    } });
    part.build({ row, parent, hardware, bolts: { add: (...args) => bolts.push(args) } });
    assert.equal(bolts.length, 2 * row.hoops.length);
    assert.ok(bolts.every(([kind]) => kind === 'postHoop'));
    const halves = parent.children.filter(mesh => mesh.userData.postTieHoop);
    assert.equal(halves.length, bolts.length);
    const rods = parent.children.filter(mesh => mesh.userData.postTie);
    const angles = parent.children.filter(mesh => mesh.userData.postTieEnd);
    assert.equal(rods.length, row.rods.length);
    assert.equal(angles.length, 2 * rods.length);
    assert.equal(hardware.children.length, 6 * angles.length);
    for (const geometry of new Set(angles.map(mesh => mesh.geometry))) {
      geometry.computeBoundingBox();
      const size = geometry.boundingBox.getSize(new Vector3());
      near(size.x, (large ? 75 : 63) * MM);
      near(size.y, 50 * MM);
      near(size.z, (large ? 50 : 40) * MM);
    }
    parent.updateMatrixWorld(true);
    assert.deepEqual(new Set(row.rods.map(r => r.direction)), new Set([-1, 1]));
    const lengths = large ? [3410, 3700, 3700, 3410] : [3420, 3720, 3720, 3420];
    for (const rod of row.rods) {
      assert.equal(rod.length, lengths[rod.bay]);
      near(rod.start.x, rod.end.x);
      const a = V(rod.start.x, rod.start.y, rod.start.z), b = V(rod.end.x, rod.end.y, rod.end.z);
      const mesh = rods.find(m => m.userData.postTie.bay === rod.bay && Math.abs(m.matrix.elements[12] - a.x) < 1e-6);
      assert.ok(mesh);
      const axis = b.clone().sub(a).normalize();
      const origin = new Vector3().setFromMatrixPosition(mesh.matrix);
      near(origin.distanceTo(a), rod.edge * MM);
      near(new Vector3(0, 0, 1).applyMatrix4(mesh.matrix).distanceTo(origin), rod.length * MM);
      for (const [j, point] of [a, b].entries()) {
        const sameEnd = ({ userData: { postTieEnd: e } }) =>
          e.bay === rod.bay && e.direction === rod.direction && e.side === (j ? 1 : -1);
        const angle = angles.find(sameEnd);
        assert.ok(angle);
        checkHoopMount({ row, end: j ? rod.end : rod.start, side: rod.direction, angle, halves, bolts, large });
        const intoBay = axis.clone().multiplyScalar(j === 0 ? 1 : -1);
        const ray = new Raycaster(point.clone(), intoBay);
        assert.equal(ray.intersectObject(angle).length, 0);
        ray.ray.origin.x += 0.007;
        assert.equal(ray.intersectObject(angle).length, 2, '孔边之外保留角钢板厚');
        const pieces = hardware.children.filter(sameEnd);
        for (const face of [-1, 1]) {
          const set = pieces.filter(item => item.userData.postTieEnd.face === face);
          assert.equal(set.length, 3);
          const seat = face < 0 ? (large ? 20 : 16) : (large ? 25 : 20);
          for (const [part, offset] of [['flatWasher', 0], ['springWasher', 2.5], ['nut', 5]]) {
            const item = set.find(piece => piece.userData.postTieEnd.part === part);
            assert.ok(item);
            const pos = new Vector3().setFromMatrixPosition(item.matrix);
            near(pos.clone().sub(point).dot(intoBay), (seat + face * offset) * MM);
            near(pos.sub(point).cross(axis).length(), 0);
            near(new Vector3().setFromMatrixColumn(item.matrix, 2).dot(intoBay), face);
          }
        }
      }
    }
  }
});

test('整架立柱拉杆只计圆钢杆端和抱箍螺栓，开关不影响其他紧固件', t => {
  const context = createRuntimeContext();
  const { M, modMats, disposeMaterials } = createMaterials(context, createSceneController());
  t.after(() => {
    context.disposables.forEach(resource => resource.dispose());
    disposeMaterials();
  });
  const p = getPresetParameters(PRESETS.E);
  const sections = resolveMemberSections(PRESETS.E.layouts[0].members);
  const partOptions = createPartOptions({
    sections, materials: M, connections: { plates: braceConnectorPlates }, geometry: { modMats }, track: context.track,
  });
  const deps = { sections, partOptions, solvers: { solve, layoutEW } };
  const { layout: { counts }, groups } = createBracket(p, deps);
  const off = createBracket({ ...p, postTieEnabled: false }, deps);
  assert.equal(counts.postTieEnds, 16);
  assert.equal(counts.postTieHoops, 16);
  assert.equal(counts.postTieBolts, 0);
  assert.equal(counts.m12 - off.layout.counts.m12, 32);
  assert.equal(counts.m10, off.layout.counts.m10);
  assert.equal(groups.postTies.children.filter(mesh => mesh.userData.postTie).length, 8);
  const shanks = groups.postTieHardware.children.filter(mesh => mesh.geometry.userData.boltShank);
  assert.equal(shanks.reduce((sum, mesh) => sum + mesh.count, 0), 32);
  assert.ok(shanks.every(mesh => mesh.geometry.userData.boltShank.length === 45));
  assert.equal(off.groups.postTieHardware.children.length, 0);
});
