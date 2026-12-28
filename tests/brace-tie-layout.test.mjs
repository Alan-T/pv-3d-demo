import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { PRESETS } from '../src/config.ts';
import { braceTieDirections, calculateBraceTies } from '../src/domain/brace-tie-layout.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { layoutEW, solve } from '../src/domain/solve.ts';
import { MM, V } from '../src/model/geometry/core.ts';
import { BracePart } from '../src/model/parts/brace.ts';
import { BraceTiePart } from '../src/model/parts/brace-tie.ts';

function fixture(changes = {}) {
  const p = { ...getPresetParameters(PRESETS.C), ...changes };
  const sections = resolveMemberSections(PRESETS.C.layouts[0].members);
  const s = solve(p, sections), ew = layoutEW(p, sections);
  const rows = calculateBraceTies(p, s, ew);
  return { s, ew, rows };
}

test('单立柱锤入桩按 Deal3 料长计算，首末跨镜像，前后各一根', () => {
  const { rows } = fixture();
  assert.deepEqual(rows.map(row => [row.endLength, row.middleLength]), [[3490, 3680], [3590, 3770]]);
  for (const row of rows) {
    assert.equal(row.warning, '');
    assert.deepEqual(row.rods.map(r => [r.bay, r.direction]), [[0, 1], [9, -1]]);
    assert.ok(row.rods.every(rod => rod.length === row.endLength));
    assert.equal(row.holesByFrame.flat().length, 4);
    assert.notEqual(row.rods[0].edge, row.rods[1].edge, '东西坡使前后两跨的实际孔距不同');
  }
});

test('单跨不重复，自定义可反向，连续跨同端安装错开翼缘，关闭后不留孔', () => {
  assert.deepEqual(braceTieDirections('ends', [], 1), [1]);
  assert.deepEqual(braceTieDirections('all', [], 4), [1, 1, -1, -1]);
  const { rows } = fixture({ braceTies: 'custom', braceTieSpans: [0, -1, 1] });
  for (const row of rows) {
    assert.deepEqual(row.rods.map(r => [r.bay, r.direction, r.length]), [[1, -1, row.middleLength], [2, 1, row.middleLength]]);
    assert.equal(new Set(row.holesByFrame[2].map(h => h.face)).size, 2);
  }
  for (const change of [{ singlePost: false }, { braceTieEnabled: false }, { braceTies: 'none' }]) {
    for (const row of fixture(change).rows) {
      assert.deepEqual(row.rods, []);
      assert.deepEqual(row.holesByFrame.flat(), []);
    }
  }
});

test('东西坡和桩柱分段下，斜撑翼缘孔、拉杆腹板孔和 M12 螺栓同轴', t => {
  const { s, ew, rows } = fixture({ pilePostSegmented: true, slopeEW: -8.75 });
  const material = new MeshBasicMaterial(), warnings = [];
  const track = item => { t.after(() => item.dispose()); return item; };
  t.after(() => material.dispose());
  for (const [i, row] of rows.entries()) {
    const model = new Group(), parent = new Group(), calls = [];
    const node = s.braceMembers[i];
    new BracePart({ node, material, track }).build({
      S: s, layout: { ...ew, braceTies: rows, warn: warnings }, model,
      zw: s.postWebZ, u: new Vector3(s.c, s.s, 0), bolts: { add() {} },
    });
    model.children.forEach((mesh, index) => {
      const z = ew.zs[index];
      mesh.matrix.setPosition(new Vector3().setFromMatrixPosition(mesh.matrix)
        .add(V(0, z * ew.ew.sa, z * (ew.ew.ca - 1))));
    });
    new BraceTiePart({ section: s.sections.braceTie, material, track }).build({
      row, parent, warnings, bolts: { add: (kind, pos, axis, up, stack) => calls.push({ kind, pos, axis, up, stack }) },
    });
    model.updateMatrixWorld(true);
    parent.updateMatrixWorld(true);
    assert.equal(calls.length, 4);
    for (const [j, rod] of row.rods.entries()) {
      const tie = parent.children[j];
      const axis = new Vector3().setFromMatrixColumn(tie.matrix, 2);
      assert.ok(Math.abs(axis.length() / MM - rod.length) < 1e-6);
      for (const [k, mount] of [rod.start, rod.end].entries()) {
        const { kind, pos, up, axis, stack } = calls[2 * j + k];
        assert.equal(kind, 'braceTie');
        assert.equal(stack, node.section.t + s.sections.braceTie.t);
        const brace = model.children[mount.frame];
        const ray = offset => new Raycaster(pos.clone().addScaledVector(axis, -.01).addScaledVector(up, offset * MM), axis, 0, .02);
        for (const mesh of [brace, tie]) {
          assert.equal(ray(0).intersectObject(mesh).length, 0);
          assert.ok(ray(9).intersectObject(mesh).length > 0);
        }
      }
    }
  }
  assert.deepEqual(warnings, []);
});
