import * as THREE from 'three';
import { BOLT_DIMENSIONS, M8_SOCKET_HEAD, M10_SOCKET_HEAD, SERRATED_WASHER, getNutStack } from '../../domain/specs/fastener-spec.ts';
import { addMember, instanced, MM } from './core.ts';
import { placeRoofInstances } from './frame-projection.ts';
import { createBoltShankGeometry, createHexHeadGeometry, createSocketRimGeometry } from './bolt-geometry.ts';
import { createNutGeometry } from './nut-geometry.ts';
import { createSerratedWasherGeometry } from './serrated-washer-geometry.ts';
import { createWasherGeometry } from './washer-geometry.ts';

type WasherSize = Parameters<typeof createWasherGeometry>[0];
type Materials = Record<'steel' | 'washer' | 'spring' | 'nut', THREE.Material>;
type Track = <T extends { dispose(): void }>(resource: T) => T;

export interface BoltAssemblySpec {
  kind: 'bolt';
  diameter: keyof typeof BOLT_DIMENSIONS;
  length: number;
  /** 被夹持件的总厚度，含间隙，不含垫片，单位 mm。 */
  stack: number;
  headType?: 'hex' | 'socket' | 'stud';
  headWasher?: 'none' | 'flat' | 'serrated';
  /** 头侧和螺母侧共用的非标尺寸平垫。 */
  flatWasher?: WasherSize;
  nutWasher?: boolean | { radius: number; thickness: number };
  spring?: boolean;
  nutCount?: 1 | 2;
}

export interface RodEndSpec {
  kind: 'rodEnd';
  diameter: number;
  flatWasher: WasherSize;
  springWasher: WasherSize;
  nutCount: number;
}

export type FastenerAssemblySpec = BoltAssemblySpec | RodEndSpec;

export interface BoltShankSpec extends Pick<BoltAssemblySpec, 'diameter' | 'length'> {
  /** 头下承压面相对装配原点的轴向位置（mm）。 */
  seat: number;
}

export interface FastenerPose {
  /** 螺母侧夹持面或杆端平垫起点（m），局部 +Z 朝向螺母。 */
  position: THREE.Vector3;
  axis: THREE.Vector3;
  up: THREE.Vector3;
  /** 顺坡安装时整套紧固件共用安装基准，保留展开位置用于侧视。 */
  roofFrame?: THREE.Matrix4;
}

interface Part {
  name: 'flatWasher' | 'springWasher' | 'nut' | 'headWasher' | 'head' | 'shank';
  material: THREE.Material;
  geometry: THREE.BufferGeometry;
  offset: number;
}

function basis({ axis, up }: FastenerPose) {
  const z = axis.clone().normalize();
  const x = up.clone().cross(z);
  if (x.lengthSq() < 1e-12) throw new RangeError('紧固件轴向和上方向不能为零或平行');
  x.normalize();
  return { x, y: z.clone().cross(x), z };
}

function nutWashers(spec: FastenerAssemblySpec) {
  if (spec.kind === 'rodEnd') return { flat: spec.flatWasher, spring: spec.springWasher };
  const size = BOLT_DIMENSIONS[spec.diameter];
  const custom = typeof spec.nutWasher === 'object' ? spec.nutWasher : undefined;
  const flat = spec.nutWasher === false ? null : spec.flatWasher ?? {
    innerRadius: size.spring.innerRadius,
    outerRadius: custom?.radius ?? size.washerRadius,
    thickness: custom?.thickness ?? size.washerThickness,
  };
  return { flat, spring: spec.spring ? size.spring : null };
}

/** 同一次建模共用几何。收集器相互独立，先按目标分组、再按装配规格实例化。 */
export class FastenerBatcher {
  private readonly assemblies = new Map<string, Part[]>();
  private readonly nuts = new Map<string, THREE.BufferGeometry>();
  private readonly washers = new Map<string, THREE.BufferGeometry>();

  constructor(private readonly materials: Materials, private readonly track: Track) {}

  private parts(spec: FastenerAssemblySpec) {
    const key = JSON.stringify(spec);
    let parts = this.assemblies.get(key);
    if (!parts) {
      parts = this.createFastenerParts(spec);
      this.assemblies.set(key, parts);
    }
    return parts;
  }

  // 不同夹持厚度的装配仍可共用螺母侧垫片。已计入几何的轴向偏移也参与匹配。
  private washer(type: 'flat' | 'spring', size: WasherSize, start: number, segments = 32) {
    const key = [type, size.outerRadius, size.innerRadius, size.thickness, start, segments].join(':');
    let geometry = this.washers.get(key);
    if (!geometry) {
      geometry = this.track(createWasherGeometry(size, type, start, segments));
      this.washers.set(key, geometry);
    }
    return geometry;
  }

  private createFastenerParts(spec: FastenerAssemblySpec) {
    const { diameter } = spec;
    const bolt = spec.kind === 'bolt';
    const { flat: flatSize, spring: springSize } = nutWashers(spec);
    const { springStart, nutStart, nutHeight, nutCount } = getNutStack(
      diameter, flatSize?.thickness ?? 0, springSize?.thickness ?? 0, spec.nutCount,
    );
    // 螺栓整套共用实例矩阵。圆钢端件单独保留安装起点，用于节点定位。
    const flat: Part[] = flatSize ? [{
      name: 'flatWasher', material: this.materials.washer, offset: 0,
      geometry: this.washer('flat', flatSize, 0, bolt ? 12 : 32),
    }] : [];
    const spring: Part[] = springSize ? [{
      name: 'springWasher', material: this.materials.spring, offset: bolt ? 0 : springStart,
      geometry: this.washer('spring', springSize, bolt ? springStart : 0),
    }] : [];
    const nuts = Array.from({ length: nutCount }, (_, i): Part => {
      const start = nutStart + i * nutHeight;
      const key = `${spec.kind}:${diameter}:${bolt ? start : 0}`;
      let geometry = this.nuts.get(key);
      if (!geometry) {
        geometry = this.track(createNutGeometry(diameter, bolt ? start : 0));
        if (bolt) geometry.rotateZ(-Math.PI / 2);
        this.nuts.set(key, geometry);
      }
      return { name: 'nut', material: this.materials.nut, geometry, offset: bolt ? 0 : start };
    });
    if (spec.kind === 'rodEnd') return [...flat, ...spring, ...nuts];
    return [...flat, ...nuts, ...this.createBoltParts(spec), ...spring];
  }

  private createBoltParts(spec: BoltAssemblySpec) {
    const { stack, diameter, headWasher = 'none' } = spec;
    const b = BOLT_DIMENSIONS[diameter];
    const serrated = headWasher === 'serrated';
    const flat = spec.flatWasher ?? { outerRadius: b.washerRadius, innerRadius: b.spring.innerRadius, thickness: b.washerThickness };
    const thickness = serrated ? 3 * SERRATED_WASHER.thickness : flat.thickness;
    const seat = -stack - (headWasher === 'none' ? 0 : thickness);
    const shank = this.track(createBoltShankGeometry(spec, seat));
    shank.userData.boltShank = { diameter, length: spec.length, seat } satisfies BoltShankSpec;
    const parts: Part[] = [{ name: 'shank', material: this.materials.steel, geometry: shank, offset: 0 }];
    if (spec.headType === 'stud') return parts;
    const socket = spec.headType === 'socket';
    if (socket && diameter !== 8 && diameter !== 10) throw new RangeError('仅配置了 M8、M10 内六角螺栓头');
    const size = diameter === 10 ? M10_SOCKET_HEAD : M8_SOCKET_HEAD;
    const { diameter: socketDiameter, height, recessDepth } = size;
    const head = socket
      ? new THREE.CylinderGeometry(socketDiameter * MM / 2, socketDiameter * MM / 2, (height - recessDepth) * MM, 24)
        .rotateX(Math.PI / 2).translate(0, 0, (seat - (height - recessDepth) / 2) * MM)
      : createHexHeadGeometry(diameter, seat);
    parts.push({ name: 'head', material: this.materials.steel, geometry: this.track(head), offset: 0 });
    if (headWasher !== 'none') {
      const washer = serrated
        ? createSerratedWasherGeometry({
          outerRadius: b.washerRadius, innerRadius: diameter / 2 + SERRATED_WASHER.radialClearance,
          thickness: SERRATED_WASHER.thickness,
        })
        : createWasherGeometry(flat, 'flat', 0, 12);
      parts.push({ name: 'headWasher', material: this.materials.washer, geometry: this.track(washer.translate(0, 0, seat * MM)), offset: 0 });
    }
    if (socket) {
      parts.push({ name: 'head', material: this.materials.steel, geometry: this.track(createSocketRimGeometry(seat, size)), offset: 0 });
    }
    return parts;
  }

  /** 需要保留单件节点信息时直接放置，几何仍按规格共享。 */
  place(parent: THREE.Object3D, spec: FastenerAssemblySpec, pose: FastenerPose) {
    const { x, y, z } = basis(pose);
    return this.parts(spec).map(({ name, geometry, material, offset }) => {
      const origin = pose.position.clone().addScaledVector(z, offset * MM);
      return { name, mesh: addMember(parent, geometry, material, origin, x, y, z) };
    });
  }

  collector<Group extends string>() {
    type Batch = { matrices: THREE.Matrix4[]; frames: (THREE.Matrix4 | undefined)[] };
    const batches = new Map<Group, Map<Part[], Batch>>();
    return {
      add: (spec: FastenerAssemblySpec, pose: FastenerPose, group: Group) => {
        const { x, y, z } = basis(pose);
        const parts = this.parts(spec);
        let byAssembly = batches.get(group);
        if (!byAssembly) batches.set(group, byAssembly = new Map());
        let batch = byAssembly.get(parts);
        if (!batch) byAssembly.set(parts, batch = { matrices: [], frames: [] });
        batch.matrices.push(new THREE.Matrix4().makeBasis(x, y, z).setPosition(pose.position));
        batch.frames.push(pose.roofFrame);
      },
      flush: (targets: Record<Group, THREE.Object3D>, onMesh?: (mesh: THREE.InstancedMesh) => void) => {
        for (const [group, byAssembly] of batches) {
          for (const [parts, { matrices, frames }] of byAssembly) {
            for (const { geometry, material, offset } of parts) {
              const shift = offset ? new THREE.Matrix4().makeTranslation(0, 0, offset * MM) : null;
              const poses = shift ? matrices.map(m => m.clone().multiply(shift)) : matrices;
              const mesh = instanced(targets[group], geometry, material, poses, this.track);
              placeRoofInstances(mesh, frames);
              if (mesh) onMesh?.(mesh);
            }
          }
        }
        batches.clear();
      },
    };
  }
}
