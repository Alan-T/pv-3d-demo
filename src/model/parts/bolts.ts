import type { Matrix4, Object3D, Vector3 } from 'three';
import { FIX } from '../../config/engineering-rules.ts';
import { EY, EZ } from '../geometry/core.ts';
import type { ClampSpec } from '../../domain/specs/clamp-spec.ts';
import {
  CLAMP_FASTENER, JOINT_FASTENER_RULES, type FastenerSpec, type JointFastenerKind,
} from '../../domain/specs/fastener-spec.ts';
import { FastenerBatcher, type BoltAssemblySpec } from '../geometry/fastener-batcher.ts';
import { withJointRole, type JointType } from '../joint-view-types.ts';
import type { PartOptions } from '../part-types.ts';

type ClampKind = 'clampMid' | 'clampSide';
type BoltKind = JointFastenerKind | ClampKind | 'moduleSerrated';
type HardwareGroup = (typeof JOINT_FASTENER_RULES)[JointFastenerKind]['group'];

// 节点归属与安装分组独立。立柱拉杆借用的抱箍由拉杆父组统一归属。
const JOINT_ROLES: Record<JointFastenerKind, JointType> = {
  foot: 'foot', footBrace: 'foot', postHoop: 'foot', pilePostSide: 'foot',
  top: 'top', hingePost: 'top', hingePostLarge: 'top', hingeBeam: 'top', hingeBeamHex: 'top',
  screwThrough: 'screw', screwSet: 'screw', btop: 'btop',
  clip: 'clip', clipWeb: 'clip', purlinBeam: 'clip', module: 'mod', splice: 'splice',
  postTie: 'postTie', braceTie: 'braceTie', purlinTie: 'purlinTie',
};

function assembly(rule: FastenerSpec, stack: number, serrated = false): BoltAssemblySpec {
  return {
    kind: 'bolt', diameter: rule.diameter, length: rule.length, stack,
    headType: rule.headType, flatWasher: rule.flatWasher,
    headWasher: serrated ? 'serrated' : rule.headWasher ? 'flat' : 'none',
    nutWasher: rule.nutWasher, spring: rule.spring,
  };
}

/** 连接类型决定实物规格与分组，夹持厚度由安装点完整提供。 */
export class BoltsPart {
  private readonly fasteners;

  constructor({
    track, boltSteelMaterial,
    nutMaterial = boltSteelMaterial, washerMaterial = boltSteelMaterial, springMaterial = boltSteelMaterial,
  }: PartOptions['bolts']) {
    this.fasteners = new FastenerBatcher({
      steel: boltSteelMaterial, nut: nutMaterial, washer: washerMaterial, spring: springMaterial,
    }, track);
  }

  /** 工程量按每次安装登记，几何合批不影响不同用途的套数。 */
  collector(clamp: ClampSpec | null = null) {
    // 同规格跨节点共用几何，实例按节点分批，以便单独切换材质。
    const makeBatch = () => this.fasteners.collector<HardwareGroup>();
    const batches = new Map<JointType, ReturnType<typeof makeBatch>>();
    function batchFor(role: JointType) {
      let batch = batches.get(role);
      if (!batch) batches.set(role, batch = makeBatch());
      return batch;
    }
    const counts = { m16: 0, m12: 0, m10: 0, spliceBolts: 0, purlinTieBolts: 0, m8: 0, m8c: 0 };
    return {
      addAnchor: (position: Vector3, plateThickness: number) => {
        // 水泥台锚栓、垫片和螺母只展示台面以上部分，整套不计入工程量。
        const { diameter, projection } = FIX.pedestal.anchor;
        batchFor('pedestal').add({
          kind: 'bolt', headType: 'stud', diameter, length: plateThickness + projection,
          stack: plateThickness, spring: true,
        }, { position, axis: EY, up: EZ }, 'frame');
      },
      add: (kind: BoltKind, position: Vector3, axis: Vector3, up: Vector3, stack: number, roofFrame?: Matrix4) => {
        if (!(stack > 0 && Number.isFinite(stack))) throw new RangeError(`无效的 ${kind} 夹持厚度`);
        const pose = { position, axis, up, roofFrame };
        if (kind === 'clampMid' || kind === 'clampSide') {
          if (!clamp) throw new Error('尚未配置压块规格');
          const rule = { ...CLAMP_FASTENER, length: clamp.bolt.length };
          batchFor('mod').add({ ...assembly(rule, stack), headType: 'socket' }, pose, 'slope');
          counts.m8c++;
          return;
        }
        const joint = kind === 'moduleSerrated' ? 'module' : kind;
        const rule = JOINT_FASTENER_RULES[joint];
        const spec = assembly(rule, stack, kind === 'moduleSerrated');
        batchFor(JOINT_ROLES[joint]).add(spec, pose, rule.group);
        counts[`m${rule.diameter}`]++;
        if (joint === 'splice') counts.spliceBolts++;
        if (joint === 'purlinTie') counts.purlinTieBolts++;
      },

      // 只装配自上次 flush 后新增的实例，返回当前收集器的累计数量。
      flush: (frame: Object3D, slope: Object3D, purlinTie = slope) => {
        const targets = { frame, slope, purlinTie };
        for (const [role, batch] of batches) {
          batch.flush(targets, mesh => withJointRole(mesh, role));
        }
        return counts;
      },
    };
  }
}
