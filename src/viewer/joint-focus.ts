import { Color, DoubleSide, Mesh } from 'three';
import type { Material, Object3D, Texture } from 'three';
import type { JointRole, JointType } from '../model/joint-view-types.ts';

type Role = JointRole | 'context';
type Surface = Material & { color?: Color; emissive?: Color; roughness?: number; metalness?: number; map?: Texture | null };
type Appearance = 'solid' | 'cover' | 'context';
type MeshRecord = {
  mesh: Mesh; role: Role; material: Mesh['material']; castShadow: boolean; receiveShadow: boolean;
  context?: Mesh['material']; cover?: Mesh['material'];
};
type FocusGroups = { model: Object3D; modules: Object3D; postTies: Object3D; braceTies: Object3D; beamTies: Object3D; purlinTies: Object3D };
interface FocusOptions {
  track?: (material: Material) => Material;
  moduleCap?: Material;
}

// 正视、轴测和裁切封口共用同一份连接关系。中压块与边压块共用组件固定件。
const JOINT_PARTS: Record<JointType, readonly Role[]> = {
  pedestal: ['post', 'pedestal'],
  screw: ['post', 'screw'],
  foot: ['post', 'pile', 'brace', 'foot'],
  top: ['post', 'beam', 'top'],
  btop: ['brace', 'beam', 'btop'],
  clip: ['purlin', 'beam', 'clip'],
  mod: ['purlin', 'module', 'mod'],
  side: ['purlin', 'module', 'mod'],
  splice: ['purlin', 'purlinConnector', 'splice'],
  postTie: ['post', 'pile', 'postTie'],
  braceTie: ['brace', 'braceTie'],
  beamTie: ['beam', 'beamTie'],
  purlinTie: ['purlin', 'purlinTie'],
};

const CONTEXT_COLOR = new Color(0xc4cbd3);
const CONTEXT_OPACITY = 0.22;
const COVER_OPACITY = 0.45;

/** 按构件用途切换网格材质，保留共享的原始材质和贴图。 */
export function createJointFocus(groups: FocusGroups, { track = resource => resource, moduleCap }: FocusOptions = {}) {
  const records: MeshRecord[] = [];
  const variants = { context: new Map<Material, Material>(), cover: new Map<Material, Material>() };
  const capMaterials = new Map<Material, Map<Role, Material>>();
  const originalMaterials = new WeakMap<Material, Material>();
  let activeType: JointType | null = null;

  function appearance(role: Role): Appearance {
    if (!activeType) return 'solid';
    if (!JOINT_PARTS[activeType].includes(role)) return 'context';
    // 组件是封闭盒体，套板包住拼缝。保留本色，同时露出内部螺栓和接缝。
    if (role === 'module' || role === 'purlinConnector') return 'cover';
    return 'solid';
  }

  function roleOf(mesh: Object3D): Role {
    // 拉杆节点复用的抱箍及紧固件随整组拉杆显示。
    for (let object: Object3D | null = mesh; object; object = object.parent) {
      if (object === groups.postTies) return 'postTie';
      if (object === groups.braceTies) return 'braceTie';
      if (object === groups.beamTies) return 'beamTie';
      if (object === groups.purlinTies) return 'purlinTie';
      if (object === groups.modules) return 'module';
    }
    return mesh.userData.jointRole ?? 'context';
  }

  groups.model.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    records.push({ mesh, material: mesh.material, role: roleOf(mesh),
      castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow });
  });

  function compileProperty<K extends "transparent" | "side" | "map">(material: Surface, key: K, value: Surface[K]) {
    if (material[key] === value) return;
    material[key] = value;
    material.needsUpdate = true;
  }

  function syncMaterial(material: Surface, source: Surface, mode: Appearance, cap: boolean) {
    const muted = mode === 'context';
    material.visible = source.visible;
    if (source.color && material.color) material.color.copy(muted ? CONTEXT_COLOR : source.color);
    if (source.emissive && material.emissive) {
      material.emissive.copy(source.emissive);
      if (muted) material.emissive.setHex(0);
    }
    if ('roughness' in source) material.roughness = muted ? 0.9 : source.roughness;
    if ('metalness' in source) material.metalness = muted ? 0.05 : source.metalness;
    material.opacity = muted ? CONTEXT_OPACITY : mode === 'cover' ? COVER_OPACITY : source.opacity;
    material.depthWrite = mode === 'solid' && source.depthWrite;
    compileProperty(material, 'transparent', mode !== 'solid' || source.transparent);
    compileProperty(material, 'side', cap ? DoubleSide : source.side);
    // 封口没有原构件的 UV；背景组件也去掉电池片纹理，保留浅色外形。
    if (cap || muted) compileProperty(material, 'map', null);
  }

  function cloneMaterial(source: Material) {
    const material = track(source.clone());
    originalMaterials.set(material, source);
    return material;
  }

  function variant(source: Material, mode: 'context' | 'cover') {
    const cache = variants[mode];
    if (!cache.has(source)) cache.set(source, cloneMaterial(source));
    return cache.get(source)!;
  }

  /** 切换节点或坡面时还原材质与阴影。 */
  function restore() {
    if (!activeType) return;
    activeType = null;
    for (const record of records) {
      record.mesh.material = record.material;
      record.mesh.castShadow = record.castShadow;
      record.mesh.receiveShadow = record.receiveShadow;
    }
  }

  /** 封口独立材质按原材质及构件类型复用，随 apply 更新而不改变原构件材质。 */
  function materialFor(source: Material, mesh: Object3D) {
    source = originalMaterials.get(source) ?? source;
    const role = roleOf(mesh);
    const mode = appearance(role);
    if (role === 'module' && moduleCap && mode === 'cover') {
      syncMaterial(moduleCap, moduleCap, mode, true);
      return moduleCap;
    }
    if (!capMaterials.has(source)) capMaterials.set(source, new Map());
    const roles = capMaterials.get(source)!;
    if (!roles.has(role)) roles.set(role, cloneMaterial(source));
    const material = roles.get(role)!;
    syncMaterial(material, source, mode, true);
    return material;
  }

  function apply(type: JointType | null) {
    restore();
    activeType = type;
    if (activeType) {
      for (const record of records) {
        const mode = appearance(record.role);
        if (mode === 'solid') continue;
        record[mode] ??= Array.isArray(record.material)
          ? record.material.map(source => variant(source, mode)) : variant(record.material, mode);
        record.mesh.material = record[mode];
        record.mesh.castShadow = false;
        record.mesh.receiveShadow = false;
      }
      for (const mode of ['context', 'cover'] as const) {
        for (const [source, material] of variants[mode]) syncMaterial(material, source, mode, false);
      }
    }
    for (const [source, roles] of capMaterials) {
      for (const [role, material] of roles) syncMaterial(material, source, appearance(role), true);
    }
  }

  return { restore, apply, materialFor };
}
