import { FIX, TIE_RULES } from '../config/engineering-rules.ts';
import type { MemberHole, MemberSections } from './design-types.ts';

// 双立柱体系：一套拉杆贯通所有檩条，在每跨中点布置，取整余量平分到两端。
// 对应二维 TopView.vue 的 rodL / rods / CC_PurlinBraceQty。
export function calculatePurlinTies({ mode, selected = [], purlins, framePositions, sections }: {
  mode: string; selected?: number[]; purlins: number[]; framePositions: number[];
  sections: Pick<MemberSections, 'purlinTie' | 'purlin'>;
}) {
  const first = purlins[0], last = purlins[purlins.length - 1];
  const length = Math.round(last - first + 2 * FIX.purlinTieEdge);
  const edge = (length - (last - first)) / 2;
  const start = first - edge;
  // 各跨共用同一套孔位，station 沿梁量取，along 从拉杆端头量取。
  const { purlin, purlinTie } = sections;
  const angle = purlinTie.type === 'L';
  const radius = TIE_RULES.purlinTie.holeRadius;
  const mounts = purlins.map(station => ({ station, along: station - start, radius }));
  const holes: MemberHole[] = mounts.map(({ along, radius }) => ({ face: angle ? 'legY' : 'web', along, radius }));
  const rods = [];
  for (let bay = 0; bay < framePositions.length - 1; bay++) {
    const enabled = mode === 'all' || (mode === 'inner' && bay > 0 && bay < framePositions.length - 2) ||
      (mode === 'custom' && selected?.[bay] === 1);
    if (!enabled) continue;
    rods.push({ bay, z: (framePositions[bay] + framePositions[bay + 1]) / 2 });
  }
  return { start, length, edge, radius, mounts, holes, rods, count: rods.length,
    offset: angle ? purlinTie.f / 2 : 0, stack: purlin.t + purlinTie.t };
}

export type PurlinTies = ReturnType<typeof calculatePurlinTies>;
