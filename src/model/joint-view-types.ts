import type { Matrix4, Object3D, Vector3 } from 'three';

export type ViewName = '3d' | 'side' | 'front' | 'top' | 'normal' | 'joint-elev' | 'joint-iso';
export const TIE_JOINT_TYPES = ['postTie', 'braceTie', 'beamTie', 'purlinTie'] as const;
export type TieJointType = typeof TIE_JOINT_TYPES[number];
type PlanarJointType = 'pedestal' | 'screw' | 'foot' | 'top' | 'btop' | 'clip' | 'mod' | 'side';
export type JointType = PlanarJointType | 'splice' | TieJointType;
export type JointRole = JointType | 'post' | 'pile' | 'beam' | 'brace' | 'purlin' | 'module' | 'purlinConnector';
export const isTieJoint = (type: JointType): type is TieJointType => TIE_JOINT_TYPES.some(key => key === type);

/** 节点归属跟随网格，避免复用几何或材质的其他构件被一起淡化。 */
export function withJointRole<T extends Object3D | undefined>(mesh: T, role: JointRole): T {
  if (mesh) mesh.userData.jointRole = role;
  return mesh;
}

/** 正方体中心用场景单位 m，边长用 mm。未指定安装轴时沿世界坐标轴裁切。 */
export interface JointClip {
  center: Vector3;
  size: number;
  axes?: [Vector3, Vector3, Vector3];
}

/** 引线起点和标签标高均以 mm 表示；elevationTip 是正视图专用的三维起点。 */
type Leader = [x: number, y: number, labelY: number, text: string, z?: number, elevationTip?: [number, number, number]];
/** 普通节点在榀平面标注，檩条拼接和拉杆节点在自身局部 XY 平面标注。坐标和标注偏移均为 mm。 */
interface JointAnnotations {
  /** 标注与裁切共用的安装变换，坐标单位 m。 */
  matrix: Matrix4;
  clip: JointClip;
  anchorX: number;
  /** 引线文字在左侧取 -1，在右侧取 1。 */
  labelSide: number;
  zl?: number;
  leaders: Leader[];
  lines: [number, number, number, number, number?][];
  dims?: [number, number, number, number, number, number, string][];
}
export interface PlanarJointSpec extends JointAnnotations {
  isoDirection?: undefined;
}
export interface LocalJointSpec extends JointAnnotations {
  /** 局部 +Z 朝向正视相机，轴测方向也按此局部坐标给出。 */
  isoDirection: [number, number, number];
}
export interface TieJointSpec extends LocalJointSpec {
  bay: number;
  /** 端孔中心至杆端的距离（mm）。 */
  endAllowance: number;
}
export type JointSpec = PlanarJointSpec | LocalJointSpec;
/** 各节点按前侧、后侧索引；无拉杆的安装位置保留 null。 */
export type JointSpecs = Record<PlanarJointType, PlanarJointSpec[]> & { splice: LocalJointSpec[] }
  & Record<TieJointType, (TieJointSpec | null)[]>;
