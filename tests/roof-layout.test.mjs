import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRESETS } from '../src/config/presets.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { createMemberLayout } from '../src/domain/member-layout.ts';
import { postCutLength, roofSpacing } from '../src/domain/roof-layout.ts';
import { layoutEW, solve } from '../src/domain/solve.ts';
import { getSectionSpec, resolveMemberSections } from '../src/domain/specs/section-spec.ts';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

function example(overrides = {}) {
  const p = {
    ...getPresetParameters(PRESETS.A), roofType: 1, innerPostSpacing: 2017,
    tilt: 10, span: 2900, modL: 2382, h0: 600, slopeNS: 5, braceHR: 350, ...overrides,
  };
  const sections = resolveMemberSections(PRESETS.A.layouts[0].members);
  sections.purlin = getSectionSpec('C80*50*15*2.0', 'purlin');
  return { p, sections, left: solve(p, sections), right: solve(p, sections, 'right') };
}

test('人字顶的 2017 内柱距对应 200 屋脊间隙，四个柱脚沿同一地面连续下降', () => {
  for (const slopeNS of [5, -5]) for (const alongSlope of [0, 1]) {
    const { p, left, right } = example({ slopeNS, alongSlope });
    const { mirrorX, ridgeGap, suggestedSpacing, moduleEndX } = left.roof;
    assert.equal(suggestedSpacing, 2017);
    assert.equal(Math.round(ridgeGap), 200);
    near(mirrorX - 2 * moduleEndX, ridgeGap);
    near(mirrorX - left.xr - right.xr, 2017);
    assert.deepEqual([left.sp, right.sp], [-0.05, 0.05]);
    assert.deepEqual([left.roof.side, right.roof.side], ['left', 'right']);
    assert.deepEqual([left.beamLen, Math.round(left.topF), Math.round(left.topR)], [4030, 682, 1194]);
    assert.deepEqual([Math.round(left.lenF), Math.round(left.lenR),
      postCutLength(right.lenR, left.lenR), postCutLength(right.lenF, left.lenF)], [2182, 2839, 2940, 2573]);
    for (const [s, side, drop] of [[left, 'F', 0], [left, 'R', 145], [right, 'R', 245.85], [right, 'F', 390.85]]) {
      near(s['g' + side], -drop);
      near(s['bot' + side], -drop - p.embed);
      near(s['len' + side], left['top' + side] + p.embed + drop);
    }
    near(left.gy(mirrorX / 2), right.gy(mirrorX / 2));
    assert.deepEqual(right.braceMembers, left.braceMembers);
  }
});

test('人字顶按实际截面反算间距，校验小于 1 mm 的组件重叠及梁端干涉', () => {
  for (const [preset, expected] of [[PRESETS.A, 1448], [PRESETS.B, 3259], [PRESETS.C, 4709]]) {
    const p = { ...getPresetParameters(preset), roofType: 1 };
    const sections = resolveMemberSections(preset.layouts[0].members);
    const { minSpacing, suggestedSpacing } = roofSpacing(p, sections);
    assert.equal(minSpacing, expected);
    p.innerPostSpacing = suggestedSpacing;
    assert.equal(Math.round(solve(p, sections).roof.ridgeGap), 200);
    p.innerPostSpacing = minSpacing - 1;
    const invalid = solve(p, sections);
    assert.ok(invalid.roof.ridgeGap < 0 && invalid.roof.ridgeGap > -1);
    assert.ok(invalid.warn.some(w => w.includes('屋脊组件重叠')));
    assert.equal(p.innerPostSpacing, minSpacing - 1);
    assert.equal(solve({ ...p, roofType: 0 }, sections).roof, null);
  }
  const { p, sections } = example({ tilt: 30, hole: 2182 });
  const { minSpacing } = roofSpacing(p, sections);
  const invalid = solve({ ...p, innerPostSpacing: minSpacing - 1 }, sections);
  assert.ok(invalid.roof.ridgeGap > 0 && invalid.roof.beamGap <= 0);
  assert.ok(invalid.warn.some(w => w.includes('斜梁端部干涉')));
});

test('人字顶分段时只加长下桩，灌注桩随地面下移，两坡上部安装孔保持镜像', () => {
  const { p, sections, left, right } = example({ pileFoundationType: 'a', pilePostSegmented: true, slopeEW: 5 });
  const ew = layoutEW(p, sections);
  const a = createMemberLayout(p, left, ew), b = createMemberLayout(p, right, ew);
  assert.deepEqual(b.postTies, a.postTies);
  for (const [i, delta] of [390.85, 100.85].entries()) {
    const front = a.joints[i], mirror = b.joints[i];
    near(mirror.splice.postLength, front.splice.postLength);
    near(mirror.splice.pileLength, front.splice.pileLength + delta);
    near(mirror.concretePile.centerY, front.concretePile.centerY - delta);
    near(mirror.concretePile.height, front.concretePile.height);
    const buried = mirror.pieces.filter(piece => piece.buried);
    assert.equal(buried.length, 1);
    near(buried[0].length, p.embed);
    near(buried[0].bottom + p.embed, i === 0 ? right.gF : right.gR);
  }
});

test('单立柱人字顶仅使用一对前柱，按两前柱之间的实际水平距离补坡高', () => {
  const p = { ...getPresetParameters(PRESETS.C), roofType: 1, innerPostSpacing: 4908, slopeNS: -5 };
  const sections = resolveMemberSections(PRESETS.C.layouts[0].members);
  const left = solve(p, sections), right = solve(p, sections, 'right');
  near(right.lenF - left.lenF, 4908 * 0.05);
  near(left.roof.mirrorX - left.xf - right.xf, 4908);
  for (const s of [left, right]) {
    assert.equal(s.xf, s.xr);
    assert.equal(s.outer, null);
    assert.equal(s.connections.length, 1);
  }
  assert.equal(solve({ ...p, roofType: 0 }, sections).sp, 0);
});
