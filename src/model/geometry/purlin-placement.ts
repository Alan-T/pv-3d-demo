import { Matrix4, Vector3 } from 'three';
import type { EWLayout, Solution } from '../../domain/solve.ts';
import { EZ, MM, V } from './core.ts';

type EW = EWLayout['ew'];

/** 榀位沿斜梁量取，檩条沿东西坡量取。两方向不一定垂直，共用的安装面法线为 N。 */
function roofAxes(S: Solution, ew: EW) {
  const u = new Vector3(S.c, S.s, 0), n = new Vector3(-S.s, S.c, 0);
  const east = new Vector3(0, ew.sa, ew.ca);
  const normal = east.clone().cross(u).normalize();
  const local = new Matrix4().makeBasis(u, n, EZ).transpose();
  return { u, n, east, normal, local };
}

/** 以梁顶的安装点为基准，不让截面旋转改变该点的榀位。 */
function atMount(S: Solution, t: number, z: number, axes: ReturnType<typeof roofAxes>, x: Vector3, span: Vector3) {
  const { n, normal, east, local } = axes;
  const q = S.along(t);
  const base = V(q.x, q.y, 0).addScaledVector(n, S.hBeamTop * MM);
  const matrix = new Matrix4().makeBasis(x, normal, span).multiply(local);
  const anchor = base.clone().addScaledVector(east, z * MM);
  return matrix.setPosition(anchor.sub(base.addScaledVector(EZ, z * MM).applyMatrix4(matrix)));
}

/** 每道檩条绕自身下翼缘中心顺坡，拼接件、压块及紧固件共享同一个刚体变换。 */
export function purlinMatrix(S: Solution, ew: EW, t: number) {
  if (!ew.sa) return new Matrix4();
  const axes = roofAxes(S, ew);
  return atMount(S, t, 0, axes, axes.normal.clone().cross(axes.east), axes.east);
}

/** 拉杆沿斜梁布置，在各自的跨中旋转，所有安装孔仍落在檩条下翼缘中线。 */
export function purlinTieMatrix(S: Solution, ew: EW, z: number) {
  if (!ew.sa) return new Matrix4();
  const axes = roofAxes(S, ew);
  return atMount(S, 0, z, axes, axes.u, axes.u.clone().cross(axes.normal));
}

/** 组件跨越多道檩条，保留两个方向的孔位间距，厚度沿共同法线。 */
export function moduleMatrix(S: Solution, ew: EW) {
  if (!ew.sa) return new Matrix4();
  const axes = roofAxes(S, ew);
  return atMount(S, 0, 0, axes, axes.u, axes.east);
}
