import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { FIX } from '../src/config/engineering-rules.ts';
import { PRESETS } from '../src/config/presets.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { createReport } from '../src/domain/report.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { createRoof } from '../src/model/roof.ts';
import { EZ, MM, V } from '../src/model/geometry/core.ts';
import { createTubeHoopGeometry } from '../src/model/geometry/tube-hoop.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { buildJointSpecs } from '../src/viewer/joint-detail.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';

function example(t, large = false, changes = {}) {
  const context = createRuntimeContext();
  const { M, modMats, disposeMaterials } = createMaterials(context, createSceneController());
  t.after(() => {
    context.disposables.forEach(item => item.dispose());
    disposeMaterials();
  });
  const parameters = { ...getPresetParameters(PRESETS.E), ...changes };
  const members = structuredClone(PRESETS.E.layouts[0].members);
  if (large) {
    members.postF.section = 'φ76*2.5';
    members.pileF.section = 'φ89*3.0';
    parameters.outer = false;
    parameters.slopeEW = -9;
    // 将前桩对穿孔、后桩顶紧孔落在地面分段处，分段后仍须贯通。
    parameters.screwLengthF = 1620;
    parameters.screwLengthR = 1550;
  }
  const sections = resolveMemberSections(members);
  const partOptions = createPartOptions({
    sections, materials: M, connections: { plates: braceConnectorPlates }, geometry: { modMats }, track: context.track,
  });
  const { left, right } = createRoof(parameters, { sections, partOptions, solvers: { solve, layoutEW } });
  left.model.updateMatrixWorld(true);
  right?.model.updateMatrixWorld(true);
  return { ...left, right, parameters, M };
}

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);
const named = (group, name) => group.children.filter(c => c.name === name);
const firstPose = mesh => {
  const pose = new Matrix4();
  mesh.getMatrixAt(0, pose);
  return pose;
};

test('图纸五锥尖长 200、两组单圈叶片随桩体定位，地下圆管保持插入深度', t => {
  const { groups: { buried, model }, solution, layout } = example(t);
  const tips = named(buried, '螺旋桩锥尖'), flights = named(buried, '螺旋桩叶片');
  assert.equal(tips.length, 2 * layout.frames);
  assert.equal(flights.length, 2 * tips.length);
  for (const [i, tip] of tips.entries()) {
    const pile = solution.screwPiles[Math.floor(i / layout.frames)];
    const frame = layout.zs[i % layout.frames];
    const lift = frame * layout.ew.sa, z = frame * layout.ew.ca, bottom = pile.bottom + lift;
    const box = new Box3().setFromObject(tip);
    near(box.min.y, bottom * MM);
    near(box.max.y, (bottom + 200) * MM);
    const ray = new Raycaster(V(pile.x, bottom + 100, z - 100), EZ);
    assert.equal(ray.intersectObject(tip).length, 0, '锥尖中间小孔');
    ray.ray.origin.x += 10 * MM;
    assert.ok(ray.intersectObject(tip).length > 0);
    for (const [j, dy] of [200, 950].entries()) {
      box.setFromObject(flights[2 * i + j]);
      near(box.min.y, (bottom + dy) * MM);
      near(box.max.y - box.min.y, 85 * MM);
      near(box.max.x - box.min.x, 250 * MM);
    }
    const mouth = box.setFromObject(named(model, '螺旋桩')[i]).max.y;
    const post = box.setFromObject(named(buried, '立柱')[i]);
    near(mouth - post.min.y, 500 * MM);
    near(post.max.y, (pile.ground + lift) * MM);
  }
});

test('按螺旋桩总长选叶片，前桩 2500 mm 装两片，后桩 2501 mm 装三片', t => {
  const { parameters, solution, layout, groups } = example(t, false, {
    embed: 2300, screwLengthF: 2500, screwLengthR: 2501,
  });
  const flights = named(groups.buried, '螺旋桩叶片');
  assert.equal(flights.length, 5 * layout.frames);
  assert.equal(named(groups.model, '螺旋桩叶片').length, 0);
  // 扣除 200 mm 锥尖，前后排的叶片间距分别为 2300 / 2 和 2301 / 3。
  const [front, rear] = solution.screwPiles;
  for (const [pile, offsets] of [[front, [200, 1350]], [rear, [200, 967, 1734]]]) {
    assert.deepEqual(pile.bladeStarts, offsets.map(dy => pile.bottom + dy));
    for (const z of layout.zs) {
      const blades = flights.filter(mesh =>
        Math.abs(mesh.matrixWorld.elements[12] - pile.x * MM) < 1e-6 &&
        Math.abs(mesh.matrixWorld.elements[14] - z * layout.ew.ca * MM) < 1e-6);
      assert.equal(blades.length, offsets.length);
      const heights = blades.map(mesh => new Box3().setFromObject(mesh).min.y).sort((a, b) => a - b);
      offsets.forEach((dy, i) => near(heights[i], (pile.bottom + dy + z * layout.ew.sa) * MM));
    }
  }
  const report = createReport(parameters, solution, layout, 'E');
  assert.equal(new Map(report.rows).get('螺旋桩叶片'), `Φ250*80*5.0 × ${flights.length} 片`);
  assert.ok(!report.warnings.some(w => w.includes('叶片')));
});

test('人字顶短桩按前后排实际可装叶片数建模和汇总，装不下时告警', t => {
  const left = example(t, false, {
    cols: 8, roofType: 1, innerPostSpacing: 2600, slopeNS: 5, slopeEW: -3,
    screwLengthF: 350, screwInsertF: 300, screwLengthR: 284, screwInsertR: 150,
  });
  const { right, parameters } = left;
  let total = 0;
  for (const { solution, layout, groups } of [left, right]) {
    const [front, rear] = solution.screwPiles;
    assert.deepEqual(front.bladeStarts, [front.bottom + 200]);
    assert.deepEqual(rear.bladeStarts, []);
    const flights = named(groups.buried, '螺旋桩叶片');
    assert.equal(flights.length, layout.frames);
    assert.equal(named(groups.model, '螺旋桩叶片').length, 0);
    for (const [i, flight] of flights.entries()) {
      const box = new Box3().setFromObject(flight);
      near(box.min.y, (front.bladeStarts[0] + layout.zs[i] * layout.ew.sa) * MM);
    }
    total += flights.length;
  }
  const report = createReport(parameters, left.solution, left.layout, 'E', right);
  assert.equal(new Map(report.rows).get('螺旋桩叶片'), `Φ250*80*5.0 × ${total} 片`);
  assert.ok(report.warnings.some(w => /前螺旋桩.*叶片.*实际可装 1 片/.test(w)));
  assert.ok(report.warnings.some(w => /后螺旋桩.*叶片.*实际可装 0 片/.test(w)));
  assert.ok(report.warnings.some(w => w.includes('桩口低于地面')));
});

test('短螺旋桩直管净长达到 85 mm 和 170 mm 时分别可装一片和两片', () => {
  const parameters = { ...getPresetParameters(PRESETS.E), singlePost: true, screwInsertF: 150 };
  const sections = resolveMemberSections(PRESETS.E.layouts[0].members);
  for (const [screwLengthF, starts] of [[180, []], [285, [200]], [369, [200]], [370, [200, 285]]]) {
    const { screwPiles, warn } = solve({ ...parameters, screwLengthF }, sections);
    assert.equal(screwPiles.length, 1);
    const [pile] = screwPiles;
    assert.deepEqual(pile.bladeStarts, starts.map(dy => pile.bottom + dy));
    assert.equal(warn.some(w => w.includes('叶片')), starts.length < 2);
  }
});

test('两种桩径共用 Φ250*80*5.0 叶片和 50*50*3.0 加强板，EPDM 内锥下缘坐在桩顶', t => {
  const { groups: { hw, buried, model }, layout, M } = example(t, true);
  const flights = named(buried, '螺旋桩叶片'), pads = named(hw, '对穿孔加强板'), seals = named(hw, '桩口橡胶垫圈');
  assert.equal(flights.length, 4 * layout.frames);
  function measure(mesh, inner, outer, height) {
    const points = mesh.geometry.attributes.position;
    const radii = Array.from({ length: points.count }, (_, i) => Math.hypot(points.getX(i), points.getZ(i)));
    near(Math.min(...radii), inner * MM);
    near(Math.max(...radii), outer * MM);
    near(new Box3().setFromBufferAttribute(points).getSize(new Vector3()).y, height * MM);
    return points;
  }
  for (const [index, post, pile] of [[0, 38, 44.5], [layout.frames, 30, 38]]) {
    const tip = named(buried, '螺旋桩锥尖')[index].geometry.attributes.position;
    const foot = [];
    for (let i = 0; i < tip.count; i++) {
      if (tip.getY(i) === 0) foot.push(Math.hypot(tip.getX(i), tip.getZ(i)));
    }
    near(Math.max(...foot), (index === 0 ? 6.5 : 4) * MM);
    const blade = measure(flights[2 * index], pile, 125, 85);
    const seam = new Set();
    for (let i = 0; i < blade.count; i++) {
      if (Math.abs(blade.getX(i) + 125 * MM) < 1e-6) seam.add(Math.round(blade.getY(i) / MM));
    }
    assert.deepEqual(seam, new Set([0, 5, 80, 85]));
    // 从实体量取垫圈剖面，半径和相对桩顶的标高均用 mm。
    const seal = seals[index], points = measure(seal, post, pile + 3, 25);
    const mouth = new Box3().setFromObject(named(model, '螺旋桩')[index]).max.y;
    const profile = Array.from({ length: points.count }, (_, i) => [
      Math.hypot(points.getX(i), points.getZ(i)) / MM,
      (points.getY(i) + seal.matrixWorld.elements[13] - mouth) / MM,
    ]);
    const ring = (r, y) => assert.ok(profile.some(([radius, level]) =>
      Math.abs(radius - r) < 0.001 && Math.abs(level - y) < 0.001), `缺少垫圈截面点 R${r}，标高 ${y}`);
    const top = Math.max(...profile.map(([, y]) => y));
    ring(pile, top - 25);
    ring(pile + 3, top - 25);
    ring(pile + 3, top - 10);
    ring(post + 3, top);
    ring(post, top);
    ring(post, top - 3);
    ring(pile, 0);
    // 内锥与外锥平行，至顶口内壁留出台阶。桩顶内缘到外锥母线的垂距为 3 mm。
    const slope = (pile - post) / 10;
    ring(pile - slope * (top - 3), top - 3);
    near((3 + slope * (top - 10)) / Math.hypot(1, slope) * MM, 3 * MM);
    const pad = measure(pads[2 * index], pile, pile + 3, 50);
    const angles = Array.from({ length: pad.count }, (_, i) => Math.atan2(pad.getX(i), pad.getZ(i)));
    near((Math.max(...angles) - Math.min(...angles)) * (pile + 1.5) * MM, 50 * MM);
  }
  // 每个桩口三颗顶紧栓仅带焊接螺母，一颗对穿栓带两平垫、一弹垫和一螺母。
  const batches = hw.children.filter(m => m.isInstancedMesh);
  for (const bolt of batches) {
    const shank = bolt.geometry.userData.boltShank;
    if (shank?.diameter !== 12 || ![30, 120].includes(shank.length)) continue;
    const parts = batches.filter(m => firstPose(m).equals(firstPose(bolt)));
    const through = shank.length === 120;
    assert.equal(parts.filter(m => m.material === M.boltNut).length, 1);
    assert.equal(parts.filter(m => m.material === M.boltWasher).length, through ? 2 : 0);
    assert.equal(parts.filter(m => m.material === M.boltSpring).length, through ? 1 : 0);
  }
});

test('两种抱箍的 A、B 片按各自耳面成形，端角、弯肩及两个 Ø13 通孔符合详图', t => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  t.after(() => material.dispose());
  for (const [d, thickness, height, length, pitch, bend] of [[60, 3, 40, 185, 135, 6], [76, 4, 50, 211, 151, 7]]) {
    for (const [half, ear] of [['A', 0], ['B', 10]]) {
      const mesh = new Mesh(createTubeHoopGeometry(d, half), material);
      t.after(() => mesh.geometry.dispose());
      const box = new Box3().setFromObject(mesh);
      near(box.min.x, -length / 2 * MM);
      near(box.max.x, length / 2 * MM);
      near(box.min.y, -height / 2 * MM);
      near(box.max.y, height / 2 * MM);
      near(box.min.z, ear * MM);
      near(box.max.z, (d / 2 + thickness) * MM);
      const probe = (x, y) => new Raycaster(V(x, y, -1), EZ).intersectObject(mesh);
      near(probe(0, 1)[0].point.z, d / 2 * MM);
      for (const side of [-1, 1]) {
        const hole = side * pitch / 2;
        const faces = probe(hole + 10, 1);
        near(faces[0].point.z, ear * MM);
        near(faces.at(-1).point.z, (ear + thickness) * MM);
        assert.equal(probe(hole, 0).length, 0);
        for (const sign of [-1, 1]) {
          for (const [dx, dy] of [[sign, 0], [0, sign]]) {
            assert.equal(probe(hole + 6.4 * dx, 6.4 * dy).length, 0);
            assert.ok(probe(hole + 6.6 * dx, 6.6 * dy).length > 0);
          }
          // 沿耳板端边内移 1 mm，在 C5 倒角线两侧各取一点。
          const x = side * (length / 2 - 1);
          assert.equal(probe(x, sign * (height / 2 - 3.9)).length > 0, d === 76);
          assert.ok(probe(x, sign * (height / 2 - 4.1)).length > 0);
        }
        // 反弯圆与管壁及耳面相切。测 45° 处的圆弧，允许网格弦高误差。
        const cz = ear + bend, cx = Math.sqrt((d / 2 + bend) ** 2 - cz ** 2);
        const shoulder = probe(side * (cx - bend / Math.SQRT2), 1)[0].point;
        assert.ok(Math.abs(shoulder.z / MM - (cz - bend / Math.SQRT2)) < 0.06, `Φ${d} ${half} R${bend}`);
      }
    }
  }
});

test('斜撑抱箍装配后耳板净距 10 mm，有撑一侧的螺栓夹厚另计斜撑壁厚', t => {
  const { groups: { hw }, layout } = example(t, true);
  const a = named(hw, '斜撑抱箍 A'), b = named(hw, '斜撑抱箍 B');
  for (const [i, grip] of [18, 16].entries()) {
    const joint = layout.joints[i];
    const front = new Box3().setFromObject(a[i]), back = new Box3().setFromObject(b[i]);
    near(front.min.z, layout.zs[0] * layout.ew.ca * MM);
    near(front.min.z - back.max.z, 10 * MM);
    assert.deepEqual(joint.mounts.map(m => m.stack), [grip + joint.section.t, grip]);
  }
});

test('桩口、柱顶和斜撑螺栓贯穿夹层，空耳仍装 M12×45，桩口件数与节点和报表一致', t => {
  for (const large of [false, true]) {
    const { groups: { model, hw, buried }, layout, solution, parameters } = example(t, large);
    const posts = layout.frames * 2;
    for (const name of ['铰链连接器', '斜撑抱箍 A', '斜撑抱箍 B', '桩口橡胶垫圈']) {
      assert.equal(named(hw, name).length, posts, name);
    }
    const pads = named(hw, '对穿孔加强板').length;
    assert.equal(pads, posts * 2);
    const solids = [model, hw, buried].flatMap(group => group.children.filter(m => m.name && m.isMesh));
    const counts = {};
    for (const mesh of hw.children) {
      const bolt = mesh.geometry?.userData.boltShank;
      if (!bolt) continue;
      const { diameter, length, seat } = bolt;
      const key = `M${diameter}×${length}`;
      counts[key] = (counts[key] ?? 0) + mesh.count;
      const matrix = new Matrix4();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        const axis = EZ.clone().transformDirection(matrix);
        const start = new Vector3().setFromMatrixPosition(matrix).addScaledVector(axis, seat * MM);
        const ray = new Raycaster(start, axis, 0, (length - 0.1) * MM);
        assert.equal(ray.intersectObjects(solids).length, 0, key);
        if (key === 'M12×30') {
          ray.ray.origin.y += 0.01 * MM; // 避免探针恰落在 Float32 上下两段的接缝。
          ray.far += 0.2 * MM;
          assert.equal(ray.intersectObjects(solids)[0]?.object.name, '立柱', '顶紧栓只顶到立柱表面');
        }
      }
    }
    assert.deepEqual(counts, {
      'M12×120': posts, 'M12×30': posts * FIX.screwPile.setBoltCount,
      ...(large ? { 'M12×100': layout.frames, 'M12×110': layout.frames } : { 'M12×100': posts }),
      'M10×30': posts * 2, 'M12×45': posts * 2, 'M12×35': posts * (large ? 1 : 2),
    });
    const { specs } = buildJointSpecs(parameters, solution, layout);
    assert.equal(specs.screw.length, 2);
    for (const { leaders } of specs.screw) {
      const labels = leaders.map(leader => leader[3]);
      assert.ok(labels.includes(`加强板 50*50*3.0 ×${pads / posts}`));
      assert.ok(labels.includes(`M12×30 顶紧螺栓 ×${counts['M12×30'] / posts}`));
      assert.ok(labels.includes('M12×120 对穿螺栓及螺母'));
    }
    const rows = new Map(createReport(parameters, solution, layout, 'E').rows);
    assert.equal(rows.get('对穿孔加强板'), `50*50*3.0 × ${pads} 块`);
    assert.equal(rows.get('其中桩口顶紧 M12×30'), `${counts['M12×30']} 套`);
    assert.equal(rows.get('其中桩柱对穿 M12×120'), `${counts['M12×120']} 套`);
  }
});

test('桩口改用四颗顶紧栓后，模型、节点和报表同步更新，加强板用量不变', t => {
  const original = FIX.screwPile.setBoltCount;
  t.after(() => { FIX.screwPile.setBoltCount = original; });
  FIX.screwPile.setBoltCount = 4;
  const { parameters, solution, layout, groups } = example(t);
  const piles = solution.screwPiles.length * layout.frames;
  const bolts = groups.hw.children.filter(mesh => mesh.geometry?.userData.boltShank?.length === 30);
  const setBolts = bolts.filter(mesh => mesh.geometry.userData.boltShank.diameter === 12);
  assert.equal(setBolts.reduce((n, mesh) => n + mesh.count, 0), piles * 4);
  assert.equal(named(groups.hw, '对穿孔加强板').length, piles * 2);
  const { specs } = buildJointSpecs(parameters, solution, layout);
  for (const { leaders } of specs.screw) {
    assert.ok(leaders.some(item => item[3] === 'M12×30 顶紧螺栓 ×4'));
    assert.ok(leaders.some(item => item[3] === '加强板 50*50*3.0 ×2'));
  }
  const rows = new Map(createReport(parameters, solution, layout, 'E').rows);
  assert.equal(rows.get('其中桩口顶紧 M12×30'), `${piles * 4} 套`);
  assert.equal(rows.get('桩口 M12 五金'), `螺母 ${piles * 5} 件，平垫 ${piles * 2} 件，弹垫 ${piles} 件`);
});

test('Φ60、Φ76 铰链双耳净宽 62、78，耳孔 Ø13，顶板 30×12 长圆孔与梁底圆孔同轴', t => {
  const { groups: { hw, model }, layout } = example(t, true);
  const hinges = named(hw, '铰链连接器'), beam = named(model, '斜梁')[0];
  const material = new MeshBasicMaterial({ side: DoubleSide });
  t.after(() => material.dispose());
  for (const [row, inner] of [78, 62].entries()) {
    const hinge = hinges[row * layout.frames], local = new Mesh(hinge.geometry, material);
    // 原点为铰轴，X 沿梁向上，Y 指向斜梁下翼缘，沿 Z 一次穿过两耳。
    const ears = (x, y) => new Raycaster(V(x, y, -50), EZ).intersectObject(local);
    const half = inner / 2, faces = ears(0.5, 10);
    assert.equal(faces.length, 4);
    [-half - 3, -half, half, half + 3].forEach((z, i) => near(faces[i].point.z, z * MM));
    assert.equal(ears(6.4, 0).length, 0);
    assert.ok(ears(6.6, 0).length > 0);
    assert.ok(ears(49.9, 25.5).length > 0 && !ears(49.9, 24.5).length, '距顶 35 mm 起收窄');
    assert.ok(ears(12.9, -25.9).length > 0 && !ears(13.2, -25.9).length, '底边宽 26 mm');

    const down = new Vector3(0, -1, 0);
    const top = (x, z) => new Raycaster(V(x, 65, z), down).intersectObject(local);
    near(top(0, 1)[0].point.y, 60 * MM);
    near(top(0, 1).at(-1).point.y, 57 * MM);
    const normal = new Vector3(0, 1, 0).transformDirection(hinge.matrixWorld);
    const beamHit = x => new Raycaster(V(x, 55, 0).applyMatrix4(hinge.matrixWorld), normal, 0, 10 * MM)
      .intersectObject(beam).length > 0;
    for (const sign of [-1, 1]) {
      assert.ok(top(0, sign * (half + 2.5))[0].point.y < 59.9 * MM, '折弯外侧有圆角');
      const x = sign * 25;
      for (const side of [-1, 1]) {
        assert.equal(top(x + side * 14.8, 0).length, 0);
        assert.ok(top(x + side * 15.2, 0).length > 0);
        assert.equal(top(x, side * 5.9).length, 0);
        assert.ok(top(x, side * 6.1).length > 0);
        assert.ok(top(x + side * 14, 5).length > 0, '槽端呈圆弧');
      }
      assert.ok(!beamHit(x) && beamHit(x + 7) && beamHit(x - 7), '下翼缘开圆孔，孔距 50 mm');
    }
  }
});

test('Φ60、Φ76 柱顶按各自外宽夹持，梁侧使用两套带双大平垫的内、外六角螺栓', t => {
  const { groups: { hw }, layout, M } = example(t, true);
  const hinges = named(hw, '铰链连接器');
  const batches = hw.children.filter(m => m.isInstancedMesh);
  for (const [row, width, pinLength, socket] of [[0, 84, 110, false], [1, 68, 100, true]]) {
    const hinge = hinges[row * layout.frames];
    const box = new Box3().setFromBufferAttribute(hinge.geometry.attributes.position);
    const size = box.getSize(new Vector3());
    near(size.x, 100 * MM);
    near(size.y, 86 * MM);
    near(size.z, width * MM);
    const pin = batches.find(m => m.geometry.userData.boltShank?.length === pinLength);
    const { seat } = pin.geometry.userData.boltShank;
    near(-seat, width + 2.5);
    const pinNut = batches.find(m => m.material === M.boltNut && firstPose(m).equals(firstPose(pin)));
    const nutEnd = new Box3().setFromBufferAttribute(pinNut.geometry.attributes.position).max.z;
    assert.ok((seat + pinLength) * MM > nutEnd);

    // 直接量取两侧垫片及头部六角孔，不依赖紧固件的规格名称或入组顺序。
    const bolt = batches.find(m => m.geometry.userData.boltShank?.diameter === 10
      && Math.abs(firstPose(m).elements[12] - hinge.matrix.elements[12]) < 100 * MM);
    assert.equal(bolt.count, 2 * layout.frames);
    const inverse = hinge.matrixWorld.clone().invert();
    const centers = [0, 1].map(i => {
      const pose = new Matrix4();
      bolt.getMatrixAt(i, pose);
      return new Vector3().setFromMatrixPosition(pose).applyMatrix4(inverse);
    }).sort((a, b) => a.x - b.x);
    near(centers[0].x, -25 * MM);
    near(centers[1].x, 25 * MM);
    for (const center of centers) near(center.z, 0);
    const parts = batches.filter(m => firstPose(m).equals(firstPose(bolt)));
    const washers = parts.filter(m => m.material === M.boltWasher);
    assert.equal(washers.length, 2);
    assert.equal(parts.filter(m => m.material === M.boltSpring).length, 1);
    assert.equal(parts.filter(m => m.material === M.boltNut).length, 1);
    for (const mesh of washers) {
      const vertices = mesh.geometry.attributes.position;
      const radii = Array.from({ length: vertices.count }, (_, i) => Math.hypot(vertices.getX(i), vertices.getY(i)));
      near(Math.min(...radii), 5.5 * MM);
      near(Math.max(...radii), 15 * MM);
      near(new Box3().setFromBufferAttribute(vertices).getSize(new Vector3()).z, 2.5 * MM);
    }
    const head = parts.filter(m => m.material === M.boltSteel && m !== bolt).map(m => new Mesh(m.geometry, m.material));
    const front = x => new Raycaster(V(x, 0, -30), EZ).intersectObjects(head)[0].point.z;
    near(front(1) - front(6.5), socket ? 5 * MM : 0);
    near(-bolt.geometry.userData.boltShank.seat, 3 + 2 + 2.5);
  }
});
