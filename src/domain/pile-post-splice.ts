import { FIX } from '../config/engineering-rules.ts';
import type { MemberSections, ModelParameters, SharedParameters } from './design-types.ts';
import { BOLT_DIMENSIONS, JOINT_FASTENER_RULES, fastenerLabel } from './specs/fastener-spec.ts';

type PostSection = MemberSections['postF'];

export interface PostSplice {
  centerY: number;
  postBottom: number;
  pileTop: number;
  postLength: number;
  pileLength: number;
  pileSection: PostSection;
  pileWebOffset: number;
  sideStack: number;
}

export function hasSegmentedPiles(parameters: Pick<SharedParameters, 'pilePostSegmented' | 'pileFoundationType'>) {
  return Boolean(parameters.pilePostSegmented && ['a', 'b'].includes(parameters.pileFoundationType));
}

function postSplice(centerY: number, top: number, bottom: number, post: PostSection, pileSection: PostSection): PostSplice {
  const { endOffset } = FIX.pilePostSplice;
  const postBottom = centerY - endOffset, pileTop = centerY + endOffset;
  return { centerY, postBottom, pileTop, postLength: top - postBottom, pileLength: pileTop - bottom,
    pileSection, pileWebOffset: pileSection.t, sideStack: (pileSection.d - post.d) / 2 + post.t };
}

export function solvePostSplices(parameters: ModelParameters, sections: Pick<MemberSections, 'postF' | 'postR' | 'pileF' | 'pileR'>,
  frame: { topF: number; topR: number; botF: number; botR: number }, warnings: string[]) {
  if (!hasSegmentedPiles(parameters)) return null;
  const front = postSplice(parameters.braceHF, frame.topF, frame.botF, sections.postF, sections.pileF);
  const rear = parameters.singlePost ? front : postSplice(parameters.braceHR, frame.topR, frame.botR, sections.postR, sections.pileR);
  let canSplice = true;
  const fitWarnings: string[] = [];
  for (const [side, splice, top, bottom, post] of [
    [parameters.singlePost ? '' : '前', front, frame.topF, frame.botF, sections.postF], ['后', rear, frame.topR, frame.botR, sections.postR],
  ] as const) {
    if (parameters.singlePost && side === '后') continue;
    const pile = splice.pileSection;
    if (splice.pileTop > top || splice.postBottom < bottom) {
      warnings.push(`${side}柱的桩柱搭接段超出柱顶或桩底，当前按连续柱显示，请调整斜撑连接板标高。`);
      canSplice = false;
      continue;
    }
    if (pile.d < post.d) {
      warnings.push(`${side}桩腹板宽 ${pile.d} mm，小于${side}立柱的 ${post.d} mm，无法套住立柱。当前按连续柱显示，请调整${side}桩截面。`);
      canSplice = false;
      continue;
    }
    // 腹板贴合后，只有桩卷边伸入立柱宽度范围时，两者的翼缘宽度才会影响搭接。
    if (pile.d - 2 * pile.t < post.d) {
      fitWarnings.push(`${side}桩 ${pile.name} 与${side}立柱 ${post.name} 的搭接段有干涉：桩翼缘内净宽小于立柱腹板宽。请复核截面。`);
    } else if (pile.d / 2 - pile.l < post.d / 2 && pile.f - 2 * pile.t < post.f) {
      fitWarnings.push(`${side}桩 ${pile.name} 的卷边与${side}立柱 ${post.name} 的翼缘在搭接段内有干涉，请复核截面。`);
    }
    // 两翼各有侧栓，夹持厚度须计入外桩翼缘到内柱翼缘之间的间隙。
    const stack = splice.sideStack;
    const bolt = JOINT_FASTENER_RULES.pilePostSide;
    const { nutHeight, washerThickness, spring } = BOLT_DIMENSIONS[bolt.diameter];
    const maxGrip = bolt.length - 2 * washerThickness - spring.thickness - nutHeight;
    if (stack > maxGrip + 1e-6) {
      fitWarnings.push(`${side}桩侧面 ${fastenerLabel('pilePostSide')} 螺栓需夹持 ${Number(stack.toFixed(2))} mm，加上垫圈和螺母后长度不足（可夹持 ${Number(maxGrip.toFixed(2))} mm）。`);
    }
  }
  if (!canSplice) return null;
  warnings.push(...fitWarnings);
  return { front, rear };
}
