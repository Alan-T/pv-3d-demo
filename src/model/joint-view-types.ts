import type { Matrix4, Vector3 } from 'three';

export type ViewName = '3d' | 'side' | 'front' | 'top' | 'normal' | 'joint-elev' | 'joint-iso';
export const TIE_JOINT_TYPES = ['postTie', 'braceTie', 'beamTie', 'purlinTie'] as const;
export type TieJointType = typeof TIE_JOINT_TYPES[number];
type PlanarJointType = 'pedestal' | 'screw' | 'foot' | 'top' | 'btop' | 'clip' | 'mod' | 'side' | 'splice';
export type JointType = PlanarJointType | TieJointType;
export const isTieJoint = (type: JointType): type is TieJointType => TIE_JOINT_TYPES.some(key => key === type);

/** 与世界坐标轴平行的正方体。中心沿用场景单位 m，完整边长按图纸使用 mm。 */
export interface JointClip {
  center: Vector3;
  size: number;
}

/** 引线起点和标签标高均以 mm 表示；elevationTip 是正视图专用的三维起点。 */
type Leader = [x: number, y: number, labelY: number, text: string, z?: number, elevationTip?: [number, number, number]];
/** 普通节点在榀平面标注，拉杆节点在自身局部 XY 平面标注；坐标和标注偏移均为 mm。 */
interface JointAnnotations {
  clip: JointClip;
  anchorX: number;
  arrowLength?: number;
  /** 引线文字在左侧取 -1，在右侧取 1。 */
  labelSide: number;
  zl?: number;
  leaders: Leader[];
  lines: [number, number, number, number, number?][];
  dims?: [number, number, number, number, number, number, string][];
}
export interface PlanarJointSpec extends JointAnnotations {
  matrix?: undefined;
}
export interface TieJointSpec extends JointAnnotations {
  /** 从拉杆节点的局部坐标（m）变换到世界坐标（m）。 */
  matrix: Matrix4;
  isoDirection: [number, number, number];
  bay: number;
  /** 端孔中心至杆端的距离（mm）。 */
  endAllowance: number;
}
export type JointSpec = PlanarJointSpec | TieJointSpec;
/** 各节点按前侧、后侧索引；无拉杆的安装位置保留 null。 */
export type JointSpecs = Record<PlanarJointType, PlanarJointSpec[]> & Record<TieJointType, (TieJointSpec | null)[]>;
