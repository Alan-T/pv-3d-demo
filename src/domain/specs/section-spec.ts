import type { LayoutPreset, MemberKey, MemberSections, NamedSection, RoundBarSection, TubeSection } from '../design-types.ts';
import { BEAM_TIE_SECTION_LIB, FOUNDATION_MEMBER_DEFAULTS, SCREW_TUBE_PAIRS, SECTION_LABEL, SECTION_LIB, TIE_SECTION_LIB } from '../../config/catalogs.ts';

export function isMemberKey(key: string): key is MemberKey {
  return Object.hasOwn(SECTION_LABEL, key);
}

type Channel = MemberSections['beam'];
type CatalogSection = NamedSection | RoundBarSection | TubeSection;

function parseChannel(name: string): Channel | null {
  const match = /^C(\d+)\*(\d+)\*(\d+)\*(\d+(?:\.\d+)?)$/.exec(name);
  if (!match) return null;
  const [d, f, l, t] = match.slice(1).map(Number);
  if (![d, f, l, t].every(value => Number.isFinite(value) && value > 0)) return null;
  return { type: 'C', name, d, f, l, t };
}

function parseTube(name: string): TubeSection | null {
  const tube = /^[φΦ](\d+(?:\.\d+)?)\*(\d+(?:\.\d+)?)$/.exec(name);
  if (!tube) return null;
  const [d, t] = tube.slice(1).map(Number);
  if (!Number.isFinite(d) || t <= 0 || 2 * t >= d) return null;
  return { type: 'tube', name, d, f: d, l: 0, t };
}

/** 从截面规格字符串（如 C90*55*20*3.0、L35*35*1.6、φ60*2.0、M10）解析截面尺寸。 */
export function parseSectionSpec(name: string): CatalogSection {
  const profile = parseChannel(name) ?? parseTube(name);
  if (profile) return profile;
  const round = /^M(\d+(?:\.\d+)?)$/.exec(name);
  if (round && Number(round[1]) > 0) return { type: 'roundBar', name, d: Number(round[1]) };
  const lMatch = /^L(\d+)\*(\d+)\*([\d.]+)$/.exec(name);
  if (lMatch) {
    const [, d, f, t] = lMatch;
    return { type: 'L', name, d: Number(d), f: Number(f), t: Number(t) };
  }
  throw new Error(`无效的截面规格：${name}`);
}

const tubePosts = SCREW_TUBE_PAIRS.map(pair => pair.post);
const tubePiles = SCREW_TUBE_PAIRS.map(pair => pair.pile);
const pilesByPostDiameter = new Map(SCREW_TUBE_PAIRS.map(pair => [parseTube(pair.post)!.d, parseTube(pair.pile)!]));

function sectionNames(key: string, screwPile: boolean) {
  if (screwPile && (key === 'postF' || key === 'postR')) return tubePosts;
  if (screwPile && (key === 'pileF' || key === 'pileR')) return tubePiles;
  if (key === 'beamTie' || (screwPile && key === 'postTie')) return BEAM_TIE_SECTION_LIB;
  if (key === 'postTie' || key === 'purlinTie') return TIE_SECTION_LIB;
  return SECTION_LIB;
}

const postSections = SECTION_LIB.map(parseChannel).filter(section => section !== null);

/** 圆管按立柱外径配桩。C 型钢先按腹板选下一档，同档优先能套住立柱且尺寸接近的规格。 */
export function getDefaultPileSection(post: MemberSections['postF']): MemberSections['pileF'] {
  if (post.type === 'tube') {
    const pile = pilesByPostDiameter.get(post.d);
    if (!pile) throw new Error(`缺少适用于 ${post.name} 立柱的螺旋桩规格`);
    return pile;
  }
  const larger = postSections.filter(section => section.d > post.d);
  if (!larger.length) return post;
  const fits = (pile: Channel) => pile.d - 2 * pile.t >= post.d && pile.f - 2 * pile.t >= post.f;
  return larger.sort((a, b) =>
    a.d - b.d || Number(fits(b)) - Number(fits(a))
    || Math.abs(a.f - post.f) - Math.abs(b.f - post.f)
    || Math.abs(a.t - post.t) - Math.abs(b.t - post.t)
    || Math.abs(a.l - post.l) - Math.abs(b.l - post.l))[0];
}

export function getSectionSpec<K extends MemberKey>(name: string, key: K, screwPile?: boolean): NonNullable<MemberSections[K]> | null;
export function getSectionSpec(name: string, key?: string, screwPile?: boolean): CatalogSection | null;
export function getSectionSpec(name: string, key?: string, screwPile = /^[φΦ]/.test(name)): CatalogSection | null {
  // 早期图纸曾保存库外生成的 C 型钢桩，读取时保留其原始尺寸。
  if (!screwPile && (key === 'pileF' || key === 'pileR')) return parseChannel(name);
  name = name.replace(/^Φ/, 'φ');
  const exists = key ? sectionNames(key, screwPile).includes(name)
    : SECTION_LIB.includes(name) || TIE_SECTION_LIB.includes(name) || BEAM_TIE_SECTION_LIB.includes(name)
      || tubePosts.includes(name) || tubePiles.includes(name);
  return exists ? parseSectionSpec(name) : null;
}

export function getSectionLibrary(key: string, screwPile = false): CatalogSection[] {
  return sectionNames(key, screwPile).map(parseSectionSpec);
}

// 求解器直接切换基础时，与排布共用默认圆管、配桩规则和立柱拉杆。
const screw = FOUNDATION_MEMBER_DEFAULTS.screw;
const defaultPost = getSectionSpec(screw.post.section, 'postF', true);
const defaultPostTie = getSectionSpec(screw.postTie.section, 'postTie', true);
if (defaultPost?.type !== 'tube' || defaultPostTie?.type !== 'roundBar') throw new Error('螺旋桩默认立柱或拉杆规格无效');
export const DEFAULT_SCREW_SECTIONS = {
  post: defaultPost, pile: getDefaultPileSection(defaultPost), postTie: defaultPostTie,
};

/** 按本次排布的构件类型和规格库取得建模尺寸。 */
export function resolveMemberSections(members: LayoutPreset['members']): MemberSections {
  const screwPile = /^[φΦ]/.test(members.postF.section);
  const keys = (Object.keys(SECTION_LABEL) as MemberKey[]).filter(key =>
    (key !== 'braceOF' && key !== 'braceOR') || members[key]);
  return Object.fromEntries(keys.map(key => {
    // 单柱排布只存前柱和前桩。旧的通用截面计算接口仍提供只读的后侧尺寸。
    const member = key === 'postR' ? members.postR ?? members.postF
      : key === 'pileR' ? members.pileR ?? members.pileF : members[key];
    const name = member?.section ?? '';
    const spec = getSectionSpec(name, key, screwPile);
    if (!spec) {
      throw new Error(`${SECTION_LABEL[key]}截面不存在：${name}`);
    }
    return [key, spec];
  })) as MemberSections;
}

export function normalizeSection(name: string) {
  return name.toLowerCase().replace(/[×＊*]/g, 'x').replace(/\s+/g, '');
}

export function findSection(key: MemberKey, text: string, screwPile = false) {
  const query = normalizeSection(text);
  if (!query) return undefined;
  const library = getSectionLibrary(key, screwPile);
  return library.find(section => normalizeSection(section.name) === query)
    ?? library.find(section => normalizeSection(section.name).includes(query));
}
