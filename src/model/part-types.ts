import type * as THREE from 'three';
import type { ModelParameters } from '../domain/design-types.ts';
import type { Solution } from '../domain/solve.ts';
import type { MemberLayout } from '../domain/member-layout.ts';
import type { createPartOptions } from './part-options.ts';
import type { BoltsPart } from './parts/bolts.ts';

export type PartOptions = ReturnType<typeof createPartOptions>;
export type ClipSpec = MemberLayout['purlinClip'];
export type ConnectorSpec = NonNullable<MemberLayout['purlinConnector']>;
export type PurlinTies = MemberLayout['purlinTies'];
export type PostTieRow = MemberLayout['postTies'][number];
export type BoltCollector = ReturnType<BoltsPart['collector']>;

/** 榀平面采用 x 向北、y 向上，z 向东。求解尺寸用 mm，Three.js 分组内的坐标用 m。 */
export interface BuildContext {
  P: ModelParameters;
  S: Solution;
  layout: MemberLayout;
  bolts: BoltCollector;
  model: THREE.Group;
  buried: THREE.Group;
  modules: THREE.Group;
  slope: THREE.Group;
  hw: THREE.Group;
  hwSlope: THREE.Group;
  /** 各道檩条及其配件共用的安装变换，键为沿斜梁的安装位置（mm）。 */
  purlinFrames?: ReadonlyMap<number, THREE.Matrix4>;
  /** 沿斜梁由低向高的单位向量，位于榀的 x-y 平面。 */
  u: THREE.Vector3;
  /** 该平面内垂直斜梁向上的单位向量。 */
  n: THREE.Vector3;
  /** 立柱腹板相对榀位沿 +z 的偏移（mm）。 */
  zw: number;
}
