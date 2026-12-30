import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { PRESETS } from '../src/config.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { getSectionLibrary, resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { calculatePostTies } from '../src/domain/post-tie-layout.ts';
import { calculateBeamTies } from '../src/domain/beam-tie-layout.ts';
import { calculatePurlinTies } from '../src/domain/purlin-tie-layout.ts';
import { createTieJointSpecs } from '../src/viewer/tie-joint-spec.ts';
import { jointClippingPlanes } from '../src/viewer/joint-clipping.ts';
import { PostTiePart } from '../src/model/parts/post-tie.ts';
import { PurlinTiePart } from '../src/model/parts/purlin-tie.ts';
import { ewMatrix } from '../src/model/geometry/core.ts';

const mm = (x, y, z = 0) => new THREE.Vector3(x, y, z).multiplyScalar(.001);
const near = (a, b, message) => assert.ok(a.distanceTo(b) < 1e-8, message);

function fixture(overrides = {}, sectionNames = {}) {
  const members = structuredClone(PRESETS.A.layouts[0].members);
  for (const [key, spec] of Object.entries(sectionNames)) members[key].section = spec;
  const sections = resolveMemberSections(members);
  const parameters = { ...getPresetParameters(PRESETS.A), ...overrides };
  const solution = solve(parameters, sections), layout = layoutEW(parameters, sections);
  layout.postTies = calculatePostTies(parameters, solution, layout);
  layout.beamTies = calculateBeamTies(parameters, solution, layout);
  layout.purlinTies = calculatePurlinTies({ sections, mode: parameters.purlinTies, selected: parameters.purlinTieSpans,
    purlins: solution.purlins, framePositions: layout.zs });
  return { solution, layout };
}

test('双立柱三类拉杆节点的正方体保留孔心、杆端和正视/轴测引线起点，截断远处杆件', () => {
  for (const [slopeEW, tilt] of [[-10, 60], [0, 25], [10, 5]]) {
    const wide = 'C250*100*30*4.0';
    const { solution, layout } = fixture({ slopeEW, tilt, purlinTies: 'all', beamTieEnabled: true },
      tilt === 60 ? { postR: wide, purlin: wide, beam: wide } : {});
    const { braceTie, ...specs } = createTieJointSpecs(solution, layout, solution.sections);
    assert.deepEqual(braceTie, [null, null]);
    for (const [type, sides] of Object.entries(specs)) for (const [index, spec] of sides.entries()) {
      const planes = jointClippingPlanes(spec.clip);
      assert.equal(planes.length, 6);
      const retained = (x, y, z = 0) => {
        const world = mm(x, y, z).applyMatrix4(spec.matrix);
        return planes.every(plane => plane.distanceToPoint(world) >= -1e-8);
      };
      assert.ok(retained(0, 0), '所选安装孔在保留区内');
      for (const [x, y, , label, z, alt] of spec.leaders) {
        assert.ok(retained(x, y, z), label);
        if (alt) assert.ok(retained(...alt), label);
      }
      for (const [, , x, y] of spec.dims ?? []) assert.ok(retained(x, y), '杆端尺寸起点');
      if (type === 'beamTie') {
        const rod = layout.beamTies.rods.find(r => r.bay === spec.bay && r.direction === (index ? -1 : 1));
        assert.ok(retained(rod.edge * rod.ax, 0, rod.edge * rod.az), '双螺母外侧圆钢杆端');
      }
      for (const distance of [-1000, 1000]) {
        assert.ok(!retained(distance, 0) && !retained(0, distance) && !retained(0, 0, distance));
      }
    }
  }
});

test('立柱拉杆两侧只取后排真实启用跨；后排无构件时不借用前排', () => {
  let { solution, layout } = fixture({ postTieF: 'none', postTieR: 'none', purlinTies: 'none' });
  assert.deepEqual(createTieJointSpecs(solution, layout, solution.sections), {
    postTie: [null, null], braceTie: [null, null], beamTie: [null, null], purlinTie: [null, null],
  });
  ({ solution, layout } = fixture({ postTieF: 'custom', postTieSpansF: [1, 0, 1], postTieR: 'none',
    purlinTies: 'custom', purlinTieSpans: [0, 1] }));
  let specs = createTieJointSpecs(solution, layout, solution.sections);
  assert.ok(layout.postTies[0].rods.length, '前排确有拉杆，仍不能代替后排节点');
  assert.deepEqual(specs.postTie, [null, null]);
  assert.deepEqual(specs.purlinTie.map(spec => spec.bay), [1, 1]);
  ({ solution, layout } = fixture({ postTieF: 'custom', postTieSpansF: [1, 0, 1],
    postTieR: 'custom', postTieSpansR: [0, 1, 0, 1] }));
  specs = createTieJointSpecs(solution, layout, solution.sections);
  assert.deepEqual(specs.postTie.map(spec => spec.bay), [3, 3]);
  layout.postTies[0] = { ...layout.postTies[0], rods: [] };
  assert.deepEqual(createTieJointSpecs(solution, layout, solution.sections).postTie.map(spec => spec.bay), [3, 3],
    '前排关闭不影响后排两侧节点');
  // 柱高不足时实际 rods 为空，即使参数选择了该跨，也不能生成虚构节点。
  layout.postTies[1] = { ...layout.postTies[1], valid: false, rods: [] };
  specs = createTieJointSpecs(solution, layout, solution.sections);
  assert.deepEqual(specs.postTie, [null, null]);
});

test('圆钢拉杆换向后，节点柱心与引线仍按 B 片外侧的安装位置对齐', () => {
  const parameters = getPresetParameters(PRESETS.E);
  const members = structuredClone(PRESETS.E.layouts[0].members);
  members.postF.section = 'φ76*2.5';
  members.pileF.section = 'φ89*3.0';
  const sections = resolveMemberSections(members);
  const solution = solve(parameters, sections), layout = layoutEW(parameters, sections);
  layout.postTies = calculatePostTies(parameters, solution, layout);
  const specs = createTieJointSpecs(solution, layout, sections);
  for (const [index, spec] of specs.postTie.entries()) {
    const row = layout.postTies[index], side = index ? 1 : -1;
    const { end } = row.rods.find(r => r.bay === spec.bay && r.direction === side);
    const z = layout.zs[end.frame] * layout.ew.ca;
    const [column, y, , , depth] = spec.lines[0];
    near(mm(column, y, depth).applyMatrix4(spec.matrix), mm(row.x, end.y + y, z), '立柱中心线');
    const target = label => {
      const [x, y, , , z] = spec.leaders.find(line => line[3].includes(label));
      return mm(x, y, z).applyMatrix4(spec.matrix);
    };
    near(target('A+B 抱箍'), mm(row.x + side * (index ? 33 : 42), end.y + row.hoop.height / 4, z), '抱箍外弧');
    const faceX = row.x + side * (index ? 13 : 14);
    near(target('M12×45'), mm(faceX + side * 10, end.y, z + row.hoop.pitch / 2), '空耳螺栓头');
  }
});

test('立柱拉杆两侧对齐后立柱前后翼缘的真实孔心和杆端，兼容 C/L 及正负坡度', () => {
  for (const slopeEW of [-10, 0, 10]) for (const tie of getSectionLibrary('postTie')) {
    const { solution, layout } = fixture({ slopeEW }, { postTie: tie.name });
    const specs = createTieJointSpecs(solution, layout, solution.sections);
    const row = layout.postTies.find(item => item.rear);
    for (const [index, sp] of specs.postTie.entries()) {
      const side = index ? 1 : -1;
      const rodIndex = row.rods.findIndex(rod => rod.bay === sp.bay && rod.direction === side);
      const post = solution.sections.postR;
      const parent = new THREE.Group(), bolts = [];
      const material = new THREE.MeshBasicMaterial();
      const part = new PostTiePart({ section: tie, material,
        track: geometry => geometry });
      try {
        part.build({ row, parent, bolts: { add: (kind, point) => bolts.push(point.clone()) } });
        const mesh = parent.children[rodIndex];
        const actualHole = bolts[rodIndex * 2 + 1].clone().add(mm(side * post.t, 0, 0));
        near(mm(0, 0).applyMatrix4(sp.matrix), actualHole, '两侧详图中心都必须对应后立柱的真实螺栓安装点');
        const dim = sp.dims[0], dimEnd = mm(dim[2], dim[3]).applyMatrix4(sp.matrix);
        near(dimEnd, new THREE.Vector3(0, 0, 1).applyMatrix4(mesh.matrix), '端距尺寸必须指向实际杆端');
        assert.ok(Math.abs(dimEnd.distanceTo(actualHole) * 1000 - sp.endAllowance) < 1e-7);
        const normal = new THREE.Vector3(0, 0, 1).transformDirection(sp.matrix);
        near(normal, new THREE.Vector3(side, 0, 0), '前后侧分别看向后立柱的前后翼缘');
        assert.ok(sp.leaders.some(leader => leader[3].includes(tie.name)));
        assert.ok(sp.matrix.determinant() > 0);
      } finally {
        new Set(parent.children.map(mesh => mesh.geometry)).forEach(g => g.dispose());
        material.dispose();
      }
    }
  }
});

test('后立柱水平拉杆只有一个方向时，两侧节点均使用实际已有拉杆', () => {
  const { solution: base } = fixture();
  const { solution, layout } = fixture({ braceHR: Math.round(base.lenR) - PRESETS.A.embed - 400 });
  const row = layout.postTies.find(item => item.rear), rod = row.rods.at(-1);
  assert.equal(row.holeRise, 0);
  assert.ok(row.rods.length && row.rods.every(item => item.direction === 1));
  for (const sp of createTieJointSpecs(solution, layout, solution.sections).postTie) {
    assert.ok(sp);
    near(mm(0, 0).applyMatrix4(sp.matrix), mm(row.x + solution.sections.postR.d / 2, rod.end.y, rod.end.z));
    assert.equal(sp.dims[0][3], 0);
  }
});

test('各截面的檩条拉杆节点与实体安装孔及两端对齐，坡度只施加一次', () => {
  for (const slopeEW of [-10, 0, 10]) for (const tie of getSectionLibrary('purlinTie')) {
    const { solution, layout } = fixture({ slopeEW, purlinTies: 'custom', purlinTieSpans: [1, 0, 1] }, { purlinTie: tie.name });
    const specs = createTieJointSpecs(solution, layout, solution.sections);
    const parent = new THREE.Group(), material = new THREE.MeshBasicMaterial(), bolts = [];
    const part = new PurlinTiePart({ section: tie, material,
      track: geometry => geometry });
    const u = new THREE.Vector3(solution.c, solution.s, 0), n = new THREE.Vector3(-solution.s, solution.c, 0);
    const transform = ewMatrix(layout.ew);
    try {
      part.build({ solution, ties: layout.purlinTies, parent, u, n,
        bolts: { add: (kind, point) => bolts.push(point.clone()) } });
      const rodIndex = layout.purlinTies.rods.length - 1, mesh = parent.children[rodIndex];
      const world = transform.clone().multiply(mesh.matrix);
      for (const [index, sp] of specs.purlinTie.entries()) {
        const boltIndex = rodIndex * solution.purlins.length + (index ? solution.purlins.length - 1 : 0);
        const actualHole = bolts[boltIndex].clone().addScaledVector(n, tie.t * .001).applyMatrix4(transform);
        near(mm(0, 0).applyMatrix4(sp.matrix), actualHole, '详图中心必须对应所选实际跨的檩条底面安装孔');
        const dim = sp.dims[0], dimEnd = mm(dim[2], dim[3]).applyMatrix4(sp.matrix);
        const centerY = tie.type === 'L' ? tie.f * .001 / 2 : 0;
        near(dimEnd, new THREE.Vector3(0, centerY, index).applyMatrix4(world), '首末端距必须对齐实体端面');
        assert.ok(Math.abs(dimEnd.distanceTo(actualHole) * 1000 - sp.endAllowance) < 1e-7);
        assert.ok(sp.leaders.some(leader => leader[3].includes(tie.name)));
        assert.ok(sp.leaders.some(leader => leader[3].includes('Ø14')));
        assert.equal(sp.bay, 2);
      }
    } finally {
      new Set(parent.children.map(mesh => mesh.geometry)).forEach(g => g.dispose());
      material.dispose();
    }
  }
});
