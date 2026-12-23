// node --import tsx scripts/benchmark-bracket.mjs
// 无 DOM、无 WebGL。比较同一设计器中切换倾角后的求解、装配与世界矩阵更新耗时。
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { PRESETS } from '../src/config.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { createBracket } from '../src/model/bracket.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { MemberGeometryCache } from '../src/model/parts/structural-member.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createSceneController } from '../src/viewer/scene.ts';
import { createView } from '../src/viewer/view.ts';

const preset = PRESETS.B;
const sections = resolveMemberSections(preset.layouts[0].members);
const params = {
  ...getPresetParameters(preset), cols: 60, pilePostSegmented: true, slopeEW: 5,
  postTieF: 'all', postTieR: 'all', beamTieEnabled: true, beamTies: 'all', purlinTies: 'all',
  braceOutF: 600, braceOutR: 600,
};

function benchmark(fix) {
  const context = createRuntimeContext();
  const memberCache = new MemberGeometryCache();
  const scene = createSceneController();
  const materials = createMaterials(context, scene);
  const { sectionRange } = createView(context, scene, materials);
  const times = [];
  let stats;
  try {
    for (let i = 0; i < 16; i++) {
      const start = performance.now();
      const partOptions = createPartOptions({
        sections, materials: materials.M, connections: { plates: braceConnectorPlates },
        geometry: { modMats: materials.modMats, memberCache }, track: context.track,
      });
      const { model, layout, groups } = memberCache.rebuild(() => createBracket({ ...params, fix, tilt: params.tilt + i % 2 }, {
        sections, partOptions, solvers: { solve, layoutEW }, sectionRange,
      }));
      model.updateMatrixWorld(true);
      if (i >= 4) times.push(performance.now() - start);

      assert.ok(layout.cuts.valid && layout.cuts.positions.length > 0);
      assert.equal(layout.beamTies.count, 2 * layout.bays.length);
      assert.equal(layout.purlinTies.count, layout.bays.length);
      assert.equal(layout.counts.m8 + layout.counts.m8c, 2 * params.rows * (fix === 'bolt' ? 2 * params.cols : params.cols + 1));
      for (const cap of groups.caps) cap.visible = false;
      let meshes = 0, batches = 0;
      model.traverseVisible(obj => {
        if (!obj.isMesh) return;
        meshes++;
        // 按材质分组估算全部入镜的主场景批次，不含阴影、标注与剖切封口。
        batches += Array.isArray(obj.material) ? obj.geometry.groups.length : 1;
      });
      stats = { fix, frames: layout.frames, meshes, batches, bolts: layout.counts.m12 + layout.counts.m16 + layout.counts.m8 + layout.counts.m8c };
      for (const resource of context.disposables) resource.dispose();
      context.disposables.length = 0;
    }
    times.sort((a, b) => a - b);
    return { ...stats, medianMs: +((times[5] + times[6]) / 2).toFixed(2) };
  } finally {
    memberCache.dispose();
    materials.disposeMaterials();
  }
}

console.table(['clamp', 'bolt'].map(benchmark));
