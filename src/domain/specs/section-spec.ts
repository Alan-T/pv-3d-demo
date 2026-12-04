import type { LayoutPreset, MemberKey, MemberSections, NamedSection } from '../design-types.ts';
import { SECTION_LABEL, SECTION_LIB, TIE_SECTION_LIB } from '../../config/catalogs.ts';

export function isMemberKey(key: string): key is MemberKey {
  return Object.hasOwn(SECTION_LABEL, key);
}

type PostSection = MemberSections['postF'];

function parseChannel(name: string): PostSection | null {
  const match = /^C(\d+)\*(\d+)\*(\d+)\*(\d+(?:\.\d+)?)$/.exec(name);
  if (!match) return null;
  const [d, f, l, t] = match.slice(1).map(Number);
  if (![d, f, l, t].every(value => Number.isFinite(value) && value > 0)) return null;
  return { type: 'C', name, d, f, l, t };
}

/** 从截面规格字符串（如 C90*55*20*3.0、L35*35*1.6）解析截面尺寸。 */
export function parseSectionSpec(name: string): NamedSection {
  const channel = parseChannel(name);
  if (channel) return channel;
  const lMatch = /^L(\d+)\*(\d+)\*([\d.]+)$/.exec(name);
  if (lMatch) {
    const [, d, f, t] = lMatch;
    return { type: 'L', name, d: Number(d), f: Number(f), t: Number(t) };
  }
  throw new Error(`无效的截面规格：${name}`);
}

const isTie = (key: string) => key === 'postTie' || key === 'purlinTie';
const postSections = SECTION_LIB.map(parseSectionSpec)
  .filter((section): section is PostSection => section.type !== 'L');

/** 先按腹板选下一档，同档优先能套住立柱且尺寸接近的库存截面。 */
export function getDefaultPileSection(post: PostSection): PostSection {
  const larger = postSections.filter(section => section.d > post.d);
  if (!larger.length) return post;
  const fits = (pile: PostSection) => pile.d - 2 * pile.t >= post.d && pile.f - 2 * pile.t >= post.f;
  return larger.sort((a, b) =>
    a.d - b.d || Number(fits(b)) - Number(fits(a))
    || Math.abs(a.f - post.f) - Math.abs(b.f - post.f)
    || Math.abs(a.t - post.t) - Math.abs(b.t - post.t)
    || Math.abs(a.l - post.l) - Math.abs(b.l - post.l))[0];
}

export function getSectionSpec(name: string, key?: string): NamedSection | null {
  // 早期图纸曾保存库外生成的 C 型钢桩，读取时保留其原始尺寸。
  if (key === 'pileF' || key === 'pileR') return parseChannel(name);
  const exists = key ? (isTie(key) ? TIE_SECTION_LIB : SECTION_LIB).includes(name)
    : SECTION_LIB.includes(name) || TIE_SECTION_LIB.includes(name);
  return exists ? parseSectionSpec(name) : null;
}

export function getSectionLibrary(key: string): NamedSection[] {
  return (isTie(key) ? TIE_SECTION_LIB : SECTION_LIB).map(parseSectionSpec);
}

/** 从本次排布的规格名取得建模尺寸，标准构件用 C 型截面，拉杆也可用 L 型。 */
export function resolveMemberSections(members: LayoutPreset['members']): MemberSections {
  const keys = Object.keys(SECTION_LABEL) as MemberKey[];
  return Object.fromEntries(keys.map(key => {
    const name = members[key].section;
    const spec = getSectionSpec(name, key);
    if (!spec || (spec.type === 'L' && !isTie(key))) {
      throw new Error(`${SECTION_LABEL[key]}截面不存在：${name}`);
    }
    return [key, spec];
  })) as MemberSections;
}

export function normalizeSection(name: string) {
  return name.toLowerCase().replace(/[×＊*]/g, 'x').replace(/\s+/g, '');
}

export function findSection(key: MemberKey, text: string) {
  const query = normalizeSection(text);
  if (!query) return undefined;
  const library = getSectionLibrary(key);
  return library.find(section => normalizeSection(section.name) === query)
    ?? library.find(section => normalizeSection(section.name).includes(query));
}
