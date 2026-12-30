import type { AccessoryKey, LayoutMember, LayoutPreset, MemberKey, ModelParameters, ProjectInfo, SharedParameters } from './design-types.ts';
import { DUAL_POST_MEMBER_KEYS, POST_CONNECTOR_KEYS, SCREW_ACCESSORY_KEYS } from './design-types.ts';
import { BRACE_SWITCH_DEFAULTS, FOUNDATION_EMBED_DEFAULTS } from '../config/engineering-rules.ts';
import { FOUNDATION_MEMBER_DEFAULTS, PEDESTAL_SPECS, SECTION_LABEL, TIE_MEMBER_DEFAULTS } from '../config/catalogs.ts';
import {
  clearOuterBraceParameters, getLayoutParameters, getLayoutRoofSpacing, initializeRoofSpacing, splitDrawingPreset,
  type StoredDrawingPreset, type StoredLayout,
} from './model-parameters.ts';
import { getDefaultPileSection, getSectionSpec, isMemberKey } from './specs/section-spec.ts';
import { reconcileLayout, updatePostConnectors } from './parameter-rules.ts';
import { getPurlinDimensions } from './solve.ts';
import { getMaxPurlinLength } from './purlin-cut.ts';
import { hasSegmentedPiles } from './pile-post-splice.ts';
import { getPedestalSpec, initializePedestal } from './concrete-pedestal.ts';

export { getLayoutParameters };

export type DrawingLayout = LayoutPreset & { id: string; label: string };
const memberKeys = Object.keys(SECTION_LABEL) as MemberKey[];
const dualPostKeys = new Set<MemberKey>(DUAL_POST_MEMBER_KEYS);
type DualPostMembers = Pick<LayoutPreset['members'], typeof DUAL_POST_MEMBER_KEYS[number]>;
type FoundationMembers = Pick<LayoutPreset['members'], 'postF' | 'postR' | 'pileF' | 'pileR' | 'postTie'>
  & Pick<LayoutPreset['accessories'], typeof POST_CONNECTOR_KEYS[number]>;
type BraceSettings = Pick<SharedParameters, 'braceTopF' | 'braceTopR' | 'outer' | 'braceOutF' | 'braceOutR'>;
const pilePostPairs = [['pileF', 'postF'], ['pileR', 'postR']] as const;
const screwMemberPairs = [['postF', 'postR'], ['pileF', 'pileR']] as const;

export function getLayoutPart({ members, accessories }: LayoutPreset, key: string) {
  if (isMemberKey(key)) return members[key];
  return Object.hasOwn(accessories, key) ? accessories[key as AccessoryKey] : undefined;
}

function defaultPileMember(post: LayoutMember): LayoutMember {
  const section = getSectionSpec(post.section, 'postF');
  return {
    section: section ? getDefaultPileSection(section).name : '',
    material: section?.type === 'tube' ? FOUNDATION_MEMBER_DEFAULTS.screw.pileMaterial : post.material,
  };
}

function defaultFoundationMembers(screw: boolean): FoundationMembers {
  const { post, postTie } = screw ? FOUNDATION_MEMBER_DEFAULTS.screw : FOUNDATION_MEMBER_DEFAULTS.standard;
  return { postF: { ...post }, pileF: defaultPileMember(post), postTie: { ...postTie } };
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
  for (const key of ['braceTie', 'beamTie'] as const) {
    const tie = normalizedMembers[key];
    if (!tie.section) tie.section = TIE_MEMBER_DEFAULTS[key].section;
    if (members?.[key]?.material == null && materials?.[key] == null) tie.material = TIE_MEMBER_DEFAULTS[key].material;
  }
  // 旧排布的圆钢规格由 Φ10 改名为 M10，保留已选材质。
  if (normalizedMembers.beamTie.section === 'Φ10') normalizedMembers.beamTie.section = 'M10';

  const accessoryMaterial = (key: AccessoryKey) =>
    accessories?.[key]?.material ?? members?.[key]?.material ?? materials?.[key];
  const normalized: LayoutPreset = {
    ...settings, quantity, members: normalizedMembers,
    accessories: {
      purlinClip: { section: purlinClip, material: accessoryMaterial('purlinClip') ?? '' },
      purlinConnector: { section: purlinConnector, material: accessoryMaterial('purlinConnector') ?? '' },
      pedestalPlate: { section: pedestalPlate, material: accessoryMaterial('pedestalPlate') ?? PEDESTAL_SPECS.defaultMaterial },
      pedestalWing: { section: PEDESTAL_SPECS.wing, material: accessoryMaterial('pedestalWing') ?? PEDESTAL_SPECS.defaultMaterial },
    },
  };
  const braceMaterial = accessoryMaterial('braceConnector');
  if (sharedParameters.pileFoundationType === 'd' && getSectionSpec(normalizedMembers.postF.section, 'postF', true)) {
    // 旧螺旋桩排布共用一份抱箍材质，首次加载时分别赋给 A、B。
    for (const key of SCREW_ACCESSORY_KEYS) {
      const material = accessoryMaterial(key) ?? (key === 'hoopA' || key === 'hoopB' ? braceMaterial : undefined);
      if (material != null) normalized.accessories[key] = { section: '', material };
    }
  } else {
    normalized.accessories.braceConnector = {
      section: '', material: braceMaterial ?? materials?.braceConnectorF ?? materials?.braceConnectorR ?? '',
    };
  }
  return normalized;
}

export class DrawingLayouts {
  private readonly preset: StoredDrawingPreset;
  private readonly pileDefaults = new WeakMap<LayoutMember, LayoutMember>();
  private readonly dualPostMembers = new WeakMap<DrawingLayout, DualPostMembers>();
  private readonly inactiveFoundations = new WeakMap<DrawingLayout, FoundationMembers>();
  private readonly manualPlates = new WeakSet<LayoutMember>();
  private inactiveBraceSettings?: BraceSettings;
  private savedEmbed!: number;
  private screwEmbed!: number;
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
    const { pileFoundationType, embed } = this.preset;
    this.savedEmbed = pileFoundationType !== 'd' && embed ? embed : FOUNDATION_EMBED_DEFAULTS.standard;
    this.screwEmbed = pileFoundationType === 'd' ? embed : FOUNDATION_EMBED_DEFAULTS.screw;
    this.sharedParameters = sharedParameters;
    const defaultPlate = getPedestalSpec(sharedParameters.singlePost).plateSpec;
    this.layouts = layouts.map((layout, index) => {
      const normalized = normalizeLayout(layout, sharedParameters, this.pileDefaults);
      const plate = normalized.accessories.pedestalPlate;
      if (plate.section !== defaultPlate) this.manualPlates.add(plate);
      const item = { ...normalized, id: String(index + 1), label: `排布${index + 1}` };
      // 旧图纸可选螺旋桩，但只保存了普通 C 型立柱。保留这些规格供切回时使用。
      if (sharedParameters.pileFoundationType === 'd' && !getSectionSpec(item.members.postF.section, 'postF', true)) {
        this.switchFoundationMembers(item, true);
      }
      updatePostConnectors(item, sharedParameters);
      return item;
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

  // 单柱时后侧构件暂存在当前排布中，切回双柱后仍应保留联动修改。
  private membersForEdit(layout: DrawingLayout) {
    if (this.sharedParameters.pileFoundationType !== 'd' || !this.sharedParameters.singlePost) return layout.members;
    return { ...layout.members, ...this.dualPostMembers.get(layout) };
  }

  private setPartField(key: string, part: LayoutMember, field: keyof LayoutMember, value: string) {
    const layout = this.active;
    part[field] = value;
    if (this.sharedParameters.pileFoundationType === 'd') {
      // 前后分别存储，只同步本次编辑的字段，柱和桩各自联动。
      const members = this.membersForEdit(layout);
      for (const [front, rear] of screwMemberPairs) {
        if (key !== front && key !== rear) continue;
        const paired = members[key === front ? rear : front];
        if (paired) paired[field] = value;
      }
    }
    if (key === 'postF' || key === 'postR') this.syncPileDefaults(layout);
  }

  private syncPileDefaults(layout: DrawingLayout) {
    const members = this.membersForEdit(layout);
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

  // 只交换与基础关联的构件。单柱状态下也要交换暂存的后柱、后桩。
  private switchFoundationMembers(layout: DrawingLayout, screw: boolean) {
    const { members } = layout;
    const hidden = this.dualPostMembers.get(layout) ?? {};
    const next = this.inactiveFoundations.get(layout) ?? defaultFoundationMembers(screw);
    const saved: FoundationMembers = {
      postF: members.postF, pileF: members.pileF, postTie: members.postTie,
      postR: members.postR ?? hidden.postR, pileR: members.pileR ?? hidden.pileR,
    };
    for (const key of POST_CONNECTOR_KEYS) {
      const current = layout.accessories[key];
      if (current) saved[key] = current;
      if (next[key]) layout.accessories[key] = next[key];
      else delete layout.accessories[key];
    }
    this.inactiveFoundations.set(layout, saved);
    members.postF = next.postF;
    members.pileF = next.pileF;
    members.postTie = next.postTie;
    if (this.sharedParameters.singlePost) {
      hidden.postR = next.postR;
      hidden.pileR = next.pileR;
      this.dualPostMembers.set(layout, hidden);
    } else {
      members.postR = next.postR ?? { ...next.postF };
      members.pileR = next.pileR ?? { ...next.pileF };
    }
    this.syncPileDefaults(layout);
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
    const previousFoundation = this.sharedParameters.pileFoundationType;
    const wasScrew = previousFoundation === 'd';
    if (wasScrew) this.screwEmbed = this.sharedParameters.embed;
    else if (previousFoundation !== 'c') this.savedEmbed = this.sharedParameters.embed;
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
    const screw = this.sharedParameters.pileFoundationType === 'd';
    if (wasScrew !== screw) {
      for (const layout of this.layouts) this.switchFoundationMembers(layout, screw);
    }
    if (wasScrew !== screw || previousFoundation === 'c') {
      this.sharedParameters.embed = screw ? this.screwEmbed : this.savedEmbed;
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
    const inactive = this.inactiveFoundations.get(this.active);
    if (inactive) this.inactiveFoundations.set(copy, structuredClone(inactive));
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
    if (!isMemberKey(key)) return;
    const section = getSectionSpec(name, key, this.sharedParameters.pileFoundationType === 'd');
    if (!section) return;
    const layout = this.active;
    const part = layout.members[key];
    if (!part) return;
    this.setPartField(key, part, 'section', section.name);
    updatePostConnectors(layout, this.sharedParameters);
  }

  setMaterialGrade(key: string, value: string) {
    const layout = this.active;
    const part = getLayoutPart(layout, key);
    if (!part) return undefined;
    if (key === 'pileSeal') return part.material;
    if (typeof value === 'string') this.setPartField(key, part, 'material', value.trim());
    return part.material;
  }
}
