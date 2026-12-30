import type { ModelParameters, Section, RoundBarSection, TubeSection, PresetId } from './design-types.ts';
import { SECTOR_GASKET_SPEC, SURFACE_FINISH_OPTIONS } from '../config/catalogs.ts';
import { PRESET_BENCHMARKS, type PresetBenchmark } from '../config/presets.ts';
import { PURLIN_CUT_RULES, TIE_RULES } from '../config/engineering-rules.ts';
import type { FrameJoints } from './frame-joints.ts';
import { fastenerLabel, hingeBeamLabel, JOINT_FASTENER_RULES, type FastenerSpec } from './specs/fastener-spec.ts';
import { screwBaseParts } from './specs/screw-base-spec.ts';
import type { EWLayout, Solution } from './solve.ts';
import { postCutLength } from './roof-layout.ts';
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
  joints: Pick<FrameJoints['joints'][number], 'plateCount' | 'specLabel' | 'pedestal'>[];
  purlinClip: { name: string };
  purlinConnector: { name: string } | null;
  counts: {
    clip: number;
    m16: number;
    m12: number;
    m10: number;
    m8: number;
    m8c: number;
    postTieBolts: number;
    postTieEnds: number;
    postTieHoops: number;
    braceTieBolts: number;
    beamTieEnds: number;
    purlinTieBolts: number;
    spliceBolts: number;
    clamps: { mid: number; side: number } | null;
  };
};
type ReportSlope = { solution: Solution; layout: ReportLayout };

function kgPerM(sec: Section | RoundBarSection | TubeSection) {
  if (sec.type === 'roundBar') return Math.PI * (sec.d / 2) ** 2 * 7.85 / 1000;
  if (sec.type === 'tube') return Math.PI * (sec.d - sec.t) * sec.t * 7.85 / 1000;
  const area = sec.type === 'L'
    ? sec.t * (sec.d + sec.f - sec.t)
    : sec.t * (sec.d + 2 * sec.f + 2 * sec.l) - 4 * sec.t * sec.t;
  return (area * 7.85) / 1000;
}

function computeSteelWeightKg(solution: Solution, layout: ReportLayout) {
  const { sections, outer, postSplices } = solution;
  const piles = !postSplices ? [] : solution.singlePost ? [postSplices.front] : [postSplices.front, postSplices.rear];
  const pileSteel = piles.reduce((sum, splice) => sum + splice.pileLength * kgPerM(splice.pileSection), 0)
    + (solution.screwPiles ?? []).reduce((sum, pile) => sum + pile.length * kgPerM(pile.pileSection), 0);
  const frameSteel =
    pileSteel + solution.lenF * kgPerM(sections.postF) +
    (solution.singlePost ? 0 : solution.lenR * kgPerM(sections.postR)) +
    solution.beamLen * kgPerM(sections.beam) +
    solution.braceF * kgPerM(sections.braceF) +
    solution.braceR * kgPerM(sections.braceR) +
    (outer ? outer.members.reduce((sum, member) => sum + member.cutLength * kgPerM(member.section), 0) : 0);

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
    [solution.singlePost ? '立柱露出地面' : '前柱露出地面', benchmark.frontPostHeight, solution.screwPiles?.[0].topLevel ?? solution.topF],
    [solution.postSplices ? front + '桩底至柱顶' : (front || '立') + '柱总长', benchmark.frontPostLength, solution.topF - solution.botF],
  ];
  if (benchmark.rearPostHeight !== undefined && benchmark.rearPostLength !== undefined) {
    raw.push(
      [benchmark.rearPostHeightLabel ?? '后柱顶高', benchmark.rearPostHeight, solution.screwPiles?.[1]?.topLevel ?? solution.topR],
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
    const actual = Number.isFinite(value) ? (Number.isInteger(expected) ? Math.round(value) : roundToTenth(value)) : null;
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

function postRows(solution: Solution, frames: number, slope = '', left = solution): ReportRow[] {
  const front = solution.singlePost ? slope : slope ? slope + '外' : '前';
  const rear = slope ? slope + '内' : '后';
  if (solution.screwPiles) {
    const rows: ReportRow[] = [];
    for (const pile of solution.screwPiles) {
      const side = pile.rear ? rear : front;
      const length = pile.rear ? postCutLength(solution.lenR, left.lenR) : postCutLength(solution.lenF, left.lenF);
      rows.push(
        [side + '立柱', `${pile.postSection.name} · ${length} mm × ${frames}`],
        [side + '螺旋桩', `${pile.pileSection.name} · ${pile.length} mm × ${frames}（插入 ${pile.insert} mm）`],
      );
    }
    return rows;
  }
  if (solution.postSplices) {
    const rows: ReportRow[] = [];
    for (const [side, postSection, splice, reference] of [
      [front, solution.sections.postF, solution.postSplices.front, left.postSplices?.front],
      [rear, solution.sections.postR, solution.postSplices.rear, left.postSplices?.rear],
    ] as const) {
      if (side === rear && solution.singlePost) continue;
      rows.push(
        [side + '立柱', `${postSection.name} · ${Math.round(splice.postLength)} mm × ${frames}`],
        [side + '钢桩', `${splice.pileSection.name} · ${postCutLength(splice.pileLength, reference?.pileLength)} mm × ${frames}`],
      );
    }
    return rows;
  }
  const firstLabel = front + (solution.singlePost ? '立柱' : '柱');
  const lengthF = postCutLength(solution.lenF, left.lenF);
  if (solution.pedestal) {
    const rows: ReportRow[] = [[firstLabel + '净长', `${lengthF} mm × ${frames}`]];
    if (!solution.singlePost) rows.push([rear + '柱净长', `${postCutLength(solution.lenR, left.lenR)} mm × ${frames}`]);
    return rows;
  }
  const exposedF = lengthF - (solution.gF - solution.botF);
  const rows: ReportRow[] = [
    [firstLabel + ' 总长（露出）', `${lengthF}（${Math.round(exposedF)}）× ${frames}`],
  ];
  if (!solution.singlePost) {
    const lengthR = postCutLength(solution.lenR, left.lenR);
    const height = slope ? lengthR - (solution.gR - solution.botR) : solution.topR;
    rows.push([rear + (slope ? '柱 总长（露出）' : '柱 总长（顶高）'), `${lengthR}（${Math.round(height)}）× ${frames}`]);
  }
  return rows;
}

function frameMemberRows(slopes: ReportSlope[]): ReportRow[] {
  const { solution, layout } = slopes[0];
  const { outer } = solution;
  const frames = slopes.reduce((total, slope) => total + slope.layout.frames, 0);
  const rows: ReportRow[] = [
    ['斜梁', `${Math.round(solution.beamLen)} × ${frames}（两端悬挑 ${Math.round(solution.ovh)}）`],
    ...slopes.flatMap((slope, i) => postRows(slope.solution, slope.layout.frames, slopes.length > 1 ? ['左', '右'][i] : '', solution)),
    ['前 / 后斜撑', `${Math.round(solution.braceF)} / ${Math.round(solution.braceR)} × ${frames}`],
  ];
  // 两坡的柱脚标高不同，按各自生成的拉杆实际料长合并数量。
  for (const [index, row] of layout.braceTies.entries()) {
    const rods = slopes.flatMap(slope => slope.layout.braceTies[index].rods);
    if (rods.length) rows.push(tieRow(row.rear ? '后斜撑拉杆' : '前斜撑拉杆', rods));
  }
  for (const [index, row] of layout.postTies.entries()) {
    const rods = slopes.flatMap(slope => slope.layout.postTies[index].rods);
    if (solution.singlePost && !rods.length) continue;
    rows.push(tieRow(solution.singlePost ? '立柱拉杆' : row.rear ? '后排立柱拉杆' : '前排立柱拉杆', rods));
  }
  const beamTies = slopes.flatMap(slope => slope.layout.beamTies.rods);
  if (beamTies.length) {
    rows.push(tieRow(`斜梁拉杆（${solution.sections.beamTie.name}）`, beamTies));
  }
  if (outer) rows.push(['前 / 后外斜撑', `${Math.round(outer.braceOF)} / ${Math.round(outer.braceOR)} × ${frames}`]);
  return rows;
}

function pedestalRows(slopes: ReportSlope[]): ReportRow[] {
  const base = slopes[0].layout.joints[0].pedestal;
  if (!base) return [];
  const sizes = new Map<string, number>();
  let total = 0;
  for (const { layout } of slopes) {
    for (const { pedestal } of layout.joints) {
      if (!pedestal) continue;
      const size = `${pedestal.width}*${pedestal.depth}*${pedestal.height}`;
      sizes.set(size, (sizes.get(size) ?? 0) + layout.frames);
      total += layout.frames;
    }
  }
  return [
    ['水泥台桩', [...sizes].map(([size, count]) => `${size} × ${count} 座`).join('；')],
    ['柱脚底板', `${base.plateSpec} × ${total} 块`],
    ['柱脚加强筋', `${base.wingSpec} × ${total * 3} 块`],
  ];
}

function screwHardwareRows(slopes: ReportSlope[], counts: ReportLayout['counts']): ReportRow[] {
  // 每柱一个铰链连接器和一副斜撑抱箍，每个圆钢杆端另配一副拉杆抱箍。
  type Pile = NonNullable<Solution['screwPiles']>[number];
  type KitCount = Pick<Pile, 'hinge' | 'hoop'> & { posts: number; ends: number };
  const byDiameter = new Map<number, KitCount>();
  const seals = new Map<string, number>();
  let piles = 0, blades = 0, pads = 0, setBolts = 0;
  for (const { solution, layout } of slopes) {
    for (const [i, pile] of (solution.screwPiles ?? []).entries()) {
      piles += layout.frames;
      blades += pile.bladeStarts.length * layout.frames;
      const { hinge, hoop, postSection, baseKit, baseMount } = pile;
      pads += baseMount.through.angles.length * layout.frames;
      setBolts += baseMount.set.angles.length * layout.frames;
      // 桩口垫圈按完整规格统计，桩柱不兼容时不计入垫圈。
      if (baseKit.seal) seals.set(baseKit.seal.spec, (seals.get(baseKit.seal.spec) ?? 0) + layout.frames);
      const kit = byDiameter.get(postSection.d) ?? { hinge, hoop, posts: 0, ends: 0 };
      kit.posts += layout.frames;
      kit.ends += layout.postTies[i].hoops.length;
      byDiameter.set(postSection.d, kit);
    }
  }
  const total = piles + counts.postTieHoops;
  const kits = [...byDiameter.values()];
  const ties = kits.filter(kit => kit.ends > 0);
  function hoopRows(label: string, groups: KitCount[], count: 'posts' | 'ends'): ReportRow[] {
    return (['A', 'B'] as const).map(half => [
      `${label} ${half}`, groups.map(k => `${k.hoop.halves[half]} × ${k[count]} 件`).join('；'),
    ]);
  }
  const { blade, pad } = screwBaseParts;
  // 每根桩一颗对穿栓。两类螺栓各配一颗螺母，垫片按建模使用的装配规则统计。
  const throughBolts = piles;
  let washers = 0, springs = 0;
  function countWashers(rule: FastenerSpec, count: number) {
    if (rule.headWasher) washers += count;
    if (rule.nutWasher !== false) washers += count;
    if (rule.spring) springs += count;
  }
  countWashers(JOINT_FASTENER_RULES.screwSet, setBolts);
  countWashers(JOINT_FASTENER_RULES.screwThrough, throughBolts);
  const sealRows: ReportRow[] = seals.size ? [
    ['桩口 EPDM 橡胶垫圈', [...seals].map(([spec, count]) => `${spec} × ${count} 件`).join('；')],
  ] : [];
  const rows: ReportRow[] = [
    ['立柱连接螺旋桩套件', `${piles} 套`],
    ...sealRows,
    ['螺旋桩叶片', `${blade.spec} × ${blades} 片`],
    ['对穿孔加强板', `${pad.spec} × ${pads} 块`],
    ['桩口 M12 五金', `螺母 ${setBolts + throughBolts} 件，平垫 ${washers} 件，弹垫 ${springs} 件`],
    ['铰链连接器', kits.map(k => `${k.hinge.spec} × ${k.posts} 件`).join('；')],
    ['铰链连接器梁侧螺栓', kits.map(k => `${hingeBeamLabel(k.hinge.beamBolt)} × ${2 * k.posts} 套`).join('；')],
    ['铰链连接器 M10 五金', `大平垫 ${counts.m10 * 2} 件，弹垫、螺母各 ${counts.m10} 件`],
    ['铰链连接器 M12 五金', `平垫 ${piles * 2} 件，弹垫、螺母各 ${piles} 件`],
    ...hoopRows('斜撑抱箍', kits, 'posts'),
    ['抱箍配套五金', `M12 平垫 ${total * 4} 件，弹垫、螺母各 ${total * 2} 件`],
    ['M12 螺栓', `${counts.m12} 套`],
    [`其中抱箍 ${fastenerLabel('postHoop')}`, `${total * 2} 套（斜撑 ${piles * 2}，拉杆 ${counts.postTieHoops * 2}）`],
    [`其中桩口顶紧 ${fastenerLabel('screwSet')}`, `${setBolts} 套`],
    [`其中桩柱对穿 ${fastenerLabel('screwThrough')}`, `${throughBolts} 套`],
  ];
  for (const { hinge, posts } of kits) rows.push([`其中柱顶铰接 ${fastenerLabel(hinge.postBolt)}`, `${posts} 套`]);
  if (counts.postTieEnds) {
    rows.push(
      ...hoopRows('立柱拉杆抱箍', ties, 'ends'),
      ['立柱拉杆连接件', ties.map(k => `${k.hoop.tieConnector} × ${k.ends} 件`).join('；')],
      ['立柱拉杆紧固件', `M10 大平垫、弹垫、螺母各 ${counts.postTieEnds * 2} 件`],
    );
  }
  return rows;
}

function hardwareRows(parameters: ModelParameters, slopes: ReportSlope[], rodDiameter: number): ReportRow[] {
  const { layout } = slopes[0];
  const { joints } = layout;
  const plateCount = slopes.reduce((total, { layout }) =>
    total + layout.joints.reduce((sum, joint) => sum + joint.plateCount, 0) * layout.frames, 0);
  const counts = { ...layout.counts };
  for (const { layout: other } of slopes.slice(1)) {
    for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
      if (key !== 'clamps') counts[key] += other.counts[key];
    }
    if (counts.clamps && other.counts.clamps) {
      counts.clamps = { mid: counts.clamps.mid + other.counts.clamps.mid, side: counts.clamps.side + other.counts.clamps.side };
    }
  }
  const clipRow: ReportRow = ['檩托', `${counts.clip} 个（${layout.purlinClip.name}）`];
  const rows: ReportRow[] = slopes[0].solution.screwPiles ? [clipRow, ...screwHardwareRows(slopes, counts)] : [
    ...pedestalRows(slopes),
    ['斜撑连接板', `${plateCount} 块 · ${joints[0].specLabel}`],
    clipRow,
    [`${fastenerLabel('top')} 立柱连接螺栓`, `${counts.m16} 套`],
    [`M${JOINT_FASTENER_RULES.foot.diameter} 螺栓`, `${counts.m12} 套`],
  ];
  if (counts.braceTieBolts) rows.push([`其中斜撑拉杆 ${fastenerLabel('braceTie')}`, `${counts.braceTieBolts} 套`]);
  if (!slopes[0].solution.screwPiles && (counts.postTieBolts || !parameters.singlePost)) rows.push([`其中立柱拉杆 ${fastenerLabel('postTie')}`, `${counts.postTieBolts} 套（两面平垫，螺母侧弹垫）`]);
  rows.push([`其中檩条拉杆 ${fastenerLabel('purlinTie')}`, `${counts.purlinTieBolts} 套（Ø${2 * TIE_RULES.purlinTie.holeRadius}通孔）`]);
  if (counts.beamTieEnds) {
    const { nutCount } = TIE_RULES.beamTie;
    rows.push(['斜梁拉杆扇形垫片', `${SECTOR_GASKET_SPEC} × ${counts.beamTieEnds} 件`]);
    rows.push(['斜梁拉杆紧固件', `M${rodDiameter} 大平垫、弹垫各 ${counts.beamTieEnds} 件，螺母 ${counts.beamTieEnds * nutCount} 颗`]);
  }
  if (counts.beamTieEnds || counts.postTieEnds) {
    const finish = SURFACE_FINISH_OPTIONS.find(item => item.value === parameters.roundRodFinish);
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

function purlinRows(slopes: ReportSlope[]): ReportRow[] {
  const { layout } = slopes[0];
  const purlinCount = slopes.reduce((total, { solution }) => total + solution.purlins.length, 0);
  const tieCount = slopes.reduce((total, { layout }) => total + layout.purlinTies.count, 0);
  const spliceBolts = slopes.reduce((total, { layout }) => total + layout.counts.spliceBolts, 0);
  const { cuts, purlinConnector, purlinTies } = layout;
  return [
    ['檩条切割（每根）', cuts.valid ? cuts.segments.map(segment => segment.length).join(' / ') + ` mm（缝${PURLIN_CUT_RULES.gap}）` : '无可行方案'],
    ['檩条连接件', purlinConnector ? `${purlinConnector.name}，${cuts.positions.length * purlinCount} 个；${fastenerLabel('splice')} ${spliceBolts} 套` : '未选择有效规格'],
    ['檩条', `${Math.round(layout.purlinLen)} × ${purlinCount}`],
    ['檩条拉杆', tieCount ? `${purlinTies.length} mm × ${tieCount} 套` : '无'],
  ];
}

function collectWarnings(slopes: ReportSlope[]) {
  const warnings = slopes.map(({ solution, layout }) => [...solution.warn, ...layout.warn]);
  if (warnings.length === 1) return warnings[0];
  const [left, right] = warnings.map(messages => new Set(messages));
  return [...new Set(warnings.flat())].map(message =>
    left.has(message) && right.has(message) ? message : (left.has(message) ? '左坡 · ' : '右坡 · ') + message);
}

export function createReport(parameters: ModelParameters, solution: Solution, layout: ReportLayout,
  preset: PresetBenchmark | PresetId, right: ReportSlope | null = null) {
  const benchmark = typeof preset === 'string' ? PRESET_BENCHMARKS[preset] : preset;
  const slopes = [{ solution, layout }];
  if (right) slopes.push(right);
  const moduleCount = parameters.rows * layout.cols * slopes.length;
  const steelWeight = slopes.reduce((weight, slope) => weight + computeSteelWeightKg(slope.solution, slope.layout), 0);
  const rows: ReportRow[] = [
    ...frameSpacingRows(parameters, layout),
    ...frameMemberRows(slopes),
    ...hardwareRows(parameters, slopes, solution.sections.beamTie.d),
    ...purlinRows(slopes),
    ['组件', `${moduleCount} 块（${parameters.rows} × ${layout.cols}${right ? ' × 2 坡' : ''}）`],
    ['组件总功率', `${(moduleCount * parameters.modPower) / 1000} kWp`],
    ['组件总重', `${roundToTenth(moduleCount * parameters.modWeight)} kg`],
    ['钢材估重', `${Math.round(steelWeight)} kg`],
  ];
  if (right && solution.roof) {
    rows.unshift(['内侧立柱间距', String(parameters.innerPostSpacing)], ['屋脊间隙', String(Math.round(solution.roof.ridgeGap))]);
    rows.push(['左 / 右前沿实际离地', `${Math.round(solution.clearEdge)} / ${Math.round(right.solution.clearEdge)}`]);
    const levels = solution.singlePost
      ? [solution.gF, right.solution.gF] : [solution.gF, solution.gR, right.solution.gR, right.solution.gF];
    rows.push(['柱位地面标高（从左至右）', levels.map(value => Math.round(value * 100) / 100).join(' / ')]);
  } else {
    rows.push(['前沿实际离地', `${Math.round(solution.clearEdge)}`]);
    if (!solution.singlePost) rows.push(['后柱处地面（相对 ±0）', `${solution.gR > 0 ? '+' : ''}${roundToTenth(solution.gR)}`]);
  }

  return {
    title: `固定倾角 · ${solution.singlePost ? '单立柱' : '双立柱'} · ${right ? '人字顶 · 每坡' : ''}组件竖排 ${parameters.rows} 块${solution.outer ? ' · 带外斜撑' : ''}（单位 mm）`,
    warnings: collectWarnings(slopes),
    rows,
    checks: right ? [] : buildPresetChecks(solution, layout, benchmark),
  };
}
