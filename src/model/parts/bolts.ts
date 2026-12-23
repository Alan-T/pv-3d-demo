import type { PartOptions, ClipSpec } from '../part-types.ts';
import { MODULE_MOUNTING } from '../../config/engineering-rules.ts';
import {
  BOLT_DIMENSIONS, CLAMP_FASTENER, JOINT_FASTENER_RULES, M8_SOCKET_HEAD, SERRATED_WASHER,
  type FastenerSpec, type JointFastenerKind,
} from '../../domain/specs/fastener-spec.ts';
import { CLAMP_PROFILE, getClampBoltSpec } from '../../domain/specs/clamp-spec.ts';
import { V3, MM, instanced } from '../geometry/core.ts';
import { createBoltShankGeometry, createHexHeadGeometry, createSocketRimGeometry } from '../geometry/bolt-geometry.ts';
import { createNutGeometry } from '../geometry/nut-geometry.ts';
import { createSerratedWasherGeometry } from '../geometry/serrated-washer-geometry.ts';
import { createWasherGeometry } from '../geometry/washer-geometry.ts';
import * as THREE from 'three';

type ClampKind = 'clampMid' | 'clampSide';
type BoltKind = JointFastenerKind | ClampKind;
type BoltPartPair = [THREE.BufferGeometry, THREE.Material];
interface BoltBatch {
  kind: BoltKind;
  parts: BoltPartPair[];
  matrices: THREE.Matrix4[];
}
type SlotOptions = { at: number[]; length: number; width: number };

function isClamp(kind: BoltKind): kind is ClampKind {
  return kind === 'clampMid' || kind === 'clampSide';
}

function countBoltSets(batches: Record<string, BoltBatch>) {
  const counts = { m16: 0, m12: 0, spliceBolts: 0, purlinTieBolts: 0, m8: 0, m8c: 0 };
  for (const { kind, matrices } of Object.values(batches)) {
    const count = matrices.length;
    if (isClamp(kind)) counts.m8c += count;
    else counts[`m${JOINT_FASTENER_RULES[kind].diameter}`] += count;
    if (kind === 'splice') counts.spliceBolts += count;
    if (kind === 'purlinTie') counts.purlinTieBolts += count;
  }
  return counts;
}

/** 平垫和内六角头的圆柱段，范围沿局部 Z 轴。 */
function createCylinderGeometry(r: number, z0: number, z1: number) {
  return new THREE.CylinderGeometry(r * MM, r * MM, (z1 - z0) * MM, 24)
    .rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) * MM / 2);
}

/** 生成长圆孔二维形状。 */
function createSlotShape(len: number, width: number) {
  const w = (width / 2) * MM;
  const l = ((len - width) / 2) * MM;
  const s = new THREE.Shape();
  s.moveTo(w, -l);
  s.lineTo(w, l);
  s.absarc(0, l, w, 0, Math.PI, false);
  s.lineTo(-w, -l);
  s.absarc(0, -l, w, Math.PI, Math.PI * 2, false);
  return s;
}

/**
 * 螺栓组构建器：M16 / M12 / M8 三种规格，按连接位置分叠层厚度。
 * 局部 z 为螺栓轴线并指向螺母一侧，z=0 在螺母侧被连接件外表面。
 * 每次重建通过 collector() 登记螺栓位置，flush() 统一实例化绘制并统计套数。
 */
export class BoltsPart {
  private readonly beamSection;
  private readonly purlinSection;
  private readonly materials;
  private readonly track;
  private readonly standardKinds;
  private readonly nutGeometries = new Map<string, THREE.BufferGeometry>();
  private readonly clampKinds: Record<number, Record<ClampKind, BoltPartPair[]>> = {};

  constructor({
    beamSection,
    purlinSection,
    boltSteelMaterial,
    nutMaterial = boltSteelMaterial,
    washerMaterial = boltSteelMaterial,
    springMaterial = boltSteelMaterial,
    slotMaterial,
    CLIP,
    track,
  }: PartOptions['bolts'] & { CLIP: ClipSpec }) {
    this.beamSection = beamSection;
    this.purlinSection = purlinSection;
    this.materials = {
      steel: boltSteelMaterial,
      nut: nutMaterial,
      washer: washerMaterial,
      spring: springMaterial,
      slot: slotMaterial,
    };
    this.track = track;

    // 立柱、内外斜撑连接螺栓由 add() 按各构件实际板厚动态生成。
    this.standardKinds = {
      clip: this.connectionBolt('clip', CLIP.t + beamSection.t),
      clipWeb: this.connectionBolt('clipWeb', CLIP.t + purlinSection.t),
      purlinBeam: this.connectionBolt('purlinBeam', purlinSection.t + beamSection.t),
      // 独立调用未给叠厚时按 3 mm 连接件；组装路径传入实际连接件及翼缘间隙。
      splice: this.connectionBolt('splice', purlinSection.t + 3),
      module: this.moduleBolt(false),
    };
  }

  // 夹紧厚度只影响螺栓头一侧，相同规格和垫圈叠厚的螺母共用几何体。
  private nutGeometry(diameter: number, z0: number) {
    const key = `${diameter}:${z0}`;
    let geometry = this.nutGeometries.get(key);
    if (!geometry) {
      // 保持与外六角螺栓头相同的对边方向。
      geometry = this.track(createNutGeometry(diameter, z0).rotateZ(-Math.PI / 2));
      this.nutGeometries.set(key, geometry);
    }
    return geometry;
  }

  private boltGeometry(
    spec: FastenerSpec, stack: number,
    { slot, socket, serratedHeadWasher }: { slot?: SlotOptions; socket?: boolean; serratedHeadWasher?: boolean } = {},
  ): BoltPartPair[] {
    const b = BOLT_DIMENSIONS[spec.diameter];
    const shankRadius = spec.diameter / 2;
    const washer = spec.nutWasher ?? { radius: b.washerRadius, thickness: b.washerThickness };
    const nutStart = washer.thickness + (spec.spring ? b.spring.thickness : 0);
    const headWasherHeight = serratedHeadWasher ? 3 * SERRATED_WASHER.thickness : b.washerThickness;
    const back = -stack - (spec.headWasher ? headWasherHeight : 0);
    const cyl = (r: number, z0: number, z1: number) => this.track(createCylinderGeometry(r, z0, z1));

    const parts: BoltPartPair[] = [
      [cyl(washer.radius, 0, washer.thickness), this.materials.washer],
      [this.nutGeometry(spec.diameter, nutStart), this.materials.nut],
      [this.track(createBoltShankGeometry(spec, back)), this.materials.steel],
      socket
        ? [cyl(M8_SOCKET_HEAD.diameter / 2, back - M8_SOCKET_HEAD.height + M8_SOCKET_HEAD.recessDepth, back), this.materials.steel]
        : [this.track(createHexHeadGeometry(spec.diameter, back)), this.materials.steel],
    ];

    if (spec.headWasher) {
      let geometry: THREE.BufferGeometry;
      if (serratedHeadWasher) {
        geometry = this.track(
          createSerratedWasherGeometry({
            outerRadius: b.washerRadius, innerRadius: shankRadius + SERRATED_WASHER.radialClearance, thickness: SERRATED_WASHER.thickness,
          }),
        );
        geometry.translate(0, 0, back * MM);
      } else {
        geometry = cyl(b.washerRadius, back, -stack);
      }
      parts.push([geometry, this.materials.washer]);
    }

    if (spec.spring) {
      parts.push([this.track(createWasherGeometry(b.spring, 'spring', washer.thickness)), this.materials.spring]);
    }

    if (socket) {
      parts.push([this.track(createSocketRimGeometry(back)), this.materials.steel]);
    }

    if (slot) {
      const shape = createSlotShape(slot.length, slot.width);
      for (const z of slot.at) {
        const g = this.track(new THREE.ShapeGeometry(shape, 12));
        g.translate(0, 0, z * MM);
        parts.unshift([g, this.materials.slot]);
      }
    }

    return parts;
  }

  private moduleBolt(serratedHeadWasher: boolean) {
    return this.boltGeometry(JOINT_FASTENER_RULES.module, this.purlinSection.t + MODULE_MOUNTING.frameFlangeThickness, { serratedHeadWasher });
  }

  /** 上节点的夹紧厚度包含斜梁腹板，其余节点直接使用传入的叠层厚度。 */
  private connectionBolt(kind: JointFastenerKind, thickness: number, slotLength?: number) {
    const rule = JOINT_FASTENER_RULES[kind];
    const stack = rule.includeBeamWeb ? thickness + this.beamSection.t : thickness;
    if (!rule.slot) return this.boltGeometry(rule, stack);
    // 孔面离开夹紧面 0.4 mm，避免与板面深度冲突。
    const slotFace = -stack - 0.4;
    const at = rule.slot.doubleSided ? [-this.beamSection.t, slotFace] : [slotFace];
    return this.boltGeometry(rule, stack, { slot: { ...rule.slot, length: slotLength ?? rule.slot.length, at } });
  }

  /** 按组件厚度缓存压块 M8 内六角螺栓几何体。 */
  private getKinds(modT: number) {
    if (!this.clampKinds[modT]) {
      const { length } = getClampBoltSpec(modT);
      const spec = { ...CLAMP_FASTENER, length };
      this.clampKinds[modT] = {
        clampMid: this.boltGeometry(spec, this.purlinSection.t + modT - CLAMP_PROFILE.mid.floor, { socket: true }),
        clampSide: this.boltGeometry(spec, this.purlinSection.t + modT - CLAMP_PROFILE.side.floor, { socket: true }),
      };
    }
    return { ...this.standardKinds, ...this.clampKinds[modT] };
  }

  /** 创建单次重建的螺栓收集器：add() 登记一颗螺栓，flush() 实例化绘制并统计套数。 */
  collector(modT: number) {
    const kinds = this.getKinds(modT);
    const batches: Record<string, BoltBatch> = {};
    for (const [kind, parts] of Object.entries(kinds)) {
      batches[kind] = { kind: kind as keyof typeof kinds, parts, matrices: [] };
    }

    return {
      /** axis：螺栓轴线（指向螺母一侧），up：局部 y（长圆孔方向）。 */
      add: (kind: BoltKind | 'moduleSerrated', p: THREE.Vector3, axis: THREE.Vector3, up: THREE.Vector3, thickness?: number, slotLength?: number) => {
        const key = thickness === undefined ? kind : `${kind}:${thickness}:${slotLength ?? ''}`;
        if (kind === 'moduleSerrated') {
          // 锯齿垫圈单独绘制，螺栓仍计入组件安装用的 M8 套数。
          batches[key] ??= { kind: 'module', parts: this.moduleBolt(true), matrices: [] };
        } else if (thickness !== undefined && !isClamp(kind) && !batches[key]) {
          batches[key] = { kind, parts: this.connectionBolt(kind, thickness, slotLength), matrices: [] };
        }
        const z = axis.clone().normalize();
        const y = up.clone().normalize();
        const x = new V3().crossVectors(y, z);
        batches[key].matrices.push(new THREE.Matrix4().makeBasis(x, y, z).setPosition(p));
      },

      flush: (parent: THREE.Object3D, slopeParent: THREE.Object3D, purlinTieParent = slopeParent) => {
        const parents = { frame: parent, slope: slopeParent, purlinTie: purlinTieParent };
        for (const { kind, parts, matrices } of Object.values(batches)) {
          const target = isClamp(kind) ? slopeParent : parents[JOINT_FASTENER_RULES[kind].group];
          for (const [geometry, material] of parts) instanced(target, geometry, material, matrices, this.track);
        }
        return countBoltSets(batches);
      },
    };
  }
}
