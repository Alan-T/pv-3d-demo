import type { AccessoryKey, LayoutMember, LayoutPreset, MemberKey, ModelParameters, ProjectInfo, SharedParameters } from './design-types.ts';
import { DUAL_POST_MEMBER_KEYS } from './design-types.ts';
import { BRACE_SWITCH_DEFAULTS } from '../config/engineering-rules.ts';
import { BEAM_TIE_SECTION_LIB, PEDESTAL_SPECS, SECTION_LABEL } from '../config/catalogs.ts';
import {
  clearOuterBraceParameters, getLayoutParameters, getLayoutRoofSpacing, initializeRoofSpacing, splitDrawingPreset,
  type StoredDrawingPreset, type StoredLayout,
} from './model-parameters.ts';
import { getDefaultPileSection, getSectionSpec, isMemberKey } from './specs/section-spec.ts';
import { reconcileLayout, updateBraceConnector } from './parameter-rules.ts';
import { getPurlinDimensions } from './solve.ts';
import { getMaxPurlinLength } from './purlin-cut.ts';
import { hasSegmentedPiles } from './pile-post-splice.ts';
import { getPedestalSpec, initializePedestal } from './concrete-pedestal.ts';

export { getLayoutParameters };

export type DrawingLayout = LayoutPreset & { id: string; label: string };
const memberKeys = Object.keys(SECTION_LABEL) as MemberKey[];
const dualPostKeys = new Set<MemberKey>(DUAL_POST_MEMBER_KEYS);
type DualPostMembers = Pick<LayoutPreset['members'], typeof DUAL_POST_MEMBER_KEYS[number]>;
type BraceSettings = Pick<SharedParameters, 'braceTopF' | 'braceTopR' | 'outer' | 'braceOutF' | 'braceOutR'>;
const pilePostPairs = [['pileF', 'postF'], ['pileR', 'postR']] as const;

export function getLayoutPart({ members, accessories }: LayoutPreset, key: string) {
  if (isMemberKey(key)) return members[key];
  return Object.hasOwn(accessories, key) ? accessories[key as AccessoryKey] : undefined;
}

function defaultPileMember(post: LayoutMember): LayoutMember {
  const section = getSectionSpec(post.section, 'postF');
  return { section: section && section.type !== 'L' ? getDefaultPileSection(section).name : '', material: post.material };
}

function normalizeLayout(stored: StoredLayout, sharedParameters: SharedParameters, defaults: WeakMap<LayoutMember, LayoutMember>) {
  const { members, sections, materials, accessories, quantity } = stored;
  const { purlinClip, purlinConnector, pedestalPlate, ...settings } = getLayoutParameters(stored, sharedParameters.singlePost);
  const normalizedMembers = {} as LayoutPreset['members'];
  for (const key of memberKeys) {
    if (sharedParameters.singlePost && dualPostKeys.has(key)) continue;
    normalizedMembers[key] = {
      section: members?.[key]?.section ?? sections?.[key] ?? '',
      material: members?.[key]?.material ?? materials?.[key] ?? '',
    };
  }
  for (const [pile, post] of pilePostPairs) {
    const column = normalizedMembers[post], steelPile = normalizedMembers[pile];
    if (!column || !steelPile) continue;
    const initial = defaultPileMember(column);
    if (!members?.[pile]?.section && !sections?.[pile]) {
      steelPile.section = initial.section;
    }
    if (members?.[pile]?.material == null && materials?.[pile] == null) {
      steelPile.material = initial.material;
    }
    defaults.set(steelPile, initial);
  }
  // 旧排布的圆钢规格由 Φ10 改名为 M10，保留已选材质。
  const { beamTie, braceTie } = normalizedMembers;
  if (!braceTie.section) braceTie.section = 'C50*30*10*1.6';
  if (members?.braceTie?.material == null && materials?.braceTie == null) braceTie.material = 'S420GD';
  if (!beamTie.section) beamTie.section = BEAM_TIE_SECTION_LIB[0];
  else if (beamTie.section === 'Φ10') beamTie.section = 'M10';
  if (members?.beamTie?.material == null && materials?.beamTie == null) beamTie.material = 'Q235B';

  const accessoryMaterial = (key: AccessoryKey) =>
    accessories?.[key]?.material ?? members?.[key]?.material ?? materials?.[key];
  const normalized = {
    ...settings, quantity, members: normalizedMembers,
    accessories: {
      purlinClip: { section: purlinClip, material: accessoryMaterial('purlinClip') ?? '' },
      purlinConnector: { section: purlinConnector, material: accessoryMaterial('purlinConnector') ?? '' },
      braceConnector: {
        section: '', // 根据当前排布重新匹配单块连接板规格。
        material: accessoryMaterial('braceConnector') ?? materials?.braceConnectorF ?? materials?.braceConnectorR ?? '',
      },
      pedestalPlate: { section: pedestalPlate, material: accessoryMaterial('pedestalPlate') ?? 'Q235B' },
      pedestalWing: { section: PEDESTAL_SPECS.wing, material: accessoryMaterial('pedestalWing') ?? 'Q235B' },
    },
  };
  updateBraceConnector(normalized, sharedParameters);
  return normalized;
}

export class DrawingLayouts {
  private readonly preset: StoredDrawingPreset;
  private readonly pileDefaults = new WeakMap<LayoutMember, LayoutMember>();
  private readonly dualPostMembers = new WeakMap<DrawingLayout, DualPostMembers>();
  private readonly manualPlates = new WeakSet<LayoutMember>();
  private inactiveBraceSettings?: BraceSettings;
  private savedEmbed!: number;
  private tradeTerm!: ProjectInfo['tradeTerm'];
  sharedParameters!: SharedParameters;
  layouts!: DrawingLayout[];
  activeId!: string;
  private nextId!: number;

  constructor(preset: StoredDrawingPreset) {
    this.preset = preset;
    this.reset();
  }

  reset() {
    const { layouts, sharedParameters } = splitDrawingPreset(structuredClone(this.preset));
    if (!layouts.length) throw new RangeError('每张图纸至少需要一种排布');
    this.tradeTerm = this.preset.tradeTerm;
    this.inactiveBraceSettings = undefined;
    this.savedEmbed = this.preset.embed || 1500;
    this.sharedParameters = sharedParameters;
    const defaultPlate = getPedestalSpec(sharedParameters.singlePost).plateSpec;
    this.layouts = layouts.map((layout, index) => {
      const normalized = normalizeLayout(layout, sharedParameters, this.pileDefaults);
      const plate = normalized.accessories.pedestalPlate;
      if (plate.section !== defaultPlate) this.manualPlates.add(plate);
      return { ...normalized, id: String(index + 1), label: `排布${index + 1}` };
    });
    this.activeId = this.layouts[0].id;
    this.nextId = this.layouts.length + 1;
  }

  get active() {
    return this.layouts.find(item => item.id === this.activeId)!;
  }

  getRoofSpacingError() {
    const { roofType, innerPostSpacing } = this.sharedParameters;
    if (roofType !== 1) return '';
    const conflicts = this.layouts.map(layout => ({
      label: layout.label, minSpacing: getLayoutRoofSpacing(this.sharedParameters, layout).minSpacing,
    })).filter(item => innerPostSpacing < item.minSpacing);
    if (!conflicts.length) return '';
    const labels = conflicts.map(item => item.label).join('、');
    const minimum = Math.max(...conflicts.map(item => item.minSpacing));
    return `${labels}屋脊处有干涉，内侧立柱间距至少为 ${minimum} mm。`;
  }

  private syncPileDefaults({ members }: LayoutPreset) {
    for (const [pileKey, postKey] of pilePostPairs) {
      const pile = members[pileKey], post = members[postKey];
      if (!pile || !post) continue;
      const previous = this.pileDefaults.get(pile);
      const next = defaultPileMember(post);
      // 截面和材质分别跟随上次默认值，手动指定的字段随排布保留。
      if (previous && pile.section === previous.section) pile.section = next.section;
      if (previous && pile.material === previous.material) pile.material = next.material;
      this.pileDefaults.set(pile, next);
    }
  }

  // 单柱、双柱的斜撑上孔位置分别记忆，切换后只保留当前体系实际使用的字段。
  private switchPostCount(single: boolean) {
    const shared = this.sharedParameters;
    const next: BraceSettings = this.inactiveBraceSettings ?? BRACE_SWITCH_DEFAULTS[single ? 'single' : 'dual'];
    const { braceTopF, braceTopR, outer, braceOutF, braceOutR } = shared;
    this.inactiveBraceSettings = { braceTopF, braceTopR, outer, braceOutF, braceOutR };
    shared.braceTopF = next.braceTopF;
    shared.braceTopR = next.braceTopR;
    if (single) clearOuterBraceParameters(shared);
    else {
      shared.outer = next.outer;
      shared.braceOutF = next.braceOutF;
      shared.braceOutR = next.braceOutR;
    }
    const defaultPlate = getPedestalSpec(single).plateSpec;
    for (const layout of this.layouts) {
      const { members, accessories } = layout;
      // 只让未选过底板的排布跟随柱型，保留手选规格和材质。
      if (!this.manualPlates.has(accessories.pedestalPlate)) accessories.pedestalPlate.section = defaultPlate;
      if (single) {
        const saved: DualPostMembers = {};
        for (const key of DUAL_POST_MEMBER_KEYS) {
          saved[key] = members[key];
          delete members[key];
        }
        this.dualPostMembers.set(layout, saved);
      } else {
        const saved = this.dualPostMembers.get(layout);
        members.postR = saved?.postR ?? { ...members.postF };
        members.pileR = saved?.pileR ?? { ...members.pileF };
        members.braceOF = saved?.braceOF ?? { ...members.braceF };
        members.braceOR = saved?.braceOR ?? { ...members.braceR };
        this.pileDefaults.set(members.pileR, defaultPileMember(members.postR));
      }
    }
  }

  purlinLength(layout: LayoutPreset) {
    return getPurlinDimensions({ ...this.sharedParameters, ...getLayoutParameters(layout) }).purlinLen;
  }

  getCutSettings() {
    return {
      lengths: this.layouts.map(layout => this.purlinLength(layout)),
      maxLength: this.sharedParameters.maxPurlin,
    };
  }

  refreshDerivedValues(previousCuts: ReturnType<DrawingLayouts['getCutSettings']>) {
    this.sharedParameters.maxPurlin = getMaxPurlinLength(this.tradeTerm, this.sharedParameters.otherFinish);
    const maxChanged = this.sharedParameters.maxPurlin !== previousCuts.maxLength;
    this.layouts.forEach((layout, index) => {
      const lengthChanged = Math.abs(this.purlinLength(layout) - previousCuts.lengths[index]) > 1e-6;
      reconcileLayout(layout, this.sharedParameters, maxChanged || lengthChanged);
    });
  }

  // 面板和标注可能在同一帧内编辑后切换排布，先保存当前参数。
  captureParameters(parameters: Partial<ModelParameters>, tradeTerm = this.tradeTerm) {
    const previousCuts = this.getCutSettings();
    const wasSingle = this.sharedParameters.singlePost;
    const wasSegmented = hasSegmentedPiles(this.sharedParameters);
    const wasPedestal = this.sharedParameters.pileFoundationType === 'c';
    if (!wasPedestal) this.savedEmbed = this.sharedParameters.embed;
    this.tradeTerm = tradeTerm;
    const active = this.active;
    const local = getLayoutParameters(active);
    for (const [key, value] of Object.entries(structuredClone(parameters))) {
      if (key === 'maxPurlin') continue;
      if (key === 'pedestalPlate') {
        const plate = active.accessories.pedestalPlate;
        if (typeof value === 'string' && value !== plate.section && getPedestalSpec(wasSingle, value).plateSpec === value) {
          plate.section = value;
          this.manualPlates.add(plate);
        }
      } else if (key === 'purlinClip' || key === 'purlinConnector') {
        if (typeof value === 'string') active.accessories[key].section = value;
      }
      else if (Object.hasOwn(local, key)) Object.assign(active, { [key]: value });
      else if (Object.hasOwn(this.sharedParameters, key)) Object.assign(this.sharedParameters, { [key]: value });
    }
    if (wasSingle !== this.sharedParameters.singlePost) this.switchPostCount(this.sharedParameters.singlePost);
    if (wasPedestal && this.sharedParameters.pileFoundationType !== 'c' && !this.sharedParameters.embed) {
      this.sharedParameters.embed = this.savedEmbed;
    }
    initializePedestal(this.sharedParameters);
    initializeRoofSpacing(this.sharedParameters, this.layouts);
    if (!wasSegmented && hasSegmentedPiles(this.sharedParameters)) {
      for (const layout of this.layouts) this.syncPileDefaults(layout);
    }
    this.refreshDerivedValues(previousCuts);
  }

  getModelParameters() {
    return structuredClone({ ...this.sharedParameters, ...getLayoutParameters(this.active) });
  }

  select(id: string) {
    if (id === this.activeId || !this.layouts.some(item => item.id === id)) return false;
    this.activeId = id;
    return true;
  }

  add() {
    const id = String(this.nextId++);
    const copy = { ...structuredClone(this.active), id, label: `排布${this.layouts.length + 1}`, quantity: 1 };
    if (this.manualPlates.has(this.active.accessories.pedestalPlate)) this.manualPlates.add(copy.accessories.pedestalPlate);
    const saved = this.dualPostMembers.get(this.active);
    if (saved) this.dualPostMembers.set(copy, structuredClone(saved));
    this.syncPileDefaults(copy);
    this.layouts.push(copy);
    this.activeId = id;
  }

  remove(id: string) {
    const index = this.layouts.findIndex(item => item.id === id);
    if (index < 0 || this.layouts.length === 1) return false;
    this.layouts.splice(index, 1);
    for (let i = index; i < this.layouts.length; i++) {
      this.layouts[i].label = `排布${i + 1}`;
    }
    if (id === this.activeId) this.activeId = this.layouts[Math.min(index, this.layouts.length - 1)].id;
    return true;
  }

  setQuantity(value: number | string) {
    const count = Number(value);
    if (Number.isSafeInteger(count) && count > 0) this.active.quantity = count;
    return this.active.quantity;
  }

  setSection(key: string, name: string) {
    if (!isMemberKey(key) || !getSectionSpec(name, key)) return;
    const layout = this.active;
    const part = layout.members[key];
    if (!part) return;
    part.section = name;
    if (key === 'postF' || key === 'postR') this.syncPileDefaults(layout);
    updateBraceConnector(layout, this.sharedParameters);
  }

  setMaterialGrade(key: string, value: string) {
    const layout = this.active;
    const part = getLayoutPart(layout, key);
    if (!part) return undefined;
    if (typeof value === 'string') part.material = value.trim();
    if (key === 'postF' || key === 'postR') this.syncPileDefaults(layout);
    return part.material;
  }
}
