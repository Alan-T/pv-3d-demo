import { DEFAULTS, PRESET_BENCHMARKS } from '../config/presets.ts';
import { DrawingLayouts } from '../domain/layout-variants.ts';
import type { calculatePostTies } from '../domain/post-tie-layout.ts';
import { createReport } from '../domain/report.ts';
import { TIE_JOINT_TYPES } from '../model/joint-view-types.ts';
import { createRuntimeContext, type RuntimeContext } from '../viewer/runtime-context.ts';
import { selectedSlope } from '../viewer/roof-view.ts';

function describePostTieLengths({ rods, enabled }: ReturnType<typeof calculatePostTies>[number]) {
  const endSpans = new Set<number>();
  const middleSpans = new Set<number>();
  for (const { bay, length } of rods) {
    const group = bay === 0 || bay === enabled.length - 1 ? endSpans : middleSpans;
    group.add(length);
  }
  const groups: [string, Set<number>][] = [['首末跨', endSpans], ['中间跨', middleSpans]];
  return groups
    .filter(([, lengths]) => lengths.size)
    .map(([label, lengths]) => `${label} ${[...lengths].sort((a, b) => a - b).join(' / ')} mm`)
    .join(' · ');
}

type PostTieRow = ReturnType<typeof calculatePostTies>[number];
function describeSlopeTieLengths(left: PostTieRow, right?: PostTieRow) {
  const first = describePostTieLengths(left);
  if (!right) return first;
  const second = describePostTieLengths(right);
  return first === second ? first : `左坡 ${first || '无'}\n右坡 ${second || '无'}`;
}

// Vue receives plain snapshots. Three.js objects stay inside the scene runtime.
export function buildSnapshot(context: RuntimeContext, drawing: DrawingLayouts, viewLocked: boolean) {
  const { state, parameters, display } = context;
  const layout = state.layout;
  const pedestal = layout?.joints[0]?.pedestal;
  const selectedLayout = selectedSlope(state)?.layout ?? layout;
  return {
    parameters: structuredClone(parameters),
    roof: state.S?.roof ? { ...state.S.roof } : null,
    roofSide: state.roofSide,
    roofSpacingError: drawing.getRoofSpacingError(),
    activeLayoutId: drawing.activeId,
    layouts: structuredClone(drawing.layouts),
    display: { ...display },
    preset: state.preset,
    view: state.view,
    jointType: state.jointType,
    jointSel: state.jointSel,
    viewLocked,
    spliceAvailable: !!(layout?.cuts.positions.length && layout.purlinConnector),
    tieJointAvailable: Object.fromEntries(TIE_JOINT_TYPES.map(type =>
      [type, [0, 1].map(side => !!selectedLayout?.jointSpecs?.[type]?.[side])])),
    braceConnectorSpec: layout?.joints[0]?.specLabel ?? '',
    pedestalSpecs: pedestal ? { plate: pedestal.plateSpec, wing: pedestal.wingSpec } : null,
    bayCount: layout ? layout.zs.length - 1 : 0,
    frameCount: layout?.frames ?? 0,
    braceTieLengthDescription: layout?.braceTies.map(row =>
      `${row.rear ? '后' : '前'}斜撑 · 首末跨 ${row.endLength} mm · 中间跨 ${row.middleLength} mm`
    ).join('\n'),
    beamTieLengthDescription: layout?.beamTies.valid
      ? `首末跨 ${layout.beamTies.endLength} mm · 中间跨 ${layout.beamTies.middleLength} mm`
      : undefined,
    purlinTieCount: layout?.purlinTies.count ?? 0,
    purlinTieLength: layout?.purlinTies.count ? layout.purlinTies.length : null,
    purlinLength: layout?.purlinLen ?? 0,
    purlinCutError: layout?.cuts.error ?? '',
    postTies: layout?.postTies.map((row, index) => ({
      key: row.rear ? 'R' as const : 'F' as const,
      label: parameters.singlePost ? '' : row.rear ? '后排' : '前排',
      topOffset: Math.round(row.topOffset),
      holeRise: row.holeRise,
      enabled: [...row.enabled],
      lengthDescription: describeSlopeTieLengths(row, state.right?.layout.postTies[index]),
    })) ?? [],
    report: state.S && layout ? createReport(parameters, state.S, layout, PRESET_BENCHMARKS[state.preset], state.right) : null,
  };
}

export type DesignerSnapshot = ReturnType<typeof buildSnapshot>;

export function initialSnapshot() {
  return buildSnapshot(createRuntimeContext(), new DrawingLayouts(DEFAULTS), false);
}
