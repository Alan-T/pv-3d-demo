import { Mesh, Plane, type BufferGeometry, type Material, type Matrix4, type Object3D, type Vector3 } from 'three';
import type { MemberHole } from '../../domain/design-types.ts';
import { addMember, EZ, MM } from '../geometry/core.ts';
import { createMemberGeometry } from '../geometry/drilled-section-geometry.ts';
import { createPlateWithHoles, type PlateSegmentSpec } from '../geometry/plate-geometry.ts';
import { createSectionCapGeometry, type SectionProfile } from '../geometry/section-geometry.ts';
import { createClippingCaps } from '../geometry/clipping-caps.ts';

export interface StructuralMemberSpec {
  name?: string;
  section: SectionProfile;
  material: Material;
  capMaterial?: Material;
  track: <T extends BufferGeometry>(geometry: T) => T;
  /** 少数型材需要把安装面转到统一的构件局部坐标系。 */
  align?: Matrix4;
  memberCache?: MemberGeometryCache;
}

interface CachedMember {
  geometry: BufferGeometry;
  issues: Set<'outside' | 'overlap'>;
}

/** 每个设计器单独持有。只保留本轮用到的几何，淘汰旧孔位并在关闭时释放。 */
export class MemberGeometryCache {
  private readonly entries = new Map<string, CachedMember>();
  private readonly used = new Set<string>();

  // 倾角改变时，檩托在檩条腹板上的孔会移动，未变的上下翼缘可直接参与合并。
  readonly plate = (spec: PlateSegmentSpec) => {
    const key = 'plate:' + JSON.stringify(spec);
    return this.acquire(key, () => ({ geometry: createPlateWithHoles(spec), issues: new Set() })).geometry;
  };

  acquire(key: string, create: () => CachedMember) {
    this.used.add(key);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = create();
      this.entries.set(key, entry);
    }
    return entry;
  }

  rebuild<T>(build: () => T): T {
    this.used.clear();
    try {
      return build();
    } finally {
      for (const [key, entry] of this.entries) {
        if (this.used.has(key)) continue;
        entry.geometry.dispose();
        this.entries.delete(key);
      }
    }
  }

  dispose() {
    for (const entry of this.entries.values()) entry.geometry.dispose();
    this.entries.clear();
    this.used.clear();
  }
}

interface PlacementFrame {
  origin: Vector3;
  xAxis: Vector3;
  yAxis: Vector3;
  axis: Vector3;
}

export interface MemberPlacement extends PlacementFrame {
  length: number;
  holes?: readonly MemberHole[];
  material?: Material;
  userData?: Record<string, unknown>;
  warnings?: string[];
}

interface CapPlacement extends PlacementFrame {
  along?: number;
  length?: number;
  holes?: readonly MemberHole[];
}

/** 无孔截面按单位长度复用，有孔截面按实际料长和孔位复用。 */
export class StructuralMemberPart {
  private readonly geometries = new Map<string, CachedMember>();
  private readonly profileKey;
  private capGeometry?: BufferGeometry;

  constructor(private readonly spec: StructuralMemberSpec) {
    this.profileKey = JSON.stringify([spec.section, spec.align?.elements]);
  }

  private create(length: number, holes: readonly MemberHole[]): CachedMember {
    const { section, align, memberCache, track } = this.spec;
    const issues: CachedMember['issues'] = new Set();
    const geometry = createMemberGeometry({
      section, length, holes, cachedPlate: memberCache?.plate, onInvalidHole: (_, reason) => issues.add(reason),
    });
    if (align) geometry.applyMatrix4(align);
    // 跨轮复用的资源由缓存独占，不能同时登记到每次重建都会清空的 disposables。
    if (!memberCache) track(geometry);
    return { geometry, issues };
  }

  geometry(length: number, holes: readonly MemberHole[] = [], warnings?: string[]) {
    const key = holes.length ? JSON.stringify([length, holes]) : 'base';
    const { memberCache, name } = this.spec;
    let entry = this.geometries.get(key);
    if (memberCache) {
      entry = memberCache.acquire(this.profileKey + key, () => this.create(length, holes));
    } else if (!entry) {
      entry = this.create(length, holes);
      this.geometries.set(key, entry);
    }
    // 缓存命中时仍给当前排布报错，构件名称按本次使用方取。
    if (warnings) for (const reason of entry.issues) {
      const detail = reason === 'outside' ? '超出板面，已跳过该孔' : '相交或相切';
      const message = `${name ?? '构件'}安装孔${detail}，请核对安装位置。`;
      if (!warnings.includes(message)) warnings.push(message);
    }
    return entry.geometry;
  }

  place(parent: Object3D, placement: MemberPlacement) {
    const { origin, xAxis, yAxis, axis, length, holes, userData, material, warnings } = placement;
    const mesh = addMember(parent, this.geometry(length, holes, warnings), material ?? this.spec.material,
      origin, xAxis, yAxis, axis.clone().multiplyScalar(length * MM));
    if (this.spec.name) mesh.name = this.spec.name;
    if (userData) Object.assign(mesh.userData, userData);
    return mesh;
  }

  /** 裁切面遇到孔时切实际实体，避免用完整截面盖住孔口。 */
  cap(parent: Object3D, { origin, xAxis, yAxis, axis, along, length, holes }: CapPlacement) {
    const { section, capMaterial = this.spec.material, track, align } = this.spec;
    const cutsHole = along !== undefined && holes?.some(hole => {
      const half = hole.slotAxis === 'across' ? hole.radius : Math.max(hole.radius, (hole.slotLength ?? 0) / 2);
      return Math.abs(along - hole.along) <= half;
    });
    if (cutsHole && length !== undefined) {
      const source = new Mesh(this.geometry(length, holes), capMaterial);
      source.scale.z = length * MM;
      source.position.z = -along * MM;
      const caps = createClippingCaps(source, [new Plane(EZ, 0)], { track });
      caps.matrixAutoUpdate = false;
      caps.matrix.makeBasis(xAxis, yAxis, axis).setPosition(origin);
      parent.add(caps);
      return caps;
    }
    if (!this.capGeometry) {
      this.capGeometry = track(createSectionCapGeometry(section));
      if (align) this.capGeometry.applyMatrix4(align);
    }
    return addMember(parent, this.capGeometry, capMaterial, origin, xAxis, yAxis, axis);
  }
}
