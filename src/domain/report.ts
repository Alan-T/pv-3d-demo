import type { ModelParameters, Section, RoundBarSection, PresetId } from './design-types.ts';
import { SURFACE_FINISH_OPTIONS } from '../config/catalogs.ts';
import { PRESET_BENCHMARKS, type PresetBenchmark } from '../config/presets.ts';
import { PURLIN_CUT_RULES, TIE_RULES } from '../config/engineering-rules.ts';
import { fastenerLabel, JOINT_FASTENER_RULES } from './specs/fastener-spec.ts';
import type { EWLayout, Solution } from './solve.ts';
import type { PostTieRow } from './post-tie-layout.ts';
import type { BraceTieRow } from './brace-tie-layout.ts';
import type { BeamTies } from './beam-tie-layout.ts';
import type { PurlinTies } from './purlin-tie-layout.ts';
import type { ClampSpec } from './specs/clamp-spec.ts';

type ReportLayout = EWLayout & {
  clampSpec: ClampSpec | null;
  postTies: PostTieRow[];
  braceTies: BraceTieRow[];
  beamTies: BeamTies;
  purlinTies: PurlinTies;
  joints: { plateCount: number; specLabel: string }[];
  purlinClip: { name: string };
  purlinConnector: { name: string } | null;
  counts: {
    clip: number;
    m16: number;
    m12: number;
    m8: number;
    m8c: number;
    postTieBolts: number;
    braceTieBolts: number;
    beamTieEnds: number;
    purlinTieBolts: number;
    spliceBolts: number;
    clamps: { mid: number; side: number } | null;
  };
};

function kgPerM(sec: Section | RoundBarSection) {
  if (sec.type === 'roundBar') return Math.PI * (sec.d / 2) ** 2 * 7.85 / 1000;
  const area = sec.type === 'L'
    ? sec.t * (sec.d + sec.f - sec.t)
    : sec.t * (sec.d + 2 * sec.f + 2 * sec.l) - 4 * sec.t * sec.t;
  return (area * 7.85) / 1000;
}

function computeSteelWeightKg(solution: Solution, layout: ReportLayout) {
  const { sections, outer, postSplices } = solution;
  const piles = !postSplices ? [] : solution.singlePost ? [postSplices.front] : [postSplices.front, postSplices.rear];
  const pileSteel = piles.reduce((sum, splice) => sum + splice.pileLength * kgPerM(splice.pileSection), 0);
  const frameSteel =
    pileSteel + solution.lenF * kgPerM(sections.postF) +
    (solution.singlePost ? 0 : solution.lenR * kgPerM(sections.postR)) +
    solution.beamLen * kgPerM(sections.beam) +
    solution.braceF * kgPerM(sections.braceF) +
    solution.braceR * kgPerM(sections.braceR) +
    (outer ? outer.members.reduce((sum, member) => sum + member.len * kgPerM(member.section), 0) : 0);

  return (
    (layout.frames * frameSteel) / 1000 +
    (solution.purlins.length * layout.purlinLen * kgPerM(sections.purlin)) / 1000 +
    layout.postTies.flatMap((row) => row.rods).reduce((sum, rod) => sum + (rod.length * kgPerM(sections.postTie)) / 1000, 0) +
    layout.braceTies.flatMap(row => row.rods).reduce((sum, rod) => sum + rod.length * kgPerM(sections.braceTie) / 1000, 0) +
    layout.beamTies.rods.reduce((sum, rod) => sum + rod.length * kgPerM(sections.beamTie) / 1000, 0) +
    (layout.purlinTies.count * layout.purlinTies.length * kgPerM(sections.purlinTie)) / 1000
  );
}

/** 与所选图纸核对；模型里没有的项（比如关掉外斜撑）显示 “—”。 */
function buildPresetChecks(solution: Solution, layout: ReportLayout, benchmark: PresetBenchmark) {
  if (solution.singlePost !== (benchmark.rearPostLength === undefined)) return [];
  const front = solution.singlePost ? '' : '前';
  const raw: [string, number, number][] = [
    ['斜梁长度', benchmark.beamLength, solution.beamLen],
    ['斜梁上端悬挑', benchmark.beamOverhang, solution.ovh],
    [solution.singlePost ? '立柱露出地面' : '前柱露出地面', benchmark.frontPostHeight, solution.topF],
    [solution.postSplices ? front + '桩底至柱顶' : (front || '立') + '柱总长', benchmark.frontPostLength, solution.topF - solution.botF],
  ];
  if (benchmark.rearPostHeight !== undefined && benchmark.rearPostLength !== undefined) {
    raw.push(
      [benchmark.rearPostHeightLabel ?? '后柱顶高', benchmark.rearPostHeight, solution.topR],
      [solution.postSplices ? '后桩底至柱顶' : '后柱总长', benchmark.rearPostLength, solution.topR - solution.botR],
    );
  }
  raw.push(
    ['前斜撑', benchmark.frontBrace, solution.braceF],
    ['后斜撑', benchmark.rearBrace, solution.braceR],
  );
  if (benchmark.frontOuterBrace !== undefined) raw.push(['前外斜撑', benchmark.frontOuterBrace, solution.outer?.braceOF ?? NaN]);
  if (benchmark.rearOuterBrace !== undefined) raw.push(['后外斜撑', benchmark.rearOuterBrace, solution.outer?.braceOR ?? NaN]);
  raw.push(
    ['檩条总长', benchmark.purlinLength, layout.purlinLen],
    ['檩条端部悬挑', benchmark.purlinOverhang, (layout.purlinLen - layout.spanEW) / 2],
  );
  for (const [index, spacing] of benchmark.purlinSpacings.entries()) {
    const actual = solution.purlins[index + 1] - solution.purlins[index];
    raw.push([`檩条间距 ${index + 1}-${index + 2}`, spacing, actual]);
  }

  return raw.map(([label, expected, value]) => {
    const actual = Number.isFinite(value) ? Math.round(value) : null;
    const delta = actual === null ? null : actual - expected;
    return { label, expected, actual, delta, matches: delta !== null && Math.abs(delta) <= 2 };
  });
}

type ReportRow = [label: string, value: string];

const roundToTenth = (value: number) => Math.round(value * 10) / 10;

function frameSpacingRows(parameters: ModelParameters, layout: ReportLayout): ReportRow[] {
  const { pitchEnd, pitch } = parameters;
  const { ew, frames, purlinLen, spanEW } = layout;
  const rows: ReportRow[] = [
    ['榀数（按组件列数）', `${frames} 榀（檩条两端悬挑 ${Math.round((purlinLen - spanEW) / 2)}）`],
    ['榀距 首末跨 / 中间跨', `${pitchEnd} / ${pitch}（总 ${Math.round(spanEW)}）`],
  ];
  if (ew.i) {
    rows.push(
      ['水平榀距 首末跨 / 中间跨', `${roundToTenth(pitchEnd * ew.ca)} / ${roundToTenth(pitch * ew.ca)}（总 ${Math.round(spanEW * ew.ca)}）`],
      ['相邻榀高差 首末跨 / 中间跨', `${roundToTenth(pitchEnd * ew.sa)} / ${roundToTenth(pitch * ew.sa)}（首末榀 ${Math.round(spanEW * ew.sa)}）`],
    );
  }
  return rows;
}

function tieRow(label: string, rods: { length: number }[]): ReportRow {
  const countsByLength = new Map<number, number>();
  for (const { length } of rods) {
    countsByLength.set(length, (countsByLength.get(length) ?? 0) + 1);
  }
  const summary = [...countsByLength].map(([length, count]) => `${length} mm × ${count}`).join('；');
  return [label, summary || '无'];
}

function postRows(solution: Solution, frames: number): ReportRow[] {
  if (solution.postSplices) {
    const rows: ReportRow[] = [];
    for (const [side, postSection, splice] of [
      [solution.singlePost ? '' : '前', solution.sections.postF, solution.postSplices.front],
      ['后', solution.sections.postR, solution.postSplices.rear],
    ] as const) {
      if (side === '后' && solution.singlePost) continue;
      rows.push(
        [side + '立柱', `${postSection.name} · ${Math.round(splice.postLength)} mm × ${frames}`],
        [side + '钢桩', `${splice.pileSection.name} · ${Math.round(splice.pileLength)} mm × ${frames}`],
      );
    }
    return rows;
  }
  const rows: ReportRow[] = [
    [solution.singlePost ? '立柱 总长（露出）' : '前柱 总长（露出）', `${Math.round(solution.lenF)}（${Math.round(solution.topF)}）× ${frames}`],
  ];
  if (!solution.singlePost) rows.push(['后柱 总长（顶高）', `${Math.round(solution.lenR)}（${Math.round(solution.topR)}）× ${frames}`]);
  return rows;
}

function frameMemberRows(solution: Solution, layout: ReportLayout): ReportRow[] {
  const { outer } = solution;
  const { frames } = layout;
  const rows: ReportRow[] = [
    ['斜梁', `${Math.round(solution.beamLen)} × ${frames}（两端悬挑 ${Math.round(solution.ovh)}）`],
    ...postRows(solution, frames),
    ['前 / 后斜撑', `${Math.round(solution.braceF)} / ${Math.round(solution.braceR)} × ${frames}`],
  ];
  for (const row of layout.braceTies) {
    if (row.rods.length) rows.push(tieRow(row.rear ? '后斜撑拉杆' : '前斜撑拉杆', row.rods));
  }
  for (const row of layout.postTies) {
    if (solution.singlePost && !row.rods.length) continue;
    rows.push(tieRow(solution.singlePost ? '立柱拉杆' : row.rear ? '后排立柱拉杆' : '前排立柱拉杆', row.rods));
  }
  if (layout.beamTies.count) {
    rows.push(tieRow(`斜梁拉杆（${solution.sections.beamTie.name}）`, layout.beamTies.rods));
  }
  if (outer) rows.push(['前 / 后外斜撑', `${Math.round(outer.braceOF)} / ${Math.round(outer.braceOR)} × ${frames}`]);
  return rows;
}

function hardwareRows(parameters: ModelParameters, layout: ReportLayout, rodDiameter: number): ReportRow[] {
  const { joints, counts } = layout;
  const plateCount = joints.reduce((sum, joint) => sum + joint.plateCount, 0) * layout.frames;
  const rows: ReportRow[] = [
    ['斜撑连接板', `${plateCount} 块 · ${joints[0].specLabel}`],
    ['檩托', `${counts.clip} 个（${layout.purlinClip.name}）`],
    [`${fastenerLabel('top')} 立柱连接螺栓`, `${counts.m16} 套`],
    [`M${JOINT_FASTENER_RULES.foot.diameter} 螺栓`, `${counts.m12} 套`],
  ];
  if (counts.braceTieBolts) rows.push([`其中斜撑拉杆 ${fastenerLabel('braceTie')}`, `${counts.braceTieBolts} 套`]);
  if (counts.postTieBolts || !parameters.singlePost) rows.push([`其中立柱拉杆 ${fastenerLabel('postTie')}`, `${counts.postTieBolts} 套（两面平垫，螺母侧弹垫）`]);
  rows.push([`其中檩条拉杆 ${fastenerLabel('purlinTie')}`, `${counts.purlinTieBolts} 套（Ø${2 * TIE_RULES.purlinTie.holeRadius}通孔）`]);
  if (counts.beamTieEnds) {
    const finish = SURFACE_FINISH_OPTIONS.find(item => item.value === parameters.roundRodFinish);
    const { sectorGasket, nutCount } = TIE_RULES.beamTie;
    rows.push(['斜梁拉杆扇形垫片', `${sectorGasket.spec} × ${counts.beamTieEnds} 件`]);
    rows.push(['斜梁拉杆紧固件', `M${rodDiameter} 大平垫、弹垫各 ${counts.beamTieEnds} 件，螺母 ${counts.beamTieEnds * nutCount} 颗`]);
    if (finish) rows.push(['圆钢拉杆表面处理', finish.label]);
  }
  if (counts.clamps && layout.clampSpec) {
    const spec = layout.clampSpec;
    rows.push(
      ['中压块', `${spec.mid.name} × ${counts.clamps.mid} 个`],
      ['边压块', `${spec.edge.name} × ${counts.clamps.side} 个`],
      [`${spec.bolt.name} 内六角螺栓`, `${counts.m8c} 套`],
    );
  } else {
    rows.push([`${fastenerLabel('module')} 组件安装螺栓`, `${counts.m8} 套`]);
  }
  return rows;
}

function purlinRows(layout: ReportLayout, purlinCount: number): ReportRow[] {
  const { cuts, purlinConnector, purlinTies } = layout;
  return [
    ['檩条切割（每根）', cuts.valid ? cuts.segments.map(segment => segment.length).join(' / ') + ` mm（缝${PURLIN_CUT_RULES.gap}）` : '无可行方案'],
    ['檩条连接件', purlinConnector ? `${purlinConnector.name}，${cuts.positions.length * purlinCount} 个；${fastenerLabel('splice')} ${layout.counts.spliceBolts} 套` : '未选择有效规格'],
    ['檩条', `${Math.round(layout.purlinLen)} × ${purlinCount}`],
    ['檩条拉杆', purlinTies.count ? `${purlinTies.length} mm × ${purlinTies.count} 套` : '无'],
  ];
}

export function createReport(parameters: ModelParameters, solution: Solution, layout: ReportLayout, preset: PresetBenchmark | PresetId) {
  const benchmark = typeof preset === 'string' ? PRESET_BENCHMARKS[preset] : preset;
  const moduleCount = parameters.rows * layout.cols;
  const rows: ReportRow[] = [
    ...frameSpacingRows(parameters, layout),
    ...frameMemberRows(solution, layout),
    ...hardwareRows(parameters, layout, solution.sections.beamTie.d),
    ...purlinRows(layout, solution.purlins.length),
    ['组件', `${moduleCount} 块（${parameters.rows} × ${layout.cols}）`],
    ['组件总功率', `${(moduleCount * parameters.modPower) / 1000} kWp`],
    ['组件总重', `${roundToTenth(moduleCount * parameters.modWeight)} kg`],
    ['钢材估重', `${Math.round(computeSteelWeightKg(solution, layout))} kg`],
    ['前沿实际离地', `${Math.round(solution.clearEdge)}`],
  ];
  if (!solution.singlePost) rows.push(['后柱处地面（相对 ±0）', `${solution.gR > 0 ? '+' : ''}${Math.round(solution.gR)}`]);

  return {
    title: `固定倾角 · ${solution.singlePost ? '单立柱' : '双立柱'} · 组件竖排 ${parameters.rows} 块${solution.outer ? ' · 带外斜撑' : ''}（单位 mm）`,
    warnings: [...solution.warn, ...layout.warn],
    rows,
    checks: buildPresetChecks(solution, layout, benchmark),
  };
}
