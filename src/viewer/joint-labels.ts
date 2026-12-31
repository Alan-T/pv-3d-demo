import { fastenerLabel, JOINT_FASTENER_RULES, type FastenerSpec, type JointFastenerKind } from '../domain/specs/fastener-spec.ts';

function withCount(text: string, count: number) {
  return count > 1 ? `${text} ×${count}` : text;
}

/** 直接沿用物料规格中的 *，数量另用 × 表示。 */
export function partLabel(name: string, spec: string, count = 1) {
  return withCount(`${name} ${spec.replaceAll('×', '*')}`, count);
}

/** 螺栓按安装规则读取规格和头型，桩口两类螺栓按连接用途区分。 */
export function boltLabel(kind: JointFastenerKind, count = 1) {
  const rule: FastenerSpec = JOINT_FASTENER_RULES[kind];
  let name = rule.headType === 'socket' ? '内六角螺栓' : '外六角螺栓';
  if (kind === 'screwSet') name = '顶紧螺栓';
  if (kind === 'screwThrough') name = '对穿螺栓及螺母';
  return withCount(`${fastenerLabel(kind)} ${name}`, count);
}
